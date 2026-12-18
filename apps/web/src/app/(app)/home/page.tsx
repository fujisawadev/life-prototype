"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Sheet, characterImage, useAppState } from "@/components/ui";
import { api } from "@/lib/client";

type Inner = {
  body?: { energy?: number; social?: number };
  mind?: { label?: string; valence?: number; arousal?: number };
};
type LifeLite = {
  state: { doing?: { what: string } | null; inner?: Inner };
  events: Array<{ id: number; world_time: string; kind: string; text: string }>;
};

/**
 * 「今日やったこと」に出す種類。ここは、その子の語りではなく、仕組みの側から見た事実（何をして、どうなったか）を出す場所。
 * その子の言葉（log の action・考えたこと・感じたこと）は出さない。その子の目線は、日記の役目。
 */
const DID = ["thing", "world", "search", "note", "rest", "talk_out", "request_done", "talk", "move", "met", "give"];

type Ev = { id: number; world_time: string; kind: string; text: string };
/** 1行：見出し（何をしたか）と、灰色の補足（結果・言った言葉など） */
type Item = { id: number; at: string; until?: string; title: string; sub: string[]; count: number };

const clean = (t: string) => t.replace(/town ?の/g, "").replace(/\s+/g, " ").trim();
const firstSentence = (t: string) => {
  const i = t.indexOf("。");
  return i < 0 ? [t, ""] : [t.slice(0, i), t.slice(i + 1).trim()];
};

/** 記録1件を、見出しと補足に分ける */
function toItem(e: Ev): Omit<Item, "count"> {
  const base = { id: e.id, at: e.world_time };
  const text = clean(e.text);
  if (e.kind === "rest") return { ...base, title: "ゆっくり過ごした", sub: [] };
  if (e.kind === "thing") {
    // 「（場所で、）物」で「すること」をした結果：…（進み具合…）
    const m = text.match(/^(.*?)「(.+?)」で「(.+?)」をした結果：(.+?)(?:（進み具合|。これは|$)/);
    if (m) return { ...base, title: `${m[1]}${m[2]}で「${m[3]}」`, sub: [m[4].replace(/。$/, "")] };
  }
  if (e.kind === "world") {
    // 町で、ほかの子がしていたのを見た
    const m = text.match(/^(.+?)が、(.*?)「(.+?)」で「(.+?)」をした結果：(.+)$/);
    if (m) return { ...base, title: `${m[1]}が、${m[3]}で「${m[4]}」をしているのを見た`, sub: [m[5].replace(/。$/, "")] };
  }
  if (e.kind === "talk_out") return { ...base, title: "あなたに話しかけた", sub: [text] };
  if (e.kind === "talk") return { ...base, title: "あなたと話した", sub: [text.replace(/^\d+\/\d+[^、]*、/, "")] };
  if (e.kind === "met") {
    const [head, rest] = firstSentence(text);
    return { ...base, title: head, sub: rest ? [rest] : [] };
  }
  return { ...base, title: text, sub: [] };
}

/** 同じことが続くところは1行にまとめ、回数と時間の幅を持たせる */
function groupItems(events: Ev[]): Item[] {
  const out: Item[] = [];
  for (const e of events) {
    const it = toItem(e);
    const last = out[out.length - 1];
    if (last && last.title === it.title) {
      last.count++;
      last.until = it.at;
      last.sub.push(...it.sub);
    } else out.push({ ...it, count: 1 });
  }
  return out;
}

const hourOf = (iso: string) => new Date(iso).getHours();
/** 1日を、時間帯に分ける */
const SLOTS: Array<{ label: string; from: number; to: number }> = [
  { label: "深夜", from: 0, to: 5 },
  { label: "朝", from: 5, to: 11 },
  { label: "昼", from: 11, to: 17 },
  { label: "夕方", from: 17, to: 20 },
  { label: "夜", from: 20, to: 24 },
];

/** 気分の色：気分のよさ（valence）と高ぶり（arousal）から、点の色を決める */
function moodColor(mind?: Inner["mind"], energy?: number): string {
  const v = mind?.valence ?? 0;
  const a = mind?.arousal ?? 40;
  if ((energy ?? 70) < 30 && a < 40) return "#8E8CF0"; // ねむい・ぐったり
  if (v >= 25) return "#FF9F0A"; // うれしい
  if (v <= -20) return "#64A6E8"; // しょんぼり
  return "#34C759"; // おだやか
}

