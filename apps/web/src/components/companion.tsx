"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CharacterStep, STEP_META, type EditorStep } from "@/components/CharacterEditor";
import { characterImage } from "@/components/ui";
import { api, voiceWsUrl, type AppState, type Profile, type Settings } from "@/lib/client";
import { useTalk } from "@/lib/useTalk";

type Mem = { id: number; kind: string; text: string; created_at: string };
export const STAGES = ["出会ったばかり", "知り合い", "なじんできた", "仲良し", "相棒"];

/** 日付の見出し：今日／昨日／12月8日（月） */
function dayLabel(iso: string): string {
  const d = new Date(iso);
  const t = new Date();
  const y = new Date(t.getTime() - 86400000);
  if (d.toDateString() === t.toDateString()) return "今日";
  if (d.toDateString() === y.toDateString()) return "昨日";
  return d.toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short" });
}
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" });

function Bubble(props: { mine: boolean; children: React.ReactNode; meta?: string; label?: string; faint?: boolean }) {
  return (
    <div className={`flex flex-col ${props.mine ? "items-end" : "items-start"}`}>
      {props.label && <p className="mb-1 px-1 text-[11px] font-medium text-sub">{props.label}</p>}
      <div
        className={`max-w-[78%] whitespace-pre-wrap rounded-[20px] px-4 py-2.5 text-[15px] leading-[1.6] ${
          props.mine ? `rounded-br-md bg-ink text-white ${props.faint ? "opacity-60" : ""}` : "rounded-bl-md bg-paper2 text-ink"
        }`}
      >
        {props.children}
      </div>
      {props.meta && <p className="mt-1 px-1 font-mont text-[11px] text-note tabular-nums">{props.meta}</p>}
    </div>
  );
}

