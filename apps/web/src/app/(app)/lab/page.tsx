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
const ACCENTS: Array<[string, string]> = [
  ["", "ふつう"],
  ["katakoto", "カタコト"],
  ["Kansai", "関西ふう"],
  ["French", "フランスなまり"],
  ["Chinese", "中国なまり"],
  ["American", "アメリカなまり"],
  ["Russian", "ロシアなまり"],
];
const strip = (s: string) => s.replace(/[\[［][a-zA-Z ,\-]{1,30}[\]］]\s*/g, "").trim();

async function play(voice: Profile["voice"], text: string): Promise<void> {
  const res = await fetch("/api/voice-preview", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voice, text }) });
  if (res.status !== 200) throw new Error(res.status === 204 ? "声のキーがありません" : (await res.text()).slice(0, 200));
  const audio = new Audio(URL.createObjectURL(await res.blob()));
  await audio.play();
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
  const [desc, setDesc] = useState("");
  const [remix, setRemix] = useState(false);
  const [previews, setPreviews] = useState<Preview[]>([]);
  const [newName, setNewName] = useState("");
  const [chat, setChat] = useState<Msg[]>([]);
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
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setNote("");
    try {
      await fn();
    } catch (e) {
      setNote(e instanceof Error ? e.message : String(e));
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
        {active.name}の声・声の出方・話し方を変えて、その場で聴き比べます。「この子に反映」を押すまで、保存されません。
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
          <p className="text-[13px] leading-[1.6] text-sub">1〜2分の、雑音の少ない録音（mp3・m4a・wav）。ひとりで話している声が向いています。</p>
          <input ref={fileRef} type="file" accept="audio/*" className="hidden" onChange={(e) => e.target.files?.[0] && void clone(e.target.files[0])} />
          <button type="button" className="btn btn-ghost w-full" disabled={!!busy} onClick={() => fileRef.current?.click()}>
            {busy === "clone" ? "声を作っています…" : "録音を選ぶ"}
          </button>
        </div>
      </Section>

      <Section title="2. 声の出方" sub={isEleven ? "なまりと安定度は、ElevenLabs の声で使えます。" : "なまりと安定度は、ElevenLabs の声（自分で作った声など）を選ぶと使えます。"}>
        <div className="flex flex-wrap gap-2">
          {ACCENTS.map(([v, label]) => (
            <button key={v} type="button" className="chip" disabled={!isEleven} data-on={(p.voice.accent ?? "") === v} onClick={() => setVoice({ accent: v })}>
              {label}
            </button>
          ))}
        </div>
        <input className="field" disabled={!isEleven} placeholder="ほかのなまり（英語で。例：Okinawan、Italian、robot-like）" value={ACCENTS.some(([v]) => v === (p.voice.accent ?? "")) ? "" : (p.voice.accent ?? "")} onChange={(e) => setVoice({ accent: e.target.value })} />
        <label className="block text-[13px] text-sub">
          安定度 {(p.voice.stability ?? 0.5).toFixed(2)}（低いほど感情の幅が大きく、ぶれも大きい）
          <input type="range" min={0} max={1} step={0.05} disabled={!isEleven} value={p.voice.stability ?? 0.5} onChange={(e) => setVoice({ stability: Number(e.target.value) })} className="mt-1 w-full" />
        </label>
        <label className="block text-[13px] text-sub">
          速さ {p.voice.rate > 0 ? "+" : ""}{p.voice.rate}%{isEleven ? "（ElevenLabs の今のモデルでは効きません）" : ""}
          <input type="range" min={-30} max={30} step={2} value={p.voice.rate} onChange={(e) => setVoice({ rate: Number(e.target.value) })} className="mt-1 w-full" />
        </label>
        <div className="grid gap-2">
          {SAMPLES.map((s) => (
            <button key={s} type="button" className="chip !rounded-xl !py-2.5 text-left" disabled={!!busy} onClick={() => void run("p", () => play(p.voice, s))}>
              ▶ {s}
            </button>
          ))}
        </div>
      </Section>

      <Section title="3. 話し方" sub="何を、どんな言葉で言うか。">
        <div className="grid grid-cols-2 gap-2">
          <input className="field" placeholder="一人称" value={p.speech.firstPerson} onChange={(e) => setSpeech({ firstPerson: e.target.value })} />
          <input className="field" placeholder="語尾（例：〜だよ、〜じゃん）" value={p.speech.endings} onChange={(e) => setSpeech({ endings: e.target.value })} />
        </div>
        <input className="field" placeholder="方言（例：関西弁、博多弁）" value={p.speech.dialect} onChange={(e) => setSpeech({ dialect: e.target.value })} />
        <textarea
          className="field min-h-40"
          placeholder="この子らしさ：口ぐせ、好き嫌い、癖、テンションの差、やらないこと"
          value={p.identity.signature ?? ""}
          onChange={(e) => setIdentity({ signature: e.target.value })}
        />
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

      <Section title="4. 話してみる" sub="いまの設定（保存前）で、返事を書かせて、声で聴きます。記憶や暮らしは使いません。">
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
