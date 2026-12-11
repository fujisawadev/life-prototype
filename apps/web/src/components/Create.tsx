"use client";

import { useState } from "react";
import { CharacterStep, STEP_META, type EditorStep } from "@/components/CharacterEditor";
import { Sheet } from "@/components/ui";
import { TEMPLATES, type Template } from "@/lib/catalog";
import { api, previewVoice, type AppState, type Profile } from "@/lib/client";

const STEPS: EditorStep[] = ["identity", "personality", "relationship", "speech", "voice"];
const IDEAS = ["料理好きで、関西弁の幼なじみ", "落ち着いた年上のお姉さん。聞き上手", "ちょっと生意気な弟分", "あの作品のあの子っぽく（自分用）"];

type Mode = "choose" | "describe" | "preview" | "templates" | "template" | EditorStep | "saving";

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
  const [tpl, setTpl] = useState<Template>();
  const [mock, setMock] = useState<Template>();
  /** テンプレートの設定（迎えられないもの＝見本は undefined） */
  const tplProfile = (t: Template): Profile | undefined => {
    const p = t.profile ?? props.state.presets.find((x) => x.id === t.presetId)?.profile;
    return p && !t.demo && (t.price === 0 || t.inPlan) ? p : undefined;
  };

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
    const preset = tpl ? (tpl.presetId ?? tpl.id) : gen ? "described" : "custom";
    const r = await api<{ id: string }>("/api/characters", { method: "POST", json: { preset, profile } });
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
          <button className="block w-full rounded-[22px] bg-paper2 p-5 text-left" onClick={() => setMode("templates")}>
            <p className="text-lg font-bold text-ink">テンプレートから選ぶ</p>
            <p className="mt-1 text-xs leading-5 text-sub">Sotto やクリエイターが作った子、公式コラボの子から選びます。</p>
          </button>
          <button className="block w-full rounded-[22px] bg-paper2 p-5 text-left" onClick={() => { setProfile(blank()); setTpl(undefined); setGen(undefined); setMode("identity"); }}>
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

  if (mode === "templates")
    return (
      <section className="flex flex-1 flex-col">
        <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">どの子を迎える？</h1>
        <p className="mt-2 text-sm text-sub">迎えたあとで、名前や話し方を自由に変えられます。</p>
        <div className="mt-6 grid grid-cols-2 gap-3">
          {TEMPLATES.map((t) => {
            const ok = !!tplProfile(t);
            return (
              <button
                key={t.id}
                className="text-left"
                onClick={() => {
                  const p = tplProfile(t);
                  if (!p) return setMock(t);
                  setTpl(t);
                  setGen(undefined);
                  setProfile(structuredClone(p));
                  setMode("template");
                }}
              >
                <span className="relative block overflow-hidden rounded-[20px]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={t.image} alt="" className={`aspect-square w-full object-cover ${ok ? "" : "opacity-60"}`} />
                  {!ok && <span className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-sub">見本</span>}
                </span>
                <span className="mt-2 block text-[15px] font-semibold text-ink">{t.name}</span>
                <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-sub">{t.tagline}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-auto pt-8">
          <button className="btn btn-ghost w-full" onClick={() => setMode("choose")}>もどる</button>
        </div>
        <Sheet open={!!mock} onClose={() => setMock(undefined)}>
          <p className="text-base font-bold text-ink">{mock?.name}は見本です</p>
          <p className="mt-2 text-sm leading-7 text-sub">この子は、製品のイメージを伝えるための見本で、試作ではまだ迎えられません。ほかの子を選んでください。</p>
          <button className="btn mt-5 w-full" onClick={() => setMock(undefined)}>ほかの子を選ぶ</button>
        </Sheet>
      </section>
    );

  if (mode === "template")
    return !tpl ? null : (
      <section className="flex flex-1 flex-col">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={tpl.image} alt="" className="aspect-[4/3] w-full rounded-[28px] object-cover" />
        <p className="mt-5 text-[13px] font-medium text-sub">つくった人：{tpl.creator}</p>
        <h1 className="mt-1 text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">{profile.identity.name}</h1>
        <p className="mt-1 text-[15px] text-body">{tpl.tagline}</p>
        <p className="mt-4 text-sm leading-7 text-body">{profile.identity.background}。{profile.personality.notes}</p>
        {profile.speech.samples.length > 0 && (
          <div className="mt-5 space-y-2">
            {profile.speech.samples.map((s) => (
              <button key={s} className="flex w-full items-start gap-3 rounded-[20px] bg-paper2 px-4 py-3 text-left" onClick={() => void previewVoice(profile.voice, s)}>
                <span className="text-xs text-accent">▶</span>
                <span className="flex-1 text-sm text-ink">「{s}」</span>
              </button>
            ))}
          </div>
        )}
        <div className="mt-auto space-y-3 pt-8">
          <button className="btn w-full" onClick={save}>{profile.identity.name}を迎える</button>
          <div className="flex gap-3">
            <button className="btn btn-ghost flex-1" onClick={() => setMode("templates")}>ほかの子を見る</button>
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
        <button className="btn btn-ghost" onClick={() => setMode(i === 0 ? (gen ? "preview" : tpl ? "template" : "choose") : STEPS[i - 1])}>もどる</button>
        {i < STEPS.length - 1 ? (
          <button className="btn flex-1" disabled={mode === "identity" && !profile.identity.name} onClick={() => setMode(STEPS[i + 1])}>つぎへ</button>
        ) : (
          <button className="btn flex-1" onClick={save}>{profile.identity.name}を迎える</button>
        )}
      </div>
    </section>
  );
}
