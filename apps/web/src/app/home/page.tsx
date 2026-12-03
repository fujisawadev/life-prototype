"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CharacterStep, STEP_META, type EditorStep } from "@/components/CharacterEditor";
import { api, voiceWsUrl, type AppState, type Profile, type Settings } from "@/lib/client";
import { useTalk } from "@/lib/useTalk";

type Tab = "talk" | "life" | "diary" | "memory" | "settings" | "logs";
type Mem = { id: number; kind: string; text: string; created_at: string };
const STAGES = ["出会ったばかり", "知り合い", "なじんできた", "仲良し", "相棒"];

export default function Home() {
  const [state, setState] = useState<AppState>();
  const [tab, setTab] = useState<Tab>("talk");
  const reload = useCallback(() => api<AppState>("/api/state").then(setState), []);
  useEffect(() => {
    void reload();
  }, [reload]);

  if (!state) return <main className="p-10 text-sm text-sub">読み込み中…</main>;
  const active = state.characters.find((c) => c.id === state.settings.activeCharacterId) ?? state.characters[0];

  return (
    <main className="mx-auto flex h-dvh w-full max-w-md flex-col">
      <header className="flex items-center gap-3 border-b border-line px-5 py-3">
        <div className="ph h-10 w-10 shrink-0 !rounded-full !p-0 text-[9px]">画像</div>
        <div className="flex-1">
          <p className="text-base font-bold leading-tight text-ink">{active.name}</p>
          <p className="text-xs text-sub">
            {active.state.doing?.what ? `${active.state.doing.what}・${active.state.mood?.label ?? ""}` : `${STAGES[active.state.stage ?? 0]}・話した日 ${active.state.talkDays ?? 0}日`}
          </p>
        </div>
        <Link href="/" className="font-mont text-xs font-black tracking-[0.2em] text-ink">CORE</Link>
      </header>

      <div className="flex-1 overflow-y-auto">
        {tab === "talk" && <TalkTab state={state} characterId={active.id} onAfter={reload} />}
        {tab === "life" && <LifeTab characterId={active.id} onAfter={reload} />}
        {tab === "diary" && <DiaryTab characterId={active.id} />}
        {tab === "memory" && <MemoryTab characterId={active.id} />}
        {tab === "settings" && <SettingsTab state={state} onChange={reload} />}
        {tab === "logs" && <LogsTab />}
      </div>

      <nav className="grid grid-cols-6 border-t border-line bg-paper text-[11px]">
        {(
          [
            ["talk", "話す"],
            ["life", "暮らし"],
            ["diary", "日記"],
            ["memory", "覚えて"],
            ["settings", "設定"],
            ["logs", "記録"],
          ] as Array<[Tab, string]>
        ).map(([t, label]) => (
          <button key={t} className={`py-3 ${tab === t ? "font-bold text-ink" : "text-note"}`} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </nav>
    </main>
  );
}

function TalkTab(props: { state: AppState; characterId: string; onAfter: () => void }) {
  const talk = useTalk(voiceWsUrl(props.state.voiceWs), props.characterId);
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const holding = useRef(false);
  // 会話は1本の流れ：本体・web・ハルからの話しかけを、この画面で続けて見る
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
    idle: "長押しして話す／タップで始めて、もう一度タップで止める",
    listening: "聞いています…（離すか、もう一度タップで止まる）",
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

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-3 px-5 py-4">
        {past.map((m) => (
          <div key={m.id} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-[15px] leading-7 ${m.role === "user" ? "bg-ink/80 text-paper" : m.source === "haru" ? "bg-accent/10 text-ink ring-1 ring-accent/40" : "bg-white text-ink ring-1 ring-line"}`}>
              {m.text}
              <p className="mt-1 font-mont text-[10px] text-note">
                {new Date(m.created_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                {m.source === "haru" ? "・ハルから話しかけた" : m.source === "device" ? "・本体" : ""}
              </p>
            </div>
          </div>
        ))}
        {past.length > 0 && talk.lines.length === 0 && <p className="text-center text-[10px] text-note">― ここから今の会話 ―</p>}
        {talk.lines.length === 0 && past.length === 0 && (
          <div className="py-8 text-center">
            <p className="text-sm text-sub">まだ話していません</p>
            <button className="chip mt-4" disabled={talk.status !== "idle"} onClick={talk.askOpening}>
              向こうから話しかけてもらう
            </button>
          </div>
        )}
        {talk.lines.map((l, i) => (
          <div key={i} className={`flex ${l.who === "user" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-[15px] leading-7 ${l.who === "user" ? "bg-ink text-paper" : "bg-white text-ink ring-1 ring-line"}`}>
              {l.text}
              {l.metrics && (
                <p className="mt-1 font-mont text-[10px] text-note">
                  最初の文 {Math.round(Number(l.metrics.firstSentenceMs))}ms
                  {l.metrics.ttsFirstAudioMs !== undefined && `・最初の音 ${Math.round(Number(l.metrics.ttsFirstAudioMs))}ms`}
                  {l.metrics.sttMs !== undefined && `・聞き取り確定 ${Math.round(Number(l.metrics.sttMs))}ms`}
                </p>
              )}
            </div>
          </div>
        ))}
        {talk.partial && (
          <div className="flex justify-end">
            <div className="max-w-[80%] rounded-2xl bg-ink/60 px-4 py-2.5 text-[15px] text-paper">{talk.partial}</div>
          </div>
        )}
        <div ref={bottom} />
      </div>

      <div className="sticky bottom-0 border-t border-line bg-paper px-5 pb-4 pt-3">
        <p className="mb-2 text-center text-xs text-sub">{talk.error || statusLabel[talk.status]}</p>
        <div className="flex justify-center">
          <button
            aria-label="押して話す"
            className={`h-20 w-20 rounded-full transition-all ${talk.status === "listening" ? "scale-110 bg-accent" : "bg-ink"} disabled:opacity-30`}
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
            <span className="font-mont text-xs font-bold tracking-widest text-paper">{talk.status === "listening" ? "…" : "TALK"}</span>
          </button>
        </div>
        <form
          className="mt-3 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            talk.sendText(text);
            setText("");
          }}
        >
          <input className="field !py-2 text-sm" placeholder="文字で話しかける" value={text} onChange={(e) => setText(e.target.value)} />
          <button className="chip shrink-0" disabled={!text.trim() || talk.status === "thinking"}>送る</button>
        </form>
        <p className="mt-2 text-center text-[10px] text-note">
          聞き取り：{talk.caps.stt ? "Soniox" : "ブラウザ"}／声：{talk.caps.tts ? "Azure" : "ブラウザ"}
        </p>
      </div>
    </div>
  );
}

function DiaryTab({ characterId }: { characterId: string }) {
  const [diary, setDiary] = useState<Mem[]>();
  useEffect(() => {
    api<{ diary: Mem[] }>(`/api/memories?characterId=${characterId}`).then((r) => setDiary(r.diary));
  }, [characterId]);
  return (
    <div className="space-y-4 px-5 py-5">
      <p className="label">DIARY</p>
      <p className="text-sm text-sub">話した日の終わりに、この子が自分の言葉で書く日記です。</p>
      {diary?.length === 0 && <p className="py-8 text-center text-sm text-note">まだ日記はありません。2回以上やりとりすると書かれます。</p>}
      {diary?.map((d) => (
        <div key={d.id} className="card">
          <p className="mb-2 font-mont text-xs text-accent">{new Date(d.created_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}</p>
          <p className="text-[15px] leading-7 text-ink">{d.text}</p>
        </div>
      ))}
    </div>
  );
}

function MemoryTab({ characterId }: { characterId: string }) {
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
    <div className="space-y-6 px-5 py-5">
      <div>
        <p className="label">MEMORY</p>
        <p className="mt-1 text-sm text-sub">この子が覚えているあなたのこと。いつでも消せます。</p>
      </div>
      <div className="space-y-2">
        {mem?.facts.length === 0 && <p className="py-4 text-center text-sm text-note">まだ何も覚えていません</p>}
        {mem?.facts.map((f) => (
          <div key={f.id} className="card flex items-start gap-3 !py-3">
            <p className="flex-1 text-sm leading-6 text-ink">{f.text}</p>
            <button className="text-xs text-note underline" onClick={() => del(f.id)}>消す</button>
          </div>
        ))}
      </div>
      <div>
        <p className="mb-2 text-sm font-bold text-ink">これまでの会話のあらすじ</p>
        <div className="space-y-2">
          {mem?.summaries.map((s) => (
            <div key={s.id} className="flex items-start gap-3 border-b border-line py-2">
              <p className="flex-1 text-sm leading-6">{s.text}</p>
              <button className="text-xs text-note underline" onClick={() => del(s.id)}>消す</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SettingsTab({ state, onChange }: { state: AppState; onChange: () => void }) {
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
        <Toggle label="向こうから話しかける" hint="コアにつないだとき、前回の続きから話しかけてくる" on={state.settings.openingFromMemory} onChange={(v) => setS({ openingFromMemory: v })} />
        <Toggle label="セーフティーモード" hint="子どもが使うとき用。話さない話題を決め、引き止めない" on={state.settings.safetyMode} onChange={(v) => setS({ safetyMode: v })} />
      </section>

      <section className="space-y-3">
        <p className="label">DEVICES</p>
        {state.devices.filter((d) => d.activated_at).length === 0 && (
          <Link href="/activate" className="card block text-sm text-ink">コアをつなぐ →</Link>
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
        <Link href="/activate" className="text-xs text-sub underline">別のコアを追加する</Link>
      </section>
    </div>
  );
}

function Row(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-bold text-ink">{props.label}</p>
        {props.hint && <p className="text-xs text-note">{props.hint}</p>}
      </div>
      {props.children}
    </div>
  );
}

function Toggle(props: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row label={props.label} hint={props.hint}>
      <button className={`relative h-7 w-12 shrink-0 rounded-full transition ${props.on ? "bg-ink" : "bg-line"}`} onClick={() => props.onChange(!props.on)}>
        <span className={`absolute top-1 h-5 w-5 rounded-full bg-white transition-all ${props.on ? "left-6" : "left-1"}`} />
      </button>
    </Row>
  );
}

type LogTurn = { id: number; role: string; text: string; metrics: Record<string, number | string> | null; created_at: string; source: string };

function LogsTab() {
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
      <p className="mt-1 font-mont text-xl font-black text-ink">{value}</p>
    </div>
  );
}

type ThreadMsg = { id: number; session_id: number; role: string; text: string; created_at: string; source: string };
type LifeEv = { id: number; world_time: string; kind: string; text: string };
type NoteRow = { id: number; kind: string; title: string; body: string; updated_at: string };
type InnerV = {
  body: { energy: number; curiosity: number; social: number };
  mind: { valence: number; arousal: number; label: string; why: string };
  relation: { trust: number; closeness: number; comfort: number };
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

function LifeTab({ characterId, onAfter }: { characterId: string; onAfter: () => void }) {
  const [view, setView] = useState<LifeView>();
  const [busy, setBusy] = useState<string>();
  const [showSoul, setShowSoul] = useState(false);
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
  return (
    <div className="space-y-5 px-5 py-5">
      <div>
        <p className="label">LIFE</p>
        <p className="mt-1 text-sm text-sub">話していない間も、30分ごとに目を覚まして、自分で過ごし方を決めています。</p>
      </div>
      <div className="card space-y-2">
        <div className="flex items-baseline justify-between">
          <p className="text-base font-bold text-ink">{w.location}</p>
          <p className="font-mont text-xs text-accent">{w.nowLabel}</p>
        </div>
        <p className="text-sm text-sub">{w.season}・{w.weather}</p>
        {view.state.doing && <p className="text-[15px] leading-7 text-ink">いま：{view.state.doing.what}</p>}
        {view.state.mood && (
          <p className="text-sm text-ink">
            気分：{view.state.mood.label}<span className="text-sub">（{view.state.mood.why}）</span>
          </p>
        )}
        <p className="text-xs text-note">最後に起きた：{view.state.heartbeatAt ? new Date(view.state.heartbeatAt).toLocaleString("ja-JP") : "まだ"}</p>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button className="chip" disabled={!!busy} onClick={wake}>{busy === "wake" ? "起きて過ごしています…（1分ほど）" : "いま起こす"}</button>
          <button className="text-xs text-sub underline" onClick={() => setShowSoul(!showSoul)}>{showSoul ? "魂を閉じる" : "この子の魂（欲求と規範）を見る"}</button>
        </div>
        {showSoul && view.soul && (
          <div className="space-y-2 border-t border-line pt-2 text-xs leading-5 text-sub">
            <p>{view.soul.being}</p>
            <p className="font-bold text-ink">欲求と関心</p>
            {view.soul.drives.map((d) => <p key={d}>・{d}</p>)}
            <p className="font-bold text-ink">時間の使い方のきまり</p>
            {view.soul.norms.map((n) => <p key={n}>・{n}</p>)}
          </div>
        )}
      </div>

      {view.state.inner && <InnerPanel inner={view.state.inner} history={view.history} />}

      <div>
        <p className="mb-2 text-sm font-bold text-ink">頼まれていること</p>
        {!view.requests?.length && <p className="text-xs text-note">いまはありません</p>}
        {view.requests?.map((r) => (
          <p key={r.id} className="border-b border-line py-1.5 text-sm text-ink">
            ・{r.what}
            <span className="ml-2 text-xs text-note">{r.kind === "remind" ? `${r.dueLabel} に知らせる` : "調べている"}</span>
          </p>
        ))}
      </div>

      <div>
        <p className="mb-2 text-sm font-bold text-ink">話したいことリスト</p>
        {tell.length === 0 && <p className="text-xs text-note">いまはありません</p>}
        {tell.map((n) => <p key={n.id} className="border-b border-line py-1.5 text-sm text-ink">・{n.title}</p>)}
      </div>

      <div>
        <p className="mb-2 text-sm font-bold text-ink">ノート</p>
        {notes.length === 0 && <p className="text-xs text-note">まだありません</p>}
        <div className="space-y-2">
          {notes.map((n) => (
            <button key={n.id} className="card block w-full !py-3 text-left" onClick={() => setOpenNote(openNote === n.id ? undefined : n.id)}>
              <p className="text-sm text-ink"><span className="mr-2 text-[10px] text-accent">{NOTE_KIND[n.kind] ?? n.kind}</span>{n.title}</p>
              {openNote === n.id && <p className="mt-2 whitespace-pre-wrap text-xs leading-6 text-sub">{n.body}</p>}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="mb-2 text-sm font-bold text-ink">記録</p>
        {view.events.length === 0 && <p className="py-4 text-center text-sm text-note">まだ記録がありません。「いま起こす」で始まります。</p>}
        {[...days.entries()].map(([d, evs]) => (
          <div key={d} className="mb-3">
            <p className="mb-2 font-mont text-xs text-accent">{Number(d.slice(5, 7))}/{Number(d.slice(8))}</p>
            <div className="space-y-2">
              {evs.map((e) => (
                <div key={e.id} className={`flex gap-3 border-b border-line pb-2 ${e.kind === "talk" ? "rounded-lg bg-white px-2 pt-2 ring-1 ring-line" : ""}`}>
                  <span className="w-11 shrink-0 font-mont text-xs text-note">{jstParts(e.world_time).hm}</span>
                  <div className="flex-1">
                    <span className="mr-2 text-[10px] text-sub">{KIND[e.kind] ?? e.kind}</span>
                    <span className="text-sm leading-6 text-ink">{e.text}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <button
        className="text-xs text-sub underline"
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
  );
}

function Bar({ label, value, min = 0, max = 100, hint }: { label: string; value: number; min?: number; max?: number; hint?: string }) {
  const pct = ((value - min) / (max - min)) * 100;
  const zero = min < 0 ? ((0 - min) / (max - min)) * 100 : 0;
  return (
    <div className="flex items-center gap-3 text-xs">
      <span className="w-20 shrink-0 text-sub">{label}</span>
      <div className="relative h-2 flex-1 rounded-full bg-line">
        {min < 0 && <span className="absolute top-[-2px] h-3 w-px bg-note" style={{ left: `${zero}%` }} />}
        <span className="absolute top-0 h-2 rounded-full bg-ink" style={{ left: `${Math.min(zero, pct)}%`, width: `${Math.abs(pct - zero)}%` }} />
      </div>
      <span className="w-8 shrink-0 text-right font-mont text-note">{value}</span>
      {hint && <span className="sr-only">{hint}</span>}
    </div>
  );
}

function InnerPanel({ inner, history }: { inner: InnerV; history: Array<{ at: string; cause: string; inner: InnerV }> }) {
  const [open, setOpen] = useState(false);
  const d = (a: number, b: number) => (a === b ? "" : `${b > a ? "+" : ""}${b - a}`);
  return (
    <div className="card space-y-3">
      <div>
        <p className="text-sm font-bold text-ink">内側の状態</p>
        <p className="text-xs text-note">本人は書き換えられない。体は時間と行動で、心と関係は出来事の受け止めで動く</p>
      </div>
      <p className="text-[11px] font-bold text-sub">体に近い層</p>
      <Bar label="元気" value={inner.body.energy} />
      <Bar label="知りたい気持ち" value={inner.body.curiosity} />
      <Bar label="人恋しさ" value={inner.body.social} />
      <p className="text-[11px] font-bold text-sub">心に近い層</p>
      <Bar label="気分のよさ" value={inner.mind.valence} min={-100} max={100} />
      <Bar label="高ぶり" value={inner.mind.arousal} />
      <p className="text-xs text-ink">「{inner.mind.label}」<span className="text-sub">{inner.mind.why}</span></p>
      <p className="text-[11px] font-bold text-sub">あなたとの関係</p>
      <Bar label="信頼" value={inner.relation.trust} />
      <Bar label="親しみ" value={inner.relation.closeness} />
      <Bar label="安心" value={inner.relation.comfort} />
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
                    {(prev.relation.trust !== h.inner.relation.trust || prev.relation.closeness !== h.inner.relation.closeness) &&
                      ` 信頼${d(prev.relation.trust, h.inner.relation.trust) || "±0"} 親しみ${d(prev.relation.closeness, h.inner.relation.closeness) || "±0"}`}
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