export function TalkTab(props: { state: AppState; characterId: string; onAfter: () => void }) {
  const talk = useTalk(voiceWsUrl(props.state.voiceWs), props.characterId, props.state.voiceTicket);
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const holding = useRef(false);
  const active = props.state.characters.find((c) => c.id === props.characterId);
  // 会話は1本の流れ：本体・web・その子からの話しかけを、この画面で続けて見る
  const [thread, setThread] = useState<ThreadMsg[]>([]);
  const loadThread = useCallback(
    () => api<{ messages: ThreadMsg[] }>(`/api/thread?characterId=${props.characterId}`).then((r) => setThread(r.messages)),
    [props.characterId],
  );
  useEffect(() => {
    void loadThread();
    const t = setInterval(() => void loadThread(), 20000);
    return () => clearInterval(t);
  }, [loadThread]);
  const past = thread.filter((m) => m.session_id !== talk.sessionId);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [talk.lines, talk.partial, past.length]);

  const statusLabel: Record<string, string> = {
    connecting: "つないでいます…",
    listening: "聞いています",
    thinking: "考えています…",
    speaking: "話しています",
    error: "つながりません",
  };

  // 長押しして離す、または、タップで始めてもう一度タップで止める
  const downAt = useRef(0);
  const toggled = useRef(false);
  const down = () => {
    if (toggled.current) {
      toggled.current = false;
      talk.stopTalk();
      return;
    }
    if (talk.status === "idle" || talk.status === "speaking") {
      holding.current = true;
      downAt.current = performance.now();
      void talk.startTalk();
    }
  };
  const up = () => {
    if (!holding.current) return;
    holding.current = false;
    if (performance.now() - downAt.current < 400) {
      toggled.current = true; // 短いタップ：話し終わったらもう一度押して止める
      return;
    }
    talk.stopTalk();
  };
  const send = () => {
    if (!text.trim()) return;
    talk.sendText(text);
    setText("");
  };
  const listening = talk.status === "listening";
  const status = talk.error || statusLabel[talk.status];

  let lastDay = "";
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-3 px-4 pb-4 pt-2">
        {past.map((m) => {
          const day = dayLabel(m.created_at);
          const head = day !== lastDay ? ((lastDay = day), day) : null;
          return (
            <div key={m.id}>
              {head && <p className="py-3 text-center text-[12px] font-medium text-note">{head}</p>}
              <Bubble
                mine={m.role === "user"}
                label={m.source === "haru" ? `${active?.name ?? "その子"}から話しかけてきた` : undefined}
                meta={`${timeOf(m.created_at)}${m.source === "device" ? "・本体で" : ""}`}
              >
                {m.text}
              </Bubble>
            </div>
          );
        })}
        {talk.lines.length === 0 && past.length === 0 && (
          <div className="flex flex-col items-center py-16 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {active && <img src={characterImage(active.preset)} alt="" className="h-20 w-20 rounded-full object-cover" />}
            <p className="mt-4 text-[17px] font-semibold text-ink">{active?.name ?? "その子"}と、まだ話していません</p>
            <p className="mt-1 text-sm text-sub">本体がなくても、ここから話せます</p>
            <button className="chip mt-5" disabled={talk.status !== "idle"} onClick={talk.askOpening}>
              向こうから話しかけてもらう
            </button>
          </div>
        )}
        {talk.lines.length > 0 && past.length > 0 && dayLabel(new Date().toISOString()) !== lastDay && (
          <p className="py-3 text-center text-[12px] font-medium text-note">今日</p>
        )}
        {talk.lines.map((l, i) => (
          <Bubble key={i} mine={l.who === "user"}>{l.text}</Bubble>
        ))}
        {talk.partial && <Bubble mine faint>{talk.partial}</Bubble>}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-[61px] z-10 bg-white/85 px-4 pb-3 pt-2 backdrop-blur-xl">
        {status && (
          <p className="mb-2 flex items-center justify-center gap-1.5 text-xs font-medium text-sub">
            {listening && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#FF3B30]" />}
            {status}
          </p>
        )}
        <div className="flex items-center gap-2">
          <form
            className="flex h-11 flex-1 items-center rounded-full bg-paper2 pl-4 pr-1"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            <input
              className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-note"
              placeholder="メッセージ"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
            {text.trim() && (
              <button aria-label="送る" disabled={talk.status === "thinking"} className="flex h-9 w-9 items-center justify-center rounded-full bg-ink disabled:opacity-30">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="#fff" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5M6 11l6-6 6 6" /></svg>
              </button>
            )}
          </form>
          <button
            aria-label="押して話す"
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-all disabled:opacity-30 ${listening ? "scale-110 bg-[#FF3B30]" : "bg-ink"}`}
            disabled={talk.status === "connecting" || talk.status === "thinking" || talk.status === "error"}
            style={{ touchAction: "none", userSelect: "none", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              down();
            }}
            onPointerUp={up}
            onPointerCancel={up}
          >
            {listening && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-[#FF3B30]/40" />}
            <svg viewBox="0 0 24 24" className="relative h-5 w-5" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <rect x="9" y="3" width="6" height="12" rx="3" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
          </button>
        </div>
        {talk.status === "idle" && !text && <p className="mt-1.5 text-center text-[11px] text-note">マイクは長押しで話す。タップで始めて、もう一度タップで止める</p>}
      </div>
    </div>
  );
}

export function DiaryTab({ characterId }: { characterId: string }) {
  const [diary, setDiary] = useState<Mem[]>();
  useEffect(() => {
    api<{ diary: Mem[] }>(`/api/memories?characterId=${characterId}`).then((r) => setDiary(r.diary));
  }, [characterId]);
  return (
    <div className="space-y-3 px-4 py-4">
      <p className="px-1 text-[13px] text-sub">話した日の終わりに、この子が自分の言葉で書く日記です。</p>
      {diary?.length === 0 && <p className="py-12 text-center text-sm text-note">まだ日記はありません。2回以上やりとりすると書かれます。</p>}
      {diary?.map((d) => (
        <article key={d.id} className="card">
          <p className="text-[13px] font-semibold text-sub">{dayLabel(d.created_at)}</p>
          <p className="mt-2 text-[15px] leading-[1.8] text-ink">{d.text}</p>
        </article>
      ))}
    </div>
  );
}

export function MemoryTab({ characterId }: { characterId: string }) {
  const [mem, setMem] = useState<{ facts: Mem[]; summaries: Mem[] }>();
  const load = useCallback(
    () => api<{ facts: Mem[]; summaries: Mem[] }>(`/api/memories?characterId=${characterId}`).then(setMem),
    [characterId],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const del = async (id: number) => {
    await api(`/api/memories/${id}`, { method: "DELETE" });
    void load();
  };
  return (
    <div className="space-y-7 px-4 py-4">
      <section>
        <p className="mb-2 px-1 text-[13px] text-sub">この子が覚えている、あなたのこと。いつでも消せます。</p>
        {mem?.facts.length === 0 ? (
          <p className="py-8 text-center text-sm text-note">まだ何も覚えていません</p>
        ) : (
          <div className="ios-group">
            {mem?.facts.map((f) => (
              <div key={f.id} className="flex items-start gap-3 py-3">
                <p className="flex-1 text-[15px] leading-6 text-ink">{f.text}</p>
                <button className="shrink-0 py-0.5 text-[13px] text-note" onClick={() => del(f.id)}>消す</button>
              </div>
            ))}
          </div>
        )}
      </section>
      {!!mem?.summaries.length && (
        <section>
          <h3 className="mb-2 px-1 text-[13px] font-semibold text-sub">これまでの会話のあらすじ</h3>
          <div className="ios-group">
            {mem.summaries.map((s) => (
              <div key={s.id} className="flex items-start gap-3 py-3">
                <p className="flex-1 text-sm leading-6 text-body">{s.text}</p>
                <button className="shrink-0 py-0.5 text-[13px] text-note" onClick={() => del(s.id)}>消す</button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function SettingsTab({ state, onChange }: { state: AppState; onChange: () => void }) {
  const active = state.characters.find((c) => c.id === state.settings.activeCharacterId) ?? state.characters[0];
  const [profile, setProfile] = useState<Profile>(active.profile);
  const [open, setOpen] = useState<EditorStep | null>(null);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setProfile(active.profile);
  }, [active.id, active.profile]);

  const setS = async (patch: Partial<Settings>) => {
    await api("/api/settings", { method: "PUT", json: patch });
    onChange();
  };
  const saveProfile = async () => {
    await api("/api/characters", { method: "POST", json: { id: active.id, preset: active.preset, profile } });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    onChange();
  };

  return (
    <div className="space-y-8 px-5 py-5">
      <section>
        <p className="label mb-3">CHARACTER</p>
        <div className="flex flex-wrap gap-2">
          {state.characters.map((c) => (
            <button key={c.id} className="chip" data-on={c.id === active.id} onClick={() => setS({ activeCharacterId: c.id })}>{c.name}</button>
          ))}
          <Link href="/onboarding" className="chip">＋ 新しい子</Link>
        </div>
      </section>

      <section>
        <p className="mb-2 text-sm font-bold text-ink">{active.name}の設定</p>
        <div className="divide-y divide-line rounded-2xl border border-line bg-white">
          {(Object.keys(STEP_META) as EditorStep[]).map((s) => (
            <div key={s}>
              <button className="flex w-full items-center justify-between px-4 py-3 text-left text-sm" onClick={() => setOpen(open === s ? null : s)}>
                <span className="font-bold text-ink">{STEP_META[s].label.replace(/^\d+ /, "")}</span>
                <span className="text-note">{open === s ? "－" : "＋"}</span>
              </button>
              {open === s && (
                <div className="px-4 pb-5">
                  <CharacterStep step={s} profile={profile} voices={state.voices} onChange={setProfile} />
                </div>
              )}
            </div>
          ))}
        </div>
        <button className="btn mt-3 w-full" onClick={saveProfile}>{saved ? "保存しました" : "保存する"}</button>
      </section>

      <section className="space-y-4">
        <p className="label">CONVERSATION</p>
        <Row label="会話のモデル" hint="Haiku は速くて安い。Sonnet と比べられます">
          <select className="field !w-auto !py-2 text-sm" value={state.settings.model} onChange={(e) => setS({ model: e.target.value as Settings["model"] })}>
            <option value="claude-haiku-5-5">Claude Haiku 5.5</option>
            <option value="claude-sonnet-5-5">Claude Sonnet 5.5</option>
          </select>
        </Row>
        <Row label="名前を呼ぶ頻度" hint="試作で確かめる問いのひとつ">
          <select className="field !w-auto !py-2 text-sm" value={state.settings.nameCall} onChange={(e) => setS({ nameCall: e.target.value as Settings["nameCall"] })}>
            <option value="often">よく呼ぶ</option>
            <option value="sometimes">ときどき</option>
            <option value="rarely">めったに呼ばない</option>
          </select>
        </Row>
        <Toggle label="向こうから話しかける" hint="つないだとき、前回の続きから話しかけてくる" on={state.settings.openingFromMemory} onChange={(v) => setS({ openingFromMemory: v })} />
        <Toggle label="セーフティーモード" hint="子どもが使うとき用。話さない話題を決め、引き止めない" on={state.settings.safetyMode} onChange={(v) => setS({ safetyMode: v })} />
      </section>

      <section className="space-y-3">
        <p className="label">DEVICES</p>
        {state.devices.filter((d) => d.activated_at).length === 0 && (
          <Link href="/activate" className="card block text-sm text-ink">Sotto をつなぐ →</Link>
        )}
        {state.devices
          .filter((d) => d.activated_at)
          .map((d) => (
            <div key={d.id} className="card !py-3 text-sm">
              <p className="font-mont text-xs text-accent">{d.id}</p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-ink">話し相手</span>
                <select className="field !w-auto !py-1.5 text-sm" value={d.character_id ?? ""} onChange={async (e) => { await api("/api/activate", { method: "PUT", json: { deviceId: d.id, characterId: e.target.value } }); onChange(); }}>
                  {state.characters.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <p className="mt-1 text-xs text-note">最後に話した：{d.last_seen_at ? new Date(d.last_seen_at).toLocaleString("ja-JP") : "まだ"}</p>
            </div>
          ))}
        <Link href="/activate" className="text-xs text-sub underline">別の Sotto を追加する</Link>
      </section>
    </div>
  );
}

export function Row(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <p className="text-[15px] text-ink">{props.label}</p>
        {props.hint && <p className="mt-0.5 text-xs leading-[1.5] text-note">{props.hint}</p>}
      </div>
      {props.children}
    </div>
  );
}

export function Toggle(props: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={props.label} hint={props.hint}>
      <button
        role="switch"
        aria-checked={props.on}
        aria-label={props.label}
        className={`relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors ${props.on ? "bg-ink" : "bg-accent3"}`}
        onClick={() => props.onChange(!props.on)}
      >
        <span className={`absolute top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.18)] transition-all ${props.on ? "left-[22px]" : "left-[2px]"}`} />
      </button>
    </Row>
  );
}

type LogTurn = { id: number; role: string; text: string; metrics: Record<string, number | string> | null; created_at: string; source: string };

export function LogsTab() {
  const [data, setData] = useState<{ turns: LogTurn[]; totals: { cost: number; turns: number } }>();
  useEffect(() => {
    api<{ turns: LogTurn[]; totals: { cost: number; turns: number } }>("/api/logs").then(setData);
  }, []);
  if (!data) return <p className="p-5 text-sm text-sub">読み込み中…</p>;
  const ai = data.turns.filter((t) => t.role === "assistant" && t.metrics);
  const avg = (k: string) => {
    const v = ai.map((t) => Number(t.metrics?.[k])).filter((n) => Number.isFinite(n) && n >= 0);
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null;
  };
  return (
    <div className="space-y-5 px-5 py-5">
      <p className="label">LOGS</p>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="返事の数" value={`${data.totals.turns}`} />
        <Stat label="会話モデルの費用（累計）" value={`$${Number(data.totals.cost).toFixed(4)}`} />
        <Stat label="最初の文まで（平均）" value={avg("firstSentenceMs") !== null ? `${avg("firstSentenceMs")}ms` : "―"} />
        <Stat label="最初の音まで（平均）" value={avg("ttsFirstAudioMs") !== null ? `${avg("ttsFirstAudioMs")}ms` : "―"} />
      </div>
      <p className="text-xs text-note">人どうしの返事の間は0.2〜0.5秒。0.6秒未満なら「すぐ」と感じる目安。聞き取りの確定時間は別に足されます。</p>
      <div className="space-y-2">
        {data.turns.map((t) => (
          <div key={t.id} className="border-b border-line py-2 text-sm">
            <p className="text-xs text-note">
              {t.role === "user" ? "あなた" : "相手"}・{t.source}・{new Date(t.created_at).toLocaleTimeString("ja-JP")}
              {t.metrics && ` ・${t.metrics.model}・文 ${t.metrics.firstSentenceMs}ms${t.metrics.ttsFirstAudioMs !== undefined ? `・音 ${t.metrics.ttsFirstAudioMs}ms` : ""}・$${Number(t.metrics.costUsd).toFixed(5)}`}
            </p>
            <p className="text-ink">{t.text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="card !p-3">
      <p className="text-[11px] text-sub">{label}</p>
      <p className="mt-1 font-mont text-xl font-bold text-ink">{value}</p>
    </div>
  );
}

type ThreadMsg = { id: number; session_id: number; role: string; text: string; created_at: string; source: string };
type LifeEv = { id: number; world_time: string; kind: string; text: string };
type NoteRow = { id: number; kind: string; title: string; body: string; updated_at: string };
type InnerV = {
  body: { energy: number; curiosity: number; social: number };
  mind: { valence: number; arousal: number; label: string; why: string };
  relation?: { trust: number; closeness: number; comfort: number };
};
type LifeView = {
  world: { name: string; location: string; nowLabel: string; season: string; weather: string } | null;
  soul?: { being: string; drives: string[]; norms: string[] };
  state: { mood?: { label: string; why: string } | null; doing?: { what: string } | null; heartbeatAt?: string; inner?: InnerV };
  notes: NoteRow[];
  requests?: Array<{ id: number; kind: string; what: string; dueLabel: string }>;
  history: Array<{ at: string; cause: string; inner: InnerV }>;
  events: LifeEv[];
};
const KIND: Record<string, string> = {
  action: "したこと",
  thought: "考えた",
  feeling: "感じた",
  search: "調べた",
  note: "ノート",
  to_tell: "話したいこと",
  rest: "何もしない",
  talk: "話した",
  talk_out: "話しかけた",
  self: "自分のこと",
  request: "頼まれた",
  request_done: "頼まれごと",
};
const NOTE_KIND: Record<string, string> = { note: "ノート", project: "やりかけ", collection: "コレクション" };
const jstParts = (iso: string) => {
  const j = new Date(Date.parse(iso) + 9 * 3600 * 1000).toISOString();
  return { date: j.slice(0, 10), hm: j.slice(11, 16) };
};

function Block(props: { title: string; children: React.ReactNode; sub?: string }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-[20px] font-bold tracking-[-0.01em] text-ink">{props.title}</h2>
      {props.sub && <p className="-mt-1 mb-2 px-1 text-[13px] text-sub">{props.sub}</p>}
      {props.children}
    </section>
  );
}

export function LifeTab({ characterId, onAfter }: { characterId: string; onAfter: () => void }) {
  const [view, setView] = useState<LifeView>();
  const [busy, setBusy] = useState<string>();
  const [showSoul, setShowSoul] = useState(false);
  const [showInner, setShowInner] = useState(false);
  const [openNote, setOpenNote] = useState<number>();
  const load = useCallback(() => api<LifeView>(`/api/life?characterId=${characterId}`).then(setView), [characterId]);
  useEffect(() => {
    void load();
  }, [load]);
  const wake = async () => {
    setBusy("wake");
    try {
      await api("/api/life/advance", { method: "POST", json: { characterId } });
      await load();
      onAfter();
    } finally {
      setBusy(undefined);
    }
  };
  if (!view) return <p className="p-5 text-sm text-sub">読み込み中…</p>;
  if (!view.world) return <p className="p-5 text-sm text-sub">この子はまだ世界にいません。</p>;
  const w = view.world;
  const days = new Map<string, LifeEv[]>();
  for (const e of view.events) {
    const d = jstParts(e.world_time).date;
    days.set(d, [...(days.get(d) ?? []), e]);
  }
  const tell = view.notes.filter((n) => n.kind === "to_tell");
  const notes = view.notes.filter((n) => n.kind !== "to_tell");
  const weekday = (d: string) => new Date(`${d}T12:00:00+09:00`).toLocaleDateString("ja-JP", { month: "long", day: "numeric", weekday: "short", timeZone: "Asia/Tokyo" });
  const todayJst = jstParts(new Date().toISOString()).date;
  return (
    <div className="space-y-9 px-4 py-4">
      {/* いま */}
      <section className="card">
        <div className="flex items-baseline justify-between text-[13px] text-sub">
          <span>{w.location}・{w.season}</span>
          <span className="font-mont tabular-nums">{w.nowLabel}</span>
        </div>
        {view.state.doing && <p className="mt-2 text-[19px] font-semibold leading-[1.45] text-ink">{view.state.doing.what}</p>}
        {view.state.mood && (
          <p className="mt-2 text-sm leading-6 text-body">
            気分は「{view.state.mood.label}」<span className="text-sub">　{view.state.mood.why}</span>
          </p>
        )}
        <p className="mt-3 border-t border-line pt-3 text-xs leading-5 text-sub">{w.weather}</p>
      </section>

      <Block title="話したいこと" sub="次に話すとき、切り出そうと思っていること">
        {tell.length === 0 ? (
          <p className="px-1 text-sm text-note">いまはありません</p>
        ) : (
          <div className="ios-group">
            {tell.map((n) => <p key={n.id} className="py-3 text-[15px] leading-6 text-ink">{n.title}</p>)}
          </div>
        )}
      </Block>

      <Block title="頼まれていること">
        {!view.requests?.length ? (
          <p className="px-1 text-sm text-note">いまはありません</p>
        ) : (
          <div className="ios-group">
            {view.requests.map((r) => (
              <div key={r.id} className="flex items-baseline justify-between gap-3 py-3">
                <p className="text-[15px] leading-6 text-ink">{r.what}</p>
                <span className="shrink-0 text-xs text-sub">{r.kind === "remind" ? `${r.dueLabel} に知らせる` : "調べている"}</span>
              </div>
            ))}
          </div>
        )}
      </Block>

      <Block title="ノート" sub="この子が自分のために書いているもの">
        {notes.length === 0 ? (
          <p className="px-1 text-sm text-note">まだありません</p>
        ) : (
          <div className="ios-group">
            {notes.map((n) => (
              <button key={n.id} className="block w-full py-3 text-left" onClick={() => setOpenNote(openNote === n.id ? undefined : n.id)}>
                <span className="flex items-center gap-2">
                  <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-sub">{NOTE_KIND[n.kind] ?? n.kind}</span>
                  <span className="flex-1 text-[15px] text-ink">{n.title}</span>
                  <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 text-note transition-transform ${openNote === n.id ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                </span>
                {openNote === n.id && <span className="mt-2 block whitespace-pre-wrap text-[13px] leading-6 text-body">{n.body}</span>}
              </button>
            ))}
          </div>
        )}
      </Block>

      <Block title="記録">
        {view.events.length === 0 && <p className="px-1 text-sm text-note">まだ記録がありません。</p>}
        <div className="space-y-6">
          {[...days.entries()].map(([d, evs]) => (
            <div key={d}>
              <p className="mb-1 px-1 text-[13px] font-semibold text-sub">{d === todayJst ? "今日" : weekday(d)}</p>
              <div className="relative">
                <div aria-hidden className="absolute bottom-4 left-[55px] top-4 w-px bg-line" />
                {evs.map((e, i) => (
                  <div key={e.id} className="flex items-start py-2">
                    <span className="w-11 shrink-0 pt-px font-mont text-[13px] text-note tabular-nums">{jstParts(e.world_time).hm}</span>
                    <span className="relative flex w-6 shrink-0 justify-center pt-[7px]">
                      <span className={`h-[7px] w-[7px] rounded-full ${i === 0 && d === todayJst ? "bg-ink" : "border-[1.5px] border-accent2 bg-white"}`} />
                    </span>
                    <span className="flex-1">
                      <span className="block text-[11px] font-medium text-note">{KIND[e.kind] ?? e.kind}</span>
                      <span className="block text-[15px] leading-6 text-ink">{e.text}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Block>

      {/* 試作で確かめるための表示 */}
      <Block title="試作用" sub="話していない間も、30分ごとに目を覚まして、自分で過ごし方を決めています">
        <div className="ios-group">
          <div className="flex items-center justify-between gap-3 py-3">
            <div>
              <p className="text-[15px] text-ink">いま起こす</p>
              <p className="text-xs text-note">最後に起きた：{view.state.heartbeatAt ? new Date(view.state.heartbeatAt).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "まだ"}</p>
            </div>
            <button className="chip !bg-white" disabled={!!busy} onClick={wake}>{busy === "wake" ? "過ごしています…（1分ほど）" : "起こす"}</button>
          </div>
          {view.state.inner && (
            <div className="py-3">
              <button className="flex w-full items-center justify-between text-left" onClick={() => setShowInner(!showInner)}>
                <span className="text-[15px] text-ink">内側の状態</span>
                <svg viewBox="0 0 24 24" className={`h-4 w-4 text-note transition-transform ${showInner ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
              </button>
              {showInner && <div className="mt-3"><InnerPanel inner={view.state.inner} history={view.history} /></div>}
            </div>
          )}
          {view.soul && (
            <div className="py-3">
              <button className="flex w-full items-center justify-between text-left" onClick={() => setShowSoul(!showSoul)}>
                <span className="text-[15px] text-ink">この子の魂（欲求と規範）</span>
                <svg viewBox="0 0 24 24" className={`h-4 w-4 text-note transition-transform ${showSoul ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
              </button>
              {showSoul && (
                <div className="mt-2 space-y-2 text-xs leading-5 text-sub">
                  <p>{view.soul.being}</p>
                  <p className="font-semibold text-ink">欲求と関心</p>
                  {view.soul.drives.map((d) => <p key={d}>・{d}</p>)}
                  <p className="font-semibold text-ink">時間の使い方のきまり</p>
                  {view.soul.norms.map((n) => <p key={n}>・{n}</p>)}
                </div>
              )}
            </div>
          )}
          <button
            className="block w-full py-3 text-left text-[15px] text-[#FF3B30]"
            disabled={!!busy}
            onClick={async () => {
              if (!confirm("会話の記録（覚えていること・日記・話した記録）を消して、出会う前に戻します。ノートと暮らしの記録は残ります。")) return;
              setBusy("reset");
              try {
                await api("/api/life/reset", { method: "POST", json: { characterId } });
                await load();
                onAfter();
              } finally {
                setBusy(undefined);
              }
            }}
          >
            会話の記録を消して、出会う前に戻す
          </button>
        </div>
      </Block>
    </div>
  );
}

function Bar({ label, value, min = 0, max = 100, hint }: { label: string; value: number; min?: number; max?: number; hint?: string }) {
  const pct = ((value - min) / (max - min)) * 100;
  const zero = min < 0 ? ((0 - min) / (max - min)) * 100 : 0;
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-20 shrink-0 text-sub">{label}</span>
      <div className="relative h-1.5 flex-1 rounded-full bg-white">
        {min < 0 && <span className="absolute top-[-2px] h-3 w-px bg-note" style={{ left: `${zero}%` }} />}
        <span className="absolute top-0 h-2 rounded-full bg-ink" style={{ left: `${Math.min(zero, pct)}%`, width: `${Math.abs(pct - zero)}%` }} />
      </div>
      <span className="w-8 shrink-0 text-right font-mont text-note">{value}</span>
      {hint && <span className="sr-only">{hint}</span>}
    </div>
  );
}

export function InnerPanel({ inner, history }: { inner: InnerV; history: Array<{ at: string; cause: string; inner: InnerV }> }) {
  const [open, setOpen] = useState(false);
  const d = (a: number, b: number) => (a === b ? "" : `${b > a ? "+" : ""}${b - a}`);
  return (
    <div className="space-y-3">
      <p className="text-xs text-note">本人は書き換えられない。体は時間と行動で、心と関係は出来事の受け止めで動く</p>
      <p className="text-[11px] font-bold text-sub">体に近い層</p>
      <Bar label="元気" value={inner.body.energy} />
      <Bar label="知りたい気持ち" value={inner.body.curiosity} />
      <Bar label="人恋しさ" value={inner.body.social} />
      <p className="text-[11px] font-bold text-sub">心に近い層</p>
      <Bar label="気分のよさ" value={inner.mind.valence} min={-100} max={100} />
      <Bar label="高ぶり" value={inner.mind.arousal} />
      <p className="text-xs text-ink">「{inner.mind.label}」<span className="text-sub">{inner.mind.why}</span></p>
      <p className="text-[11px] font-bold text-sub">あなたとの関係</p>
      <Bar label="信頼" value={inner.relation?.trust ?? 0} />
      <Bar label="親しみ" value={inner.relation?.closeness ?? 0} />
      <Bar label="安心" value={inner.relation?.comfort ?? 0} />
      <button className="text-xs text-sub underline" onClick={() => setOpen(!open)}>{open ? "動きの記録を閉じる" : "どう動いてきたかを見る"}</button>
      {open && (
        <div className="space-y-1 border-t border-line pt-2">
          {history.map((h, i) => {
            const prev = history[i + 1]?.inner;
            return (
              <div key={h.at} className="text-[11px] leading-5 text-sub">
                <span className="mr-2 font-mont text-note">{new Date(h.at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span>
                <span className="text-ink">{h.cause}</span>：「{h.inner.mind.label}」
                {prev && (
                  <span className="ml-1 font-mont">
                    元気{d(prev.body.energy, h.inner.body.energy) || "±0"} 気分{d(prev.mind.valence, h.inner.mind.valence) || "±0"} 人恋しさ{d(prev.body.social, h.inner.body.social) || "±0"}
                    {((prev.relation?.trust ?? 0) !== (h.inner.relation?.trust ?? 0) || (prev.relation?.closeness ?? 0) !== (h.inner.relation?.closeness ?? 0)) &&
                      ` 信頼${d(prev.relation?.trust ?? 0, h.inner.relation?.trust ?? 0) || "±0"} 親しみ${d(prev.relation?.closeness ?? 0, h.inner.relation?.closeness ?? 0) || "±0"}`}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
