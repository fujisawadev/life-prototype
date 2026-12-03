"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CharacterStep, STEP_META, type EditorStep } from "@/components/CharacterEditor";
import { api, type AppState, type Profile } from "@/lib/client";

const STEPS: EditorStep[] = ["identity", "personality", "relationship", "speech", "voice"];

export default function Onboarding() {
  const router = useRouter();
  const [state, setState] = useState<AppState>();
  const [stage, setStage] = useState<"you" | "pick" | EditorStep | "saving">("you");
  const [preset, setPreset] = useState<string>("");
  const [profile, setProfile] = useState<Profile>();
  const [name, setName] = useState("");
  const [callName, setCallName] = useState("");

  useEffect(() => {
    api<AppState>("/api/state").then((s) => {
      setState(s);
      setName(s.user.name === "あなた" ? "" : s.user.name);
      setCallName(s.user.call_name);
    });
  }, []);

  if (!state) return <main className="p-10 text-sm text-sub">読み込み中…</main>;

  const stepIndex = STEPS.indexOf(stage as EditorStep);
  const total = STEPS.length + 2;
  const progress = stage === "you" ? 1 : stage === "pick" ? 2 : stepIndex >= 0 ? stepIndex + 3 : total;

  const save = async () => {
    if (!profile) return;
    setStage("saving");
    await api("/api/user", { method: "PUT", json: { name, call_name: callName } });
    await api("/api/characters", { method: "POST", json: { preset, profile } });
    router.push("/activate");
  };

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 py-8">
      <div className="mb-6 flex items-center gap-3">
        <span className="font-mont text-base font-black tracking-[0.2em] text-ink">CORE</span>
        <div className="h-1 flex-1 overflow-hidden rounded bg-line">
          <div className="h-full bg-ink transition-all" style={{ width: `${(progress / total) * 100}%` }} />
        </div>
        <span className="font-mont text-xs text-accent">{progress}/{total}</span>
      </div>

      {stage === "you" && (
        <section className="flex flex-1 flex-col">
          <p className="label">ABOUT YOU</p>
          <h1 className="mt-2 text-2xl font-black text-ink">まず、あなたのことを</h1>
          <p className="mt-2 text-sm text-sub">話し相手があなたを呼ぶときに使います。</p>
          <div className="mt-8 space-y-4">
            <label className="block"><span className="mb-1 block text-sm font-bold text-ink">お名前</span><input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="例：たいち" /></label>
            <label className="block"><span className="mb-1 block text-sm font-bold text-ink">呼ばれたい名前（任意）</span><input className="field" value={callName} onChange={(e) => setCallName(e.target.value)} placeholder="例：たいちゃん" /></label>
          </div>
          <div className="mt-auto pt-10"><button className="btn w-full" disabled={!name} onClick={() => setStage("pick")}>つぎへ</button></div>
        </section>
      )}

      {stage === "pick" && (
        <section className="flex flex-1 flex-col">
          <p className="label">YOUR CHARACTER</p>
          <h1 className="mt-2 text-2xl font-black text-ink">どんな子と話す？</h1>
          <p className="mt-2 text-sm text-sub">ひな形から始めて、あとで細かく変えられます。</p>
          <div className="mt-6 grid gap-3">
            {state.presets.map((p) => (
              <button key={p.id} className="card flex items-center gap-4 text-left" style={{ borderColor: preset === p.id ? "#1C1C1B" : undefined }}
                onClick={() => { setPreset(p.id); setProfile(structuredClone(p.profile)); }}>
                <div className="ph h-16 w-16 shrink-0 !rounded-full !p-0 text-[10px]">画像</div>
                <div>
                  <p className="text-xs text-accent">{p.label}</p>
                  <p className="text-lg font-bold text-ink">{p.profile.identity.name}</p>
                  <p className="text-sm text-sub">{p.tagline}</p>
                </div>
              </button>
            ))}
            <button className="card text-left" style={{ borderColor: preset === "custom" ? "#1C1C1B" : undefined }}
              onClick={() => { setPreset("custom"); setProfile({ ...structuredClone(state.presets[0].profile), identity: { name: "", age: "", kind: "", background: "" }, speech: { ...state.presets[0].profile.speech, samples: [] } }); }}>
              <p className="text-lg font-bold text-ink">ゼロから作る</p>
              <p className="text-sm text-sub">名前も性格も、自分で決める</p>
            </button>
          </div>
          <div className="mt-auto flex gap-3 pt-10">
            <button className="btn btn-ghost" onClick={() => setStage("you")}>もどる</button>
            <button className="btn flex-1" disabled={!profile} onClick={() => setStage("identity")}>この子で作る</button>
          </div>
        </section>
      )}

      {stepIndex >= 0 && profile && (
        <section className="flex flex-1 flex-col">
          <p className="label">{STEP_META[stage as EditorStep].label}</p>
          <h1 className="mt-2 text-2xl font-black text-ink">{STEP_META[stage as EditorStep].title}</h1>
          <p className="mt-2 mb-6 text-sm text-sub">{STEP_META[stage as EditorStep].lead}</p>
          <CharacterStep step={stage as EditorStep} profile={profile} voices={state.voices} onChange={setProfile} />
          <div className="mt-auto flex gap-3 pt-10">
            <button className="btn btn-ghost" onClick={() => setStage(stepIndex === 0 ? "pick" : STEPS[stepIndex - 1])}>もどる</button>
            {stepIndex < STEPS.length - 1 ? (
              <button className="btn flex-1" disabled={stage === "identity" && !profile.identity.name} onClick={() => setStage(STEPS[stepIndex + 1])}>つぎへ</button>
            ) : (
              <button className="btn flex-1" onClick={save}>{profile.identity.name}を迎える</button>
            )}
          </div>
        </section>
      )}

      {stage === "saving" && <p className="text-sm text-sub">保存しています…</p>}
    </main>
  );
}
