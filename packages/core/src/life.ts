import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { q } from "./db";
import type { Character, CharacterState } from "./types";
import type { World } from "./worlds";

/**
 * キャラの生活を進める仕組み。
 * ユーザーが話しかけていない間も、世界の時刻に合わせて「予定・行動・出来事・考えたこと」を積む。
 * 会話はこの生活の途中に起きる、ひとつの出来事として扱う。
 */

let client: Anthropic | undefined;
const ai = () => (client ??= new Anthropic());

const LIFE_MODEL = "claude-haiku-5-5";
/** これより短い間隔では生活を進めない（分） */
const MIN_STEP_MIN = 20;
/** 一度に進める最大の長さ（時間）。それより長い空白は、最後の30時間だけ生活を作る */
const MAX_SPAN_H = 30;

export type LifeEvent = {
  id: number;
  character_id: string;
  world_time: string;
  kind: "plan" | "action" | "event" | "thought" | "talk" | "self" | "skip";
  text: string;
};

export const LIFE_KIND_LABEL: Record<string, string> = {
  plan: "予定",
  action: "したこと",
  event: "出来事",
  thought: "考えたこと",
  talk: "窓で話した",
  self: "自分について言ったこと",
  skip: "時間が飛んだ",
};

// ---- 時刻と天気 ----

export function worldNow(world: Pick<World, "time_offset_minutes">, at = Date.now()): Date {
  return new Date(at + world.time_offset_minutes * 60000);
}

/** 日本時間の表示用 */
export function jst(d: Date | string): { date: string; hm: string; hour: number; label: string } {
  const t = new Date(typeof d === "string" ? Date.parse(d) : d.getTime());
  const j = new Date(t.getTime() + 9 * 3600 * 1000);
  const date = j.toISOString().slice(0, 10);
  const hm = j.toISOString().slice(11, 16);
  const [, m, dd] = date.split("-").map(Number);
  return { date, hm, hour: j.getUTCHours(), label: `${m}/${dd} ${hm}` };
}

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}

const WEATHER = ["よく晴れている", "晴れ", "うす曇り", "くもり", "小雨", "冷たい雨", "風が強い", "朝は霧、昼から晴れ", "晴れのち曇り"];
const WEATHER_WINTER = [...WEATHER, "雪がちらつく", "霜がおりて冷え込む"];

/** 世界の日付ごとに決まる天気（同じ日は何度聞いても同じ） */
export function weatherOf(worldId: string, date: string): string {
  const month = Number(date.slice(5, 7));
  const list = month === 12 || month <= 2 ? WEATHER_WINTER : WEATHER;
  return list[hash(`${worldId}:${date}`) % list.length];
}

export function seasonOf(date: string): string {
  const m = Number(date.slice(5, 7));
  return m <= 2 || m === 12 ? "冬" : m <= 5 ? "春" : m <= 8 ? "夏" : "秋";
}

// ---- 偶然（サイコロ） ----

const CHANCES = [
  "小さな失敗をする",
  "思いがけないものを見つける",
  "天気や景色の変化に気づく",
  "前に試したことの続きをする",
  "新しいことを試したくなる",
  "小さな生き物がやってくる",
  "昔のこと（この世界での思い出）をふと思い出す",
  "うまくいかなかったことが、少しうまくいく",
  "ひとりでいる時間について、何かを感じる",
  "相手（窓の向こうの人）に話したいことができる",
  "家や畑の手入れで、ちょっとした問題が起きる",
  "なにもしないで、ぼんやり過ごす",
];

function rollChances(spanHours: number): string[] {
  const n = Math.min(4, [...Array(Math.max(1, Math.round(spanHours / 3)))].filter(() => Math.random() < 0.45).length);
  const picked: string[] = [];
  while (picked.length < n) {
    const c = CHANCES[Math.floor(Math.random() * CHANCES.length)];
    if (!picked.includes(c)) picked.push(c);
  }
  return picked;
}

// ---- 読み込み ----

export async function getWorld(id: string): Promise<World | undefined> {
  const rows = await q<World>(`select id, name, setting, time_offset_minutes from worlds where id = $1`, [id]);
  return rows[0];
}

