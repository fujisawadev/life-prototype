import { q } from "./db";
import type { WorldSetting } from "./worlds";

/** 現実の天気（Open-Meteo、キー不要）。プロセスごとに20分キャッシュする */
export type Weather = {
  now: string;
  temp: number | null;
  today: string;
  max: number | null;
  min: number | null;
  sunrise: string | null;
  sunset: string | null;
};

const CODE: Record<number, string> = {
  0: "快晴", 1: "晴れ", 2: "晴れ時々くもり", 3: "くもり", 45: "霧", 48: "霧（霧氷）",
  51: "弱い霧雨", 53: "霧雨", 55: "強い霧雨", 56: "冷たい霧雨", 57: "冷たい霧雨",
  61: "小雨", 63: "雨", 65: "強い雨", 66: "冷たい雨", 67: "冷たい強い雨",
  71: "小雪", 73: "雪", 75: "大雪", 77: "雪の粒", 80: "にわか雨", 81: "にわか雨", 82: "激しいにわか雨",
  85: "にわか雪", 86: "強いにわか雪", 95: "雷雨", 96: "ひょうを伴う雷雨", 99: "激しい雷雨",
};
const label = (c: unknown) => (typeof c === "number" ? (CODE[c] ?? "不明") : "不明");

const cache = new Map<string, { at: number; w: Weather }>();

export async function getWeather(loc: WorldSetting["location"]): Promise<Weather | undefined> {
  const key = `${loc.lat},${loc.lon}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 20 * 60 * 1000) return hit.w;
  try {
    const url =
      `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset` +
      `&timezone=Asia%2FTokyo&forecast_days=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(4000), cache: "no-store" });
    if (!res.ok) {
      console.error("weather http", res.status);
      return hit?.w;
    }
    const j = (await res.json()) as {
      current?: { temperature_2m?: number; weather_code?: number };
      daily?: { weather_code?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; sunrise?: string[]; sunset?: string[] };
    };
    const w: Weather = {
      now: label(j.current?.weather_code),
      temp: j.current?.temperature_2m ?? null,
      today: label(j.daily?.weather_code?.[0]),
      max: j.daily?.temperature_2m_max?.[0] ?? null,
      min: j.daily?.temperature_2m_min?.[0] ?? null,
      sunrise: j.daily?.sunrise?.[0]?.slice(11, 16) ?? null,
      sunset: j.daily?.sunset?.[0]?.slice(11, 16) ?? null,
    };
    cache.set(key, { at: Date.now(), w });
    // 取れない環境（web サーバーなど）のために、データベースにも残す
    await q(`insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = $2`, [
      `weather:${key}`,
      JSON.stringify({ at: Date.now(), w }),
    ]).catch(() => {});
    return w;
  } catch (e) {
    console.error("weather", e instanceof Error ? `${e.name}: ${e.message}` : e);
    if (hit) return hit.w;
    const rows = await q<{ value: { at: number; w: Weather } }>(`select value from settings where key = $1`, [`weather:${key}`]).catch(() => []);
    const saved = rows[0]?.value;
    if (saved && Date.now() - saved.at < 3 * 3600 * 1000) {
      cache.set(key, saved);
      return saved.w;
    }
    return undefined;
  }
}

export function weatherText(loc: WorldSetting["location"], w?: Weather): string {
  if (!w) return `${loc.name}の天気は分からない`;
  return `${loc.name}：いまは${w.now}${w.temp !== null ? `、${Math.round(w.temp)}℃` : ""}。今日は${w.today}（最高${w.max ?? "?"}℃／最低${w.min ?? "?"}℃、日の出${w.sunrise ?? "?"}・日の入り${w.sunset ?? "?"}）`;
}
