"use client";

import { useEffect, useRef, useState } from "react";
import { TopBar, useAppState } from "@/components/ui";
import { api, type Profile } from "@/lib/client";

/**
 * キャラの実験台：声・声の出方・話し方を変えて、その場で聴き比べる。
 * 何がキャラの伝わり方に効くかを確かめるための、試作用の画面。
 * 変えたものは「この子に反映」を押すまで保存されない。
 */
type VoiceItem = { name: string; label: string; note?: string; mine?: boolean };
type Preview = { id: string; audio: string };
type Msg = { role: "user" | "assistant"; text: string };

const SAMPLES = ["おかえり。今日はどうだった？", "え、ほんとに？ それ、すごいじゃん！", "んー、どうだろ。わたしはあんまり好きじゃないかも。", "ねえねえ、今夜ね、満月なんだって。"];
type Core = NonNullable<Profile["core"]>;
const EMPTY: Core = { axes: { bright: 0, warm: 0, lead: 0, steady: 0 }, type: "", want: "", flaw: "", gap: "", lines: [], voiceDesc: "", voicePrompt: "" };
/** 性格の軸。左に振ると反対側、右に振ると表側。両端は「〜すぎる」 */
const AXES: Array<[keyof Core["axes"], string, string]> = [
  ["bright", "暗い", "明るい"],
  ["warm", "マイペース", "相手思い"],
  ["lead", "合わせる", "引っぱる"],
  ["steady", "揺れやすい", "落ち着いている"],
];
const LEVELS = ["ふつう", "少し", "はっきり", "すぎる"];
const TYPES = ["", "カタコトの外国人", "お嬢さま", "武士", "関西のおばちゃん", "ぶっきらぼうな職人", "5歳の子ども", "執事", "ギャル", "博士"];
/** 芯の強さを変えた写し（聴き比べ用）。振ってある軸だけ、向きはそのままで強さを level にする */
const withStrength = (p: Profile, level: number): Profile => {
  const core = p.core ?? EMPTY;
  const axes = Object.fromEntries(Object.entries(core.axes).map(([k, v]) => [k, v === 0 ? 0 : Math.sign(v) * level])) as Core["axes"];
  return { ...p, core: { ...core, axes, lines: [] } };
};
const strip = (s: string) => s.replace(/[\[［][a-zA-Z ,\-]{1,30}[\]］]\s*/g, "").trim();

async function play(voice: Profile["voice"], text: string): Promise<void> {
  const res = await fetch("/api/voice-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voice, text }) });
  if (res.status !== 200) throw new Error(res.status === 204 ? "声のキーがありません" : (await res.text()).slice(0, 200));
  const audio = new Audio(URL.createObjectURL(await res.blob()));
  await audio.play();
}

/** 操作の結果（エラーなど）を、その場所のすぐ下に出す */
function Note({ show, text }: { show: boolean; text: string }) {
  return show && text ? <p className="rounded-xl bg-[#FFF3CD] px-3 py-2 text-[13px] leading-[1.6] text-ink">{text}</p> : null;
}

function Section(props: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <section className="mx-4 mt-8">
      <h2 className="text-[20px] font-bold tracking-[-0.01em] text-ink">{props.title}</h2>
      {props.sub && <p className="mt-1 text-[13px] leading-[1.6] text-sub">{props.sub}</p>}
      <div className="mt-3 space-y-3">{props.children}</div>
    </section>
  );
}