export async function worldOfCharacter(characterId: string): Promise<World | undefined> {
  const rows = await q<World>(
    `select w.id, w.name, w.setting, w.time_offset_minutes from worlds w join characters c on c.world_id = w.id where c.id = $1`,
    [characterId],
  );
  return rows[0];
}

export async function recentLife(characterId: string, limit = 16): Promise<LifeEvent[]> {
  const rows = await q<LifeEvent>(
    `select id, character_id, world_time, kind, text from life_events where character_id = $1 order by world_time desc, id desc limit $2`,
    [characterId, limit],
  );
  return rows.reverse();
}

export async function selfFacts(characterId: string, limit = 30): Promise<string[]> {
  const rows = await q<{ text: string }>(
    `select text from life_events where character_id = $1 and kind = 'self' order by world_time desc limit $2`,
    [characterId, limit],
  );
  return rows.map((r) => r.text).reverse();
}

async function getCharacterRow(id: string): Promise<Character | undefined> {
  const rows = await q<Character>(`select id, name, preset, profile, state from characters where id = $1`, [id]);
  return rows[0];
}

// ---- 生活を進める ----

const LifeStep = z.object({
  entries: z
    .array(
      z.object({
        at: z.string().describe("世界の時刻。YYYY-MM-DD HH:mm（日本時間）。指定の範囲の中で、古い順"),
        kind: z.enum(["plan", "action", "event", "thought"]),
        text: z.string().describe("1〜2文。三人称ではなく、主語を省いた短い記録。例：「畑の大根を抜いた。思ったより小さい」"),
      }),
    )
    .describe("この時間に起きたこと。1〜2時間に1つくらい。眠っている間はまとめて1つでよい"),
  mood: z.object({ label: z.string().describe("今の気分をひとことで"), why: z.string().describe("その理由を短く") }),
  doing: z.object({ what: z.string().describe("範囲の終わりの時点でしていること"), where: z.string() }),
});

const running = new Map<string, Promise<number>>();

/** キャラの生活を、世界の今の時刻まで進める。作った出来事の数を返す。 */
export function advanceLife(characterId: string, opts: { force?: boolean } = {}): Promise<number> {
  const prev = running.get(characterId);
  if (prev) return prev;
  const p = advanceLifeInner(characterId, opts).finally(() => running.delete(characterId));
  running.set(characterId, p);
  return p;
}

