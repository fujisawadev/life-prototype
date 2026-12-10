"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CharacterStep, STEP_META, type EditorStep } from "@/components/CharacterEditor";
import { MemoryTab } from "@/components/companion";
import { characterImage, useAppState } from "@/components/ui";
import { api, type Profile } from "@/lib/client";

type View = "memory" | "edit";

export default function CharacterPage() {
  const { id } = useParams<{ id: string }>();
  const { state, reload } = useAppState();
  const [view, setView] = useState<View>("edit");
  const c = state?.characters.find((x) => x.id === id);
  if (!state) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  if (!c) return <p className="p-6 text-sm text-sub">見つかりませんでした</p>;
  const isActive = state.settings.activeCharacterId === c.id;

  return (
    <div className="pb-10">
      <div className="flex items-center px-2 pt-2">
        <Link href="/home" aria-label="もどる" className="flex h-11 w-11 items-center justify-center">
          <svg viewBox="0 0 24 24" className="h-[22px] w-[22px] text-ink" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
        </Link>
      </div>

      {/* その子 */}
      <div className="flex flex-col items-center px-6 text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={characterImage(c.preset)} alt="" className="h-28 w-28 rounded-full object-cover shadow-[0_2px_4px_rgba(0,0,0,0.04),0_12px_28px_rgba(0,0,0,0.12)]" />
        <h1 className="mt-4 text-[28px] font-bold leading-tight tracking-[-0.01em] text-ink">{c.name}</h1>
        <p className="mt-1 text-[13px] text-sub">話した日 {c.state.talkDays ?? 0}日</p>
        {c.profile.identity.background && <p className="mt-3 text-sm leading-6 text-body">{c.profile.identity.background}</p>}
        {!isActive && (
          <button
            className="btn mt-5 w-full"
            onClick={async () => {
              await api("/api/settings", { method: "PUT", json: { activeCharacterId: c.id } });
              void reload();
            }}
          >
            この子と話す
          </button>
        )}
      </div>

      <div className="sticky top-0 z-10 mt-6 bg-white/85 px-4 py-2 backdrop-blur-xl">
        <div className="seg">
          {(
            [
              ["edit", "設定"],
              ["memory", "覚えていること"],
            ] as Array<[View, string]>
          ).map(([k, label]) => (
            <button key={k} data-on={view === k} onClick={() => setView(k)}>{label}</button>
          ))}
        </div>
      </div>

      {view === "memory" && <MemoryTab characterId={c.id} />}
      {view === "edit" && <Edit id={c.id} preset={c.preset} profile={c.profile} voices={state.voices} onSaved={reload} />}
    </div>
  );
}

function Edit(props: { id: string; preset: string | null; profile: Profile; voices: Parameters<typeof CharacterStep>[0]["voices"]; onSaved: () => void }) {
  const [profile, setProfile] = useState<Profile>(props.profile);
  const [open, setOpen] = useState<EditorStep | null>(null);
  const [saved, setSaved] = useState(false);
  const [desc, setDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => setProfile(props.profile), [props.profile]);

  const save = async (p = profile) => {
    await api("/api/characters", { method: "POST", json: { id: props.id, preset: props.preset, profile: p, activate: false } });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    props.onSaved();
  };

  return (
    <div className="space-y-8 px-4 py-4">
      <div className="card">
        <p className="text-[17px] font-semibold text-ink">言葉で変える</p>
        <p className="mt-1 text-xs leading-5 text-sub">「もっとツンデレに」「あの作品のあの子っぽく」など。名前はそのまま、性格と話し方を作り直します。</p>
        <textarea className="field mt-3 min-h-20 !bg-white text-[15px]" placeholder="例：もう少しクールで、たまに毒舌" value={desc} onChange={(e) => setDesc(e.target.value)} />
        <button
          className="btn mt-3 w-full"
          disabled={!desc.trim() || busy}
          onClick={async () => {
            setBusy(true);
            setMsg("");
            try {
              const r = await api<{ profile: Profile; summary: string }>("/api/characters/generate", {
                method: "POST",
                json: { description: `今の設定：${profile.identity.name}。${profile.identity.background}。${profile.personality.notes}\n変えたいこと：${desc}` },
              });
              const next = { ...r.profile, identity: { ...r.profile.identity, name: profile.identity.name }, voice: profile.voice };
              setProfile(next);
              await save(next);
              setMsg(r.summary);
              setDesc("");
            } catch (e) {
              setMsg(e instanceof Error ? e.message : "うまくいきませんでした");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "考えています…" : "この内容で変える"}
        </button>
        {msg && <p className="mt-3 text-xs leading-5 text-body">{msg}</p>}
      </div>

      <div>
        <h2 className="mb-2 px-1 text-[20px] font-bold tracking-[-0.01em] text-ink">細かく変える</h2>
        <div className="ios-group">
          {(Object.keys(STEP_META) as EditorStep[]).map((s) => (
            <div key={s}>
              <button className="flex min-h-[52px] w-full items-center justify-between py-3 text-left" onClick={() => setOpen(open === s ? null : s)}>
                <span className="text-[15px] text-ink">{STEP_META[s].label.replace(/^\d+ /, "")}</span>
                <svg viewBox="0 0 24 24" className={`h-4 w-4 text-note transition-transform ${open === s ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
              </button>
              {open === s && (
                <div className="pb-5">
                  <CharacterStep step={s} profile={profile} voices={props.voices} onChange={setProfile} />
                </div>
              )}
            </div>
          ))}
        </div>
        <button className="btn mt-3 w-full" onClick={() => void save()}>{saved ? "保存しました" : "保存する"}</button>
      </div>
    </div>
  );
}