export default function Lab() {
  const { state, active, reload } = useAppState();
  const [p, setP] = useState<Profile>();
  const [mine, setMine] = useState<VoiceItem[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  /** 直前に押した操作（エラーを、その場所のすぐ下に出すため） */
  const [at, setAt] = useState("");
  const [desc, setDesc] = useState("");
  const [remix, setRemix] = useState(false);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [newName, setNewName] = useState("");
  const [chat, setChat] = useState<Msg[]>([]);
  const [blind, setBlind] = useState<Array<{ level: number; speech: string }>>([]);
  const [reveal, setReveal] = useState(false);
  const [line, setLine] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (active && !p) setP(structuredClone(active.profile));
  }, [active, p]);
  const loadMine = () =>
    api<{ voices: Array<{ name: string; label: string; category: string; description: string }> }>("/api/lab/voices")
      .then((r) => setMine(r.voices.map((v) => ({ name: v.name, label: v.label, note: v.category === "cloned" ? "録音から" : "言葉から", mine: true }))))
      .catch((e) => setNote(String(e.message ?? e)));
  useEffect(() => {
    void loadMine();
  }, []);

  if (!state || !active || !p) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  const voices: VoiceItem[] = [...mine, ...state.voices.filter((v) => v.available).map((v) => ({ name: v.name, label: v.label }))];
  const isEleven = p.voice.name.startsWith("el:");
  const setVoice = (v: Partial<Profile["voice"]>) => setP({ ...p, voice: { ...p.voice, ...v } });
  const setIdentity = (v: Partial<Profile["identity"]>) => setP({ ...p, identity: { ...p.identity, ...v } });
  const setSpeech = (v: Partial<Profile["speech"]>) => setP({ ...p, speech: { ...p.speech, ...v } });
  const core: Core = p.core ?? EMPTY;
  const setCore = (v: Partial<Core>) => setP({ ...p, core: { ...core, ...v } });
  const strongCount = Object.values(core.axes).filter((v) => Math.abs(v) === 3).length;
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setAt(label);
    setNote("");
    try {
      await fn();
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      // ElevenLabs の言い分を、わかる言葉にする
      setNote(
        /does not include instant voice cloning|paid_plan_required/i.test(m)
          ? "ElevenLabs のいまのプランでは、録音から声を作れません。ElevenLabs のプランを、Instant Voice Cloning が入っているものに上げてください。"
          : /missing the permission voice_generation/i.test(m)
            ? "ElevenLabs の API キーに「ボイス生成」の権限がありません。キーの編集画面で足してください。"
            : `うまくいきませんでした：${m}`,
      );
    } finally {
      setBusy("");
    }
  };

  const design = () =>
    run("design", async () => {
      const r = await api<{ previews: Preview[] }>("/api/lab/design", { method: "POST", json: { description: desc, from: remix && isEleven ? p.voice.name : undefined } });
      setPreviews(r.previews);
    });
  const savePreview = (id: string) =>
    run("save", async () => {
      const r = await api<{ name: string }>("/api/lab/save", { method: "POST", json: { name: newName || `${p.identity.name}の声`, description: desc, id } });
      setVoice({ name: r.name });
      setPreviews([]);
      await loadMine();
    });
  const clone = (file: File) =>
    run("clone", async () => {
      const form = new FormData();
      form.set("file", file);
      form.set("name", newName || file.name.replace(/\.[^.]+$/, ""));
      const res = await fetch("/api/lab/clone", { method: "POST", body: form });
      const j = (await res.json()) as { name?: string; message?: string };
      if (!res.ok || !j.name) throw new Error(j.message ?? `${res.status}`);
      setVoice({ name: j.name });
      await loadMine();
    });
  const talk = () =>
    run("talk", async () => {
      const text = line.trim();
      if (!text) return;
      const next: Msg[] = [...chat, { role: "user", text }];
      setChat(next);
      setLine("");
      const r = await api<{ speech: string }>("/api/lab/reply", { method: "POST", json: { profile: p, messages: next } });
      setChat([...next, { role: "assistant", text: strip(r.speech) }]);
      await play(p.voice, r.speech);
    });
  const extras = () =>
    run("extras", async () => {
      const r = await api<{ lines: string[]; voiceDesc: string; voicePrompt: string }>("/api/lab/lines", { method: "POST", json: { profile: { ...p, core } } });
      // 落ち着きの軸を、声の安定度にも反映する（揺れやすい子ほど、声の感情の幅を大きく）
      const stability = Math.min(0.9, Math.max(0.15, 0.5 + core.axes.steady * 0.12));
      setP({ ...p, core: { ...core, ...r }, voice: { ...p.voice, stability } });
      setDesc(r.voicePrompt);
    });
  const compare = () =>
    run("compare", async () => {
      const text = line.trim() || "ただいま。今日めっちゃ疲れた";
      const out = await Promise.all(
        [1, 2, 3].map(async (level) => ({
          level,
          speech: (await api<{ speech: string }>("/api/lab/reply", { method: "POST", json: { profile: withStrength(p, level), messages: [{ role: "user", text }] } })).speech,
        })),
      );
      setReveal(false);
      setBlind(out.sort(() => Math.random() - 0.5));
    });
  const apply = () =>
    run("apply", async () => {
      await api("/api/characters", { method: "POST", json: { id: active.id, profile: p, activate: false } });
      await reload();
      setNote(`${p.identity.name}に反映しました。本体は、次の会話（5分あけるか、電源の入れ直し）から変わります。`);
    });

  return (
    <div className="pb-28">
      <TopBar title="キャラの実験台" back="/me" />
      <p className="mx-4 text-[13px] leading-[1.6] text-sub">
        {active.name}の声・声の出方・話し方を変えて、その場で聴き比べます。「この子に反映」を押すまで、保存されません。性格の芯（軸・型・こだわり）は、キャラの設定の「性格」と同じもので、どちらで変えても同じです。
      </p>

      <Section title="1. 声" sub="だれの声か。一覧から選ぶか、下で作ります。">
        <div className="grid gap-2">
          {voices.map((v) => (
            <div key={v.name} className="chip flex items-center justify-between !rounded-xl !py-2.5 text-left" data-on={p.voice.name === v.name}>
              <button type="button" className="flex-1 text-left" onClick={() => setVoice({ name: v.name })}>
                {v.label}
                {v.note && <span className="ml-2 text-[10px] opacity-60">{v.note}</span>}
              </button>
              <button type="button" className="px-2 text-xs opacity-70" onClick={() => void run("p", () => play({ ...p.voice, name: v.name }, SAMPLES[0]))}>
                ▶ 試聴
              </button>
              {v.mine && (
                <button
                  type="button"
                  className="pl-1 text-xs opacity-50"
                  onClick={() => void run("del", async () => { await fetch(`/api/lab/voices?name=${encodeURIComponent(v.name)}`, { method: "DELETE" }); await loadMine(); })}
                >
                  消す
                </button>
              )}
            </div>
          ))}
        </div>
      </Section>

      <Section title="声を作る" sub="作った声は ElevenLabs に保存されます。録音は、自分の声か、本人の同意がある声だけを使ってください。">
        <input className="field" placeholder="声の名前（例：ハルの声 その2）" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <div className="card space-y-3">
          <p className="text-[15px] font-semibold text-ink">言葉で作る</p>
          <textarea
            className="field min-h-24"
            placeholder="どんな声か（20文字以上）。例：20代前半の日本人女性。少し低めでハスキー。眠そうで気だるいが、笑うと明るい。早口ぎみ。"
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
          {isEleven && (
            <label className="flex items-center gap-2 text-[13px] text-sub">
              <input type="checkbox" checked={remix} onChange={(e) => setRemix(e.target.checked)} />
              いま選んでいる声を、この説明のとおりに作り変える（例：もっと幼く、関西なまりに）
            </label>
          )}
          <button type="button" className="btn w-full" disabled={!!busy || desc.trim().length < 20} onClick={() => void design()}>
            {busy === "design" ? "作っています…（20秒ほど）" : "候補を3つ作る"}
          </button>
          <Note show={at === "design" || at === "save"} text={note} />
          {previews.map((pv, i) => (
            <div key={pv.id} className="flex items-center gap-2">
              <span className="w-12 text-[13px] text-sub">候補{i + 1}</span>
              <audio controls src={pv.audio} className="h-9 flex-1" />
              <button type="button" className="btn btn-ghost !px-3 !py-2 text-xs" disabled={!!busy} onClick={() => void savePreview(pv.id)}>
                これにする
              </button>
            </div>
          ))}
        </div>
        <div className="card space-y-3">
          <p className="text-[15px] font-semibold text-ink">録音から作る</p>
          <p className="text-[13px] leading-[1.6] text-sub">1〜2分の、雑音の少ない録音（m4a・mp3・wav など。ボイスメモの録音もそのまま使えます）。ひとりで話している声が向いています。</p>
          <input ref={fileRef} type="file" accept="audio/*,video/mp4,.m4a,.mp3,.wav,.aac,.mp4,.mov,.ogg,.flac,.webm,.caf" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void clone(f); }} />
          <button type="button" className="btn btn-ghost w-full" disabled={!!busy} onClick={() => fileRef.current?.click()}>
            {busy === "clone" ? "録音を送って、声を作っています…（30秒ほど）" : "録音を選ぶ"}
          </button>
          <Note show={at === "clone"} text={note} />
        </div>
      </Section>

      <Section title="2. 性格の芯" sub="全部を強くするのではなく、核になる1〜2点だけを振り切ります。振り切る点が多いと、疲れるキャラになります。">
        {AXES.map(([key, left, right]) => {
          const v = core.axes[key];
          return (
            <label key={key} className="block">
              <span className="flex justify-between text-[13px] text-sub">
                <span className={v < 0 ? "font-semibold text-ink" : ""}>{left}{v === -3 ? "すぎる" : ""}</span>
                <span className="text-ink">{v === 0 ? "ふつう" : `${v < 0 ? left : right}・${LEVELS[Math.abs(v)]}`}</span>
                <span className={v > 0 ? "font-semibold text-ink" : ""}>{right}{v === 3 ? "すぎる" : ""}</span>
              </span>
              <input type="range" min={-3} max={3} step={1} value={v} onChange={(e) => setCore({ axes: { ...core.axes, [key]: Number(e.target.value) } })} className="mt-1 w-full" />
            </label>
          );
        })}
        {strongCount > 2 && <p className="text-[13px] text-sub">「すぎる」まで振った軸が{strongCount}つあります。核は1〜2点までがおすすめです。</p>}
      </Section>

      <Section title="3. 話し方の型" sub="型を替えると、聞いた瞬間に別の人物像になります。一覧にないものは、自由に書けます。">
        <div className="flex flex-wrap gap-2">
          {TYPES.map((t) => (
            <button key={t} type="button" className="chip" data-on={core.type === t} onClick={() => setCore({ type: t })}>
              {t || "型なし"}
            </button>
          ))}
        </div>
        <input className="field" placeholder="ほかの型（例：昭和の頑固おやじ、眠そうな猫、宇宙人）" value={TYPES.includes(core.type) ? "" : core.type} onChange={(e) => setCore({ type: e.target.value })} />
        <div className="grid grid-cols-2 gap-2">
          <input className="field" placeholder="一人称" value={p.speech.firstPerson} onChange={(e) => setSpeech({ firstPerson: e.target.value })} />
          <input className="field" placeholder="語尾（例：〜だよ、〜じゃん）" value={p.speech.endings} onChange={(e) => setSpeech({ endings: e.target.value })} />
        </div>
        {isEleven && (
          <label className="flex items-center gap-2 text-[13px] text-sub">
            <input type="checkbox" checked={p.voice.accent === "katakoto"} onChange={(e) => setVoice({ accent: e.target.checked ? "katakoto" : "" })} />
            声の読み方もカタコトにする（日本語として読ませない）
          </label>
        )}
      </Section>

      <Section title="4. こだわり・欠点・意外な一面" sub="それぞれ、ひと言で。空でもかまいません。">
        <input className="field" placeholder="こだわり（例：雲と豆知識に夢中。聞かれなくても話したい）" value={core.want} onChange={(e) => setCore({ want: e.target.value })} />
        <input className="field" placeholder="欠点・弱み（例：すぐ忘れる、朝に弱い、ほめられると照れて話をそらす）" value={core.flaw} onChange={(e) => setCore({ flaw: e.target.value })} />
        <input className="field" placeholder="意外な一面（例：ふだんは冷たいのに、相手が落ち込むと不器用に気づかう）" value={core.gap} onChange={(e) => setCore({ gap: e.target.value })} />
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["none", "作り話をしない"],
              ["world", "世間話まで"],
              ["self", "自分の体験も語る"],
            ] as const
          ).map(([v, label]) => (
            <button key={v} type="button" className="chip" data-on={(p.identity.fiction ?? "world") === v} onClick={() => setIdentity({ fiction: v })}>
              {label}
            </button>
          ))}
        </div>
      </Section>

      <Section title="5. 台詞の見本と、性格に合う声" sub="上の設定から、この子の台詞の見本と、性格に合う声の説明を作ります。見本があると、会話が進んでも無難な子に戻りにくくなります。">
        <button type="button" className="btn w-full" disabled={!!busy} onClick={() => void extras()}>
          {busy === "extras" ? "作っています…（10秒ほど）" : "見本と声の説明を作る"}
        </button>
        <Note show={at === "extras"} text={note} />
        {core.lines.length > 0 && (
          <div className="card space-y-1.5">
            {core.lines.map((l, i) => (
              <button key={i} type="button" className="block w-full text-left text-[15px] leading-[1.7] text-ink" onClick={() => void run("p", () => play(p.voice, l))}>
                ▶ {l}
              </button>
            ))}
          </div>
        )}
        {core.voiceDesc && (
          <div className="card space-y-2">
            <p className="text-[13px] font-semibold text-sub">この子に合う声</p>
            <p className="text-[15px] leading-[1.7] text-ink">{core.voiceDesc}</p>
            <p className="text-[13px] leading-[1.6] text-sub">上の「声を作る › 言葉で作る」の欄に、この説明（英語）を入れてあります。「候補を3つ作る」を押すと、この性格に合う声を作れます。</p>
          </div>
        )}
      </Section>

      <Section title="6. 話してみる" sub="いまの設定（保存前）で、返事を書かせて、声で聴きます。記憶や暮らしは使いません。">
        <div className="card space-y-2">
          {chat.length === 0 && <p className="text-[13px] text-sub">下に話しかける言葉を入れてください。</p>}
          {chat.map((m, i) => (
            <p key={i} className={`text-[15px] leading-[1.7] ${m.role === "user" ? "text-sub" : "text-ink"}`}>
              {m.role === "user" ? "あなた：" : `${p.identity.name}：`}
              {m.text}
              {m.role === "assistant" && (
                <button type="button" className="ml-2 text-xs opacity-60" onClick={() => void run("p", () => play(p.voice, m.text))}>
                  ▶
                </button>
              )}
            </p>
          ))}
          <div className="flex gap-2">
            <input className="field flex-1" placeholder="例：今日さ、電車で寝過ごしちゃって" value={line} onChange={(e) => setLine(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && void talk()} />
            <button type="button" className="btn !px-4" disabled={!!busy || !line.trim()} onClick={() => void talk()}>
              {busy === "talk" ? "…" : "送る"}
            </button>
          </div>
          {chat.length > 0 && (
            <button type="button" className="text-xs text-sub" onClick={() => setChat([])}>
              会話を消す
            </button>
          )}
        </div>
        <div className="card space-y-2">
          <p className="text-[15px] font-semibold text-ink">強さの聴き比べ（どれがどれかは伏せます）</p>
          <p className="text-[13px] leading-[1.6] text-sub">振ってある軸を、少し・はっきり・すぎる の3段階にして、同じ言葉（上の欄。空なら「ただいま。今日めっちゃ疲れた」）に返事をさせます。キャラが伝わるか、好きか、疲れるかを聴いてください。</p>
          <button type="button" className="btn btn-ghost w-full" disabled={!!busy} onClick={() => void compare()}>
            {busy === "compare" ? "作っています…" : "3段階を作る"}
          </button>
          <Note show={at === "compare" || at === "talk" || at === "p"} text={note} />
          {blind.map((b, i) => (
            <div key={i} className="flex items-start gap-2">
              <button type="button" className="chip shrink-0" onClick={() => void run("p", () => play(p.voice, b.speech))}>
                ▶ {"ABC"[i]}
              </button>
              <p className="flex-1 text-[14px] leading-[1.6] text-ink">
                {reveal && <span className="mr-1 rounded bg-paper2 px-1.5 py-0.5 text-[11px] text-sub">{LEVELS[b.level]}</span>}
                {strip(b.speech)}
              </p>
            </div>
          ))}
          {blind.length > 0 && !reveal && (
            <button type="button" className="text-xs text-sub" onClick={() => setReveal(true)}>
              答えを見る
            </button>
          )}
        </div>
      </Section>

      {note && <p className="mx-4 mt-4 rounded-xl bg-paper2 px-3 py-2 text-[13px] leading-[1.6] text-ink">{note}</p>}
      <div className="fixed inset-x-0 bottom-[72px] z-10 mx-auto flex max-w-[480px] gap-2 px-4">
        <button type="button" className="btn btn-ghost flex-1 bg-white" disabled={!!busy} onClick={() => setP(structuredClone(active.profile))}>
          元に戻す
        </button>
        <button type="button" className="btn flex-[2]" disabled={!!busy} onClick={() => void apply()}>
          {busy === "apply" ? "反映中…" : `${active.name}に反映`}
        </button>
      </div>
    </div>
  );
}