async function advanceLifeInner(characterId: string, opts: { force?: boolean }): Promise<number> {
  const [character, world] = await Promise.all([getCharacterRow(characterId), worldOfCharacter(characterId)]);
  if (!character || !world) return 0;
  const state: CharacterState = { ...character.state };
  const to = worldNow(world);
  let from = state.lifeUntil ? new Date(state.lifeUntil) : new Date(to.getTime() - 3 * 3600 * 1000);
  const spanMin = (to.getTime() - from.getTime()) / 60000;
  if (spanMin < MIN_STEP_MIN && !opts.force) return 0;
  if (spanMin <= 0) return 0;

  if (spanMin > MAX_SPAN_H * 60) {
    const skipped = new Date(to.getTime() - MAX_SPAN_H * 3600 * 1000);
    await q(
      `insert into life_events (world_id, character_id, world_time, kind, text) values ($1, $2, $3, 'skip', $4)`,
      [world.id, characterId, skipped.toISOString(), `${jst(from).label}〜${jst(skipped).label} は、いつもどおり過ごした`],
    );
    from = skipped;
  }

  const recent = await recentLife(characterId, 14);
  const self = await selfFacts(characterId, 20);
  const days = new Set<string>();
  for (let t = from.getTime(); t <= to.getTime(); t += 3600 * 1000) days.add(jst(new Date(t)).date);
  days.add(jst(to).date);
  const weather = [...days].map((d) => `- ${d}：${weatherOf(world.id, d)}（${seasonOf(d)}）`).join("\n");
  const chances = rollChances(spanMin / 60);
  const p = character.profile;

  const prompt = `あなたは、ある世界で暮らすキャラクターの「生活」を書き進める係です。キャラのセリフではなく、キャラが実際にどう過ごしたかの記録を作ります。

# 世界：${world.name}
${world.setting.description}
- 場所：${world.setting.places.join("、")}
${world.setting.rules.map((r) => `- ${r}`).join("\n")}

# キャラ：${p.identity.name}
- ${p.identity.age}。${p.identity.kind}。${p.identity.background}
- 性格：やさしさ ${p.personality.warmth}/5、ひっぱり度 ${p.personality.lead}/5、好奇心 ${p.personality.curiosity}/5。${p.personality.notes}
${self.length ? `- これまでに自分について言ったこと（矛盾させない）：\n${self.map((s) => `  - ${s}`).join("\n")}` : ""}

# 今の状態（${jst(from).label} 時点）
- していること：${state.doing ? `${state.doing.what}（${state.doing.where}）` : "まだ記録がない"}
- 気分：${state.mood ? `${state.mood.label}（${state.mood.why}）` : "ふつう"}

# 最近の記録（古い順）
${recent.length ? recent.map((e) => `- ${jst(e.world_time).label} [${e.kind}] ${e.text}`).join("\n") : "- まだない（この世界での暮らしの記録はここから始まる）"}

# 天気
${weather}

# 書き進める範囲
${jst(from).label} 〜 ${jst(to).label}（日本時間、約${Math.round(spanMin / 60 * 10) / 10}時間）

# この範囲で起きる偶然（必ず自然に織り込む）
${chances.length ? chances.map((c) => `- ${c}`).join("\n") : "- 特になし（いつもの暮らし）"}

# きまり
- 時刻に合った暮らしにする。夜は眠る。朝に新しい日が始まったら、その日の予定（plan）を1つ立てる。
- 最近の記録の続きとして書く。前に始めたことや、うまくいかなかったことを、ときどき拾う。
- 世界のきまりと、これまでの記録・自分について言ったことに矛盾させない。
- 窓の向こうの相手が来なかったことを、寂しがったり責めたりする記録にしない。相手はこの生活の一部でしかない。
- 大事件は起こさない。小さくて具体的な出来事にする。
- 気分は出来事から自然に決める。いつも上機嫌にはしない。`;

  const res = await ai().messages.parse({
    model: LIFE_MODEL,
    max_tokens: 2000,
    output_config: { format: zodOutputFormat(LifeStep) },
    messages: [{ role: "user", content: prompt }],
  });
  const out = res.parsed_output;
  if (!out) return 0;

  let n = 0;
  for (const e of out.entries) {
    const t = parseJst(e.at);
    const at = t && t >= from.getTime() && t <= to.getTime() ? new Date(t) : to;
    await q(`insert into life_events (world_id, character_id, world_time, kind, text) values ($1, $2, $3, $4, $5)`, [
      world.id,
      characterId,
      at.toISOString(),
      e.kind,
      e.text,
    ]);
    n++;
  }
  state.mood = out.mood;
  state.doing = out.doing;
  state.lifeUntil = to.toISOString();
  await q(`update characters set state = $2, updated_at = now() where id = $1`, [characterId, JSON.stringify(state)]);
  return n;
}

function parseJst(s: string): number | undefined {
  const m = s.match(/(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (!m) return undefined;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 9, +m[5]);
}

/** 世界の住人全員の生活を進める */
export async function advanceWorld(worldId: string, opts: { force?: boolean } = {}): Promise<number> {
  const rows = await q<{ id: string }>(`select id from characters where world_id = $1`, [worldId]);
  let n = 0;
  for (const r of rows) n += await advanceLife(r.id, opts).catch((e) => (console.error("advanceLife", e), 0));
  return n;
}

export async function advanceAllWorlds(): Promise<void> {
  const rows = await q<{ id: string }>(`select id from worlds`);
  for (const r of rows) await advanceWorld(r.id);
}

/** 時間を早送りする（試すため）。世界の時刻を進めてから、生活を追いつかせる */
export async function skipTime(worldId: string, minutes: number): Promise<number> {
  await q(`update worlds set time_offset_minutes = time_offset_minutes + $2 where id = $1`, [worldId, Math.round(minutes)]);
  return advanceWorld(worldId, { force: true });
}

/** 会話を生活の記録に足す */
export async function addLifeEvent(characterId: string, kind: LifeEvent["kind"], text: string): Promise<void> {
  const world = await worldOfCharacter(characterId);
  if (!world) return;
  await q(`insert into life_events (world_id, character_id, world_time, kind, text) values ($1, $2, $3, $4, $5)`, [
    world.id,
    characterId,
    worldNow(world).toISOString(),
    kind,
    text,
  ]);
}
