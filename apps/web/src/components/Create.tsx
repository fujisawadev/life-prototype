"use client";

import Link from "next/link";
import { useState } from "react";
import { CharacterStep, STEP_META, type EditorStep } from "@/components/CharacterEditor";
import { api, previewVoice, type AppState, type Profile } from "@/lib/client";

const STEPS: EditorStep[] = ["identity", "personality", "relationship", "speech", "voice"];
const IDEAS = ["料理好きで、関西弁の幼なじみ", "落ち着いた年上のお姉さん。聞き上手", "ちょっと生意気な弟分", "あの作品のあの子っぽく（自分用）"];

type Mode = "choose" | "describe" | "preview" | EditorStep | "saving";

/** キャラの作り方3通り：言葉で伝える／テンプレートから／ゼロから細かく */
export function Create(props: { state: AppState; onDone: (id: string) => void; initial?: "describe" | "scratch"; onBack?: () => void }) {
  const [mode, setMode] = useState<Mode>(props.initial === "describe" ? "describe" : props.initial === "scratch" ? "identity" : "choose");
  const blank = (): Profile => ({
    ...structuredClone(props.state.presets[0].profile),
    identity: { name: "", age: "", kind: "", background: "" },
    speech: { ...props.state.presets[0].profile.speech, samples: [] },
  });
  const [profile, setProfile] = useState<Profile>(props.initial === "scratch" ? blank() : blank());
  const [desc, setDesc] = useState("");
  const [gen, setGen] = useState<{ summary: string; inspiredBy: string }>();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const generate = async () => {
    setBusy(true);
    setErr("");
    try {
      const r = await api<{ profile: Profile; summary: string; inspiredBy: string }>("/api/characters/generate", { method: "POST", json: { description: desc } });
      setProfile(r.profile);
      setGen({ summary: r.summary, inspiredBy: r.inspiredBy });
      setMode("preview");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "うまくいきませんでした");
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    setMode("saving");
    const r = await api<{ id: string }>("/api/characters", { method: "POST", json: { preset: gen ? "described" : "custom", profile } });
    props.onDone(r.id);
  };

  if (mode === "choose")
    return (
      <section className="flex flex-1 flex-col">
        <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">どうやって迎える？</h1>
        <p className="mt-2 text-sm text-sub">どの方法でも、あとから自由に変えられます。</p>
        <div className="mt-6 space-y-3">
          <button className="block w-full overflow-hidden rounded-[22px] bg-ink p-5 text-left text-white" onClick={() => setMode("describe")}>
            <p className="text-xs font-bold opacity-70">いちばんかんたん</p>
            <p className="mt-1 text-lg font-bold">言葉で伝える</p>
            <p className="mt-1 text-xs leading-5 opacity-75">「料理好きで関西弁の幼なじみ」のように書くだけ。性格・話し方・声をまとめて決めます。</p>
          </button>
          <Link href="/explore" className="block rounded-[22px] bg-paper2 p-5">
            <p className="text-lg font-bold text-ink">テンプレートから選ぶ</p>
            <p className="mt-1 text-xs leading-5 text-sub">Sotto やクリエイターが作った子、公式コラボの子から選びます。</p>
          </Link>
          <button className="block w-full rounded-[22px] bg-paper2 p-5 text-left" onClick={() => { setProfile(blank()); setMode("identity"); }}>
            <p className="text-lg font-bold text-ink">ゼロから細かく</p>
            <p className="mt-1 text-xs leading-5 text-sub">名前、性格、関係、話し方、声を、ひとつずつ決めます。</p>
          </button>
        </div>
        {props.onBack && <button className="btn btn-ghost mt-auto" onClick={props.onBack}>もどる</button>}
      </section>
    );

  if (mode === "describe")
    return (
      <section className="flex flex-1 flex-col">
        <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">どんな子と話したい？</h1>
        <p className="mt-2 text-sm text-sub">性格、話し方、関係、好きなこと。思いつくまま書いてください。</p>
        <textarea className="field mt-6 min-h-36 text-[15px] leading-7" autoFocus placeholder="例：料理好きで、関西弁の幼なじみ。口は悪いけど、落ち込んでいるとやさしい" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <div className="mt-3 flex flex-wrap gap-2">
          {IDEAS.map((i) => (
            <button key={i} className="chip !py-1.5 text-xs" onClick={() => setDesc(i)}>{i}</button>
          ))}
        </div>
        {err && <p className="mt-3 text-xs text-[#FF3B30]">{err}</p>}
        <div className="mt-auto flex gap-3 pt-10">
          <button className="btn btn-ghost" onClick={() => setMode("choose")}>もどる</button>
          <button className="btn flex-1" disabled={!desc.trim() || busy} onClick={generate}>{busy ? "その子を考えています…" : "この子をつくる"}</button>
        </div>
      </section>
    );

  if (mode === "preview")
    return (
      <section className="flex flex-1 flex-col">
        <p className="text-[13px] font-medium text-sub">こんな子になりました</p>
        <input className="mt-2 w-full bg-transparent text-[32px] font-bold tracking-[-0.02em] text-ink outline-none" value={profile.identity.name} onChange={(e) => setProfile({ ...profile, identity: { ...profile.identity, name: e.target.value } })} />
        <p className="text-xs text-note">名前はタップして変えられます</p>
        <p className="mt-4 text-[15px] leading-7 text-body">{gen?.summary}</p>
        <div className="mt-6 space-y-2">
          {profile.speech.samples.map((s) => (
            <button key={s} className="flex w-full items-start gap-3 rounded-[20px] bg-paper2 px-4 py-3 text-left" onClick={() => void previewVoice(profile.voice, s)}>
              <span className="text-xs text-accent">▶</span>
              <span className="flex-1 text-sm text-ink">「{s}」</span>
            </button>
          ))}
        </div>
        {gen?.inspiredBy && (
          <p className="mt-4 rounded-2xl bg-paper2 p-4 text-xs leading-5 text-sub">
            「{gen.inspiredBy}」の雰囲気を参考にした、あなただけのオリジナルの子です。名前や作品の設定はそのまま使っていません。参考にした子は自分用で、テンプレートとして公開はできません。
          </p>
        )}
        <div className="mt-auto space-y-3 pt-8">
          <button className="btn w-full" disabled={!profile.identity.name} onClick={save}>{profile.identity.name || "この子"}を迎える</button>
          <div className="flex gap-3">
            <button className="btn btn-ghost flex-1" onClick={() => setMode("describe")}>言い直す</button>
            <button className="btn btn-ghost flex-1" onClick={() => setMode("identity")}>細かく直す</button>
          </div>
        </div>
      </section>
    );

  if (mode === "saving") return <p className="text-sm text-sub">迎えています…</p>;

  const i = STEPS.indexOf(mode);
  return (
    <section className="flex flex-1 flex-col">
      <div className="mb-4 flex gap-1">
        {STEPS.map((s, k) => <span key={s} className={`h-1 flex-1 rounded-full ${k <= i ? "bg-ink" : "bg-paper2"}`} />)}
      </div>
      <p className="text-[13px] font-medium text-sub">{STEP_META[mode].label}</p>
      <h1 className="mt-1 text-[28px] font-bold leading-tight tracking-[-0.02em] text-ink">{STEP_META[mode].title}</h1>
      <p className="mb-6 mt-2 text-sm text-sub">{STEP_META[mode].lead}</p>
      <CharacterStep step={mode} profile={profile} voices={props.state.voices} onChange={setProfile} />
      <div className="mt-auto flex gap-3 pt-10">
        <button className="btn btn-ghost" onClick={() => setMode(i === 0 ? (gen ? "preview" : "choose") : STEPS[i - 1])}>もどる</button>
        {i < STEPS.length - 1 ? (
          <button className="btn flex-1" disabled={mode === "identity" && !profile.identity.name} onClick={() => setMode(STEPS[i + 1])}>つぎへ</button>
        ) : (
          <button className="btn flex-1" onClick={save}>{profile.identity.name}を迎える</button>
        )}
      </div>
    </section>
  );
}