/** 会いたさ：人恋しさ（0〜100）を言葉に */
function longing(social?: number): string {
  const s = social ?? 40;
  return s >= 70 ? "会いたい" : s >= 40 ? "ちょっと" : "平気";
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });
const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export default function Home() {
  const { state, active, reload } = useAppState();
  const [life, setLife] = useState<LifeLite>();
  const [pick, setPick] = useState(false);
  const [diary, setDiary] = useState<{ id: number; text: string; created_at: string }>();
  useEffect(() => {
    if (!active) return;
    void api<LifeLite>(`/api/life?characterId=${active.id}`).then(setLife);
    void api<{ diary: Array<{ id: number; text: string; created_at: string }> }>(`/api/memories?characterId=${active.id}`).then((r) => setDiary(r.diary[0]));
  }, [active]);

  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  const devices = state.devices.filter((d) => d.activated_at && d.character_id === active.id);
  const online = devices.some((d) => d.online);
  const inner = life?.state.inner;
  const energy = inner?.body?.energy;
  // 今日の記録を、古い順に、時間帯ごとに並べる。同じことが続くところは1行にまとめる
  const todayEvents = (life?.events ?? []).filter((e) => DID.includes(e.kind) && isToday(e.world_time)).reverse();
  const today = SLOTS.map((slot) => ({
    label: slot.label,
    items: groupItems(todayEvents.filter((e) => hourOf(e.world_time) >= slot.from && hourOf(e.world_time) < slot.to)),
  })).filter((g) => g.items.length > 0);
  const doing = life?.state.doing?.what ?? active.state.doing?.what;

  return (
    <div className="pb-6">
      {/* 上：いま操作している子（本体）を選ぶ */}
      <div className="flex items-center justify-between px-4 pt-3">
        <button className="flex items-center gap-2.5 py-1 text-left" onClick={() => setPick(true)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={characterImage(active.preset)} alt="" className="h-10 w-10 rounded-full object-cover ring-2 ring-white outline outline-1 outline-line" />
          <span className="flex flex-col leading-[1.3]">
            <span className="text-[15px] font-semibold text-ink">{active.name}</span>
            <span className="flex items-center gap-1 text-xs text-sub">
              {devices.length ? "Sotto" : "アプリのみ"}
              <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
            </span>
          </span>
        </button>
        {devices.length > 0 && (
          <span className="flex h-8 items-center gap-1.5 rounded-full bg-paper2 px-3 text-xs font-medium text-body">
            <span className={`h-1.5 w-1.5 rounded-full ${online ? "bg-[#34C759]" : "bg-note"}`} />
            {online ? "接続中" : "未接続"}
          </span>
        )}
      </div>

      {/* その子の写真と、いま */}
      <div className="relative mx-4 mt-3 h-[372px] overflow-hidden rounded-[32px] shadow-[0_2px_4px_rgba(0,0,0,0.04),0_12px_28px_rgba(0,0,0,0.10)]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={characterImage(active.preset)} alt={`${active.name}の写真`} className="absolute inset-0 h-full w-full object-cover" />
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-[130px] backdrop-blur-[6px]"
          style={{ maskImage: "linear-gradient(180deg, transparent 0%, #000 70%)", WebkitMaskImage: "linear-gradient(180deg, transparent 0%, #000 70%)" }}
        />
        <div aria-hidden className="absolute inset-x-0 bottom-0 h-[190px] bg-[linear-gradient(180deg,rgba(0,0,0,0)_0%,rgba(0,0,0,0.12)_40%,rgba(0,0,0,0.30)_70%,rgba(0,0,0,0.42)_100%)]" />
        <Link
          href={`/character/${active.id}`}
          aria-label={`${active.name}の設定`}
          className="absolute right-3.5 top-3.5 flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-black/30 backdrop-blur-md"
        >
          <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round">
            <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
            <circle cx="16" cy="7" r="2" />
            <circle cx="10" cy="17" r="2" />
          </svg>
        </Link>
        <div className="absolute inset-x-5 bottom-5 text-white [text-shadow:0_1px_2px_rgba(0,0,0,0.3),0_0_14px_rgba(0,0,0,0.28)]">
          <p className="text-[13px] font-medium opacity-85">話した日 {active.state.talkDays ?? 0}日</p>
          <p className="mt-0.5 text-[30px] font-bold leading-[1.2] tracking-[-0.01em]">{active.name}</p>
          {doing && (
            <p className="mt-2.5 flex items-center gap-2 text-[15px] leading-[1.45]">
              <span className="h-1.5 w-1.5 flex-none rounded-full bg-white shadow-[0_0_0_4px_rgba(255,255,255,0.25)]" />
              {doing}
            </p>
          )}
        </div>
      </div>

      {/* いまの状態（3列とも上でそろえる。気分は AI の言葉なので長さが変わる → 2行まで） */}
      <div className="mx-4 mt-6 grid grid-cols-3 items-start">
        <div className="flex flex-col items-center gap-1.5 px-2">
          <p className="text-xs leading-4 text-sub">気分</p>
          <p className="flex min-h-[34px] items-center justify-center gap-[6px]">
            <span className="h-2 w-2 flex-none rounded-full" style={{ background: moodColor(inner?.mind, energy) }} />
            <span className={`line-clamp-2 text-center font-semibold text-ink ${(inner?.mind?.label ?? "").length > 5 ? "text-[15px] leading-[1.35]" : "text-[20px] leading-[34px]"}`}>
              {inner?.mind?.label ?? "—"}
            </span>
          </p>
        </div>
        <div className="flex flex-col items-center gap-1.5 border-l border-line px-2">
          <p className="text-xs leading-4 text-sub">元気</p>
          <p className="flex min-h-[34px] items-baseline justify-center gap-[3px]">
            <span className="font-mont text-[28px] font-semibold leading-[34px] tracking-[-0.02em] text-ink tabular-nums">{energy != null ? Math.round(energy) : "—"}</span>
            <span className="text-[13px] font-medium text-note">/100</span>
          </p>
        </div>
        <div className="flex flex-col items-center gap-1.5 border-l border-line px-2">
          <p className="text-xs leading-4 text-sub">会いたさ</p>
          <p className="flex min-h-[34px] items-center justify-center">
            <span className="text-center text-[20px] font-semibold leading-[34px] text-ink">{longing(inner?.body?.social)}</span>
          </p>
        </div>
      </div>

      {/* 今日やったこと */}
      <div className="mx-4 mt-8 flex items-baseline justify-between">
        <h2 className="text-[20px] font-bold tracking-[-0.01em] text-ink">今日やったこと</h2>

      </div>
      {today.length > 0 ? (
        <div className="mx-4 mt-1">
          {today.map((g) => (
            <div key={g.label} className="mt-3">
              <p className="text-[13px] font-semibold text-sub">{g.label}</p>
              <div className="relative mt-1">
                <div aria-hidden className="absolute bottom-3 left-[55px] top-3 w-px bg-line" />
                {g.items.map((it) => (
                  <div key={it.id} className="flex items-start py-1.5">
                    <span className="w-11 shrink-0 pt-[1px] font-mont text-[13px] leading-6 text-note tabular-nums">{hhmm(it.at)}</span>
                    <span className="relative flex w-6 shrink-0 justify-center pt-[9px]">
                      <span className="h-[7px] w-[7px] rounded-full border-[1.5px] border-accent2 bg-white" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] leading-6 text-ink">
                        {it.title}
                        {it.count > 1 && <span className="ml-1.5 text-[13px] text-note">×{it.count}{it.until ? `（〜${hhmm(it.until)}）` : ""}</span>}
                      </span>
                      {it.sub.length > 0 && (
                        <span className="block truncate text-[13px] leading-5 text-note">{it.count > 1 && it.title !== "あなたに話しかけた" ? it.sub.join("・") : it.sub[it.sub.length - 1]}</span>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mx-4 mt-3 text-sm text-sub">今日はまだ、のんびりしているみたい。</p>
      )}

      {/* いちばん新しい日記（その子の暮らしへの入口） */}
      <div className="mx-4 mt-8 flex items-baseline justify-between">
        <h2 className="text-[20px] font-bold tracking-[-0.01em] text-ink">日記</h2>
        <Link href="/life" className="flex items-center gap-0.5 py-2 text-sm font-semibold text-ink">
          すべて見る
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </Link>
      </div>
      {diary ? (
        <Link href="/life" className="card mx-4 mt-2 block">
          <p className="text-[13px] font-semibold text-sub">{new Date(diary.created_at).toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" })}</p>
          <p className="mt-2 line-clamp-4 text-[15px] leading-[1.8] text-ink">{diary.text}</p>
        </Link>
      ) : (
        <p className="mx-4 mt-2 text-sm text-sub">1日の終わりに、{active.name}が日記を書きます。</p>
      )}

      {/* 子の切り替え */}
      <Sheet open={pick} onClose={() => setPick(false)}>
        <p className="text-base font-bold text-ink">どの子にする？</p>
        <div className="mt-4 space-y-2">
          {state.characters.map((c) => (
            <button
              key={c.id}
              className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left ${c.id === active.id ? "bg-paper2" : ""}`}
              onClick={async () => {
                await api("/api/settings", { method: "PUT", json: { activeCharacterId: c.id } });
                setPick(false);
                void reload();
              }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={characterImage(c.preset)} alt="" className="h-11 w-11 rounded-full object-cover" />
              <span className="flex-1 text-[15px] font-semibold text-ink">{c.name}</span>
              {c.id === active.id && <span className="text-xs text-sub">いま</span>}
            </button>
          ))}
        </div>
        <Link href="/create" className="btn btn-ghost mt-4 w-full">新しい子を迎える</Link>
      </Sheet>
    </div>
  );
}
