"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { CharacterStep, STEP_META, type EditorStep } from "@/components/CharacterEditor";
import { DiaryTab, LifeTab, MemoryTab, STAGES } from "@/components/companion";
import { characterImage, useAppState } from "@/components/ui";
import { api, type Profile } from "@/lib/client";

type View = "life" | "diary" | "memory" | "edit";

export default function CharacterPage() {
  const { id } = useParams<{ id: string }>();
  const { state, reload } = useAppState();
  const [view, setView] = useState<View>("life");
  const c = state?.characters.find((x) => x.id === id);
  if (!state) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  if (!c) return <p className="p-6 text-sm text-sub">見つかりませんでした</p>;
  const isActive = state.settings.activeCharacterId === c.id;

  return (
    <div className="pb-10">
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={characterImage(c.preset)} alt="" className="aspect-[4/3] w-full object-cover" />
        <div className="absolute inset-0 bg-gradient-to-t from-ink/60 to-transparent" />
        <Link href="/home" aria-label="もどる" className="absolute left-4 top-4 flex h-9 w-9 items-center justify-center rounded-full bg-white/95 shadow">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="m15 5-7 7 7 7" /></svg>
        </Link>
        <div className="absolute bottom-5 left-5 right-5 text-white">
          <p className="text-xs opacity-80">{STAGES[c.state.stage ?? 0]}・話した日 {c.state.talkDays ?? 0}日</p>
          <h1 className="mt-1 text-3xl font-black">{c.name}</h1>
          <p className="mt-1 text-sm opacity-90">{c.profile.identity.background}</p>
        </div>
      </div>

      <div className="sticky top-0 z-10 bg-white px-5 py-3">
        <div className="seg">
          {(
            [
              ["life", "暮らし"],
              ["diary", "日記"],
              ["memory", "覚えている"],
              ["edit", "設定"],
            ] as Array<[View, string]>
          ).map(([k, label]) => (
            <button key={k} data-on={view === k} onClick={() => setView(k)}>{label}</button>
          ))}
        </div>
        {!isActive && (
          <button
            className="btn mt-3 w-full"
            onClick={async () => {
              await api("/api/settings", { method: "PUT", json: { activeCharacterId: c.id } });
              void reload();
            }}
          >
            この子と話す
          </button>
        )}
      </div>

      {view === "life" && <LifeTab characterId={c.id} onAfter={reload} />}
      {view === "diary" && <DiaryTab characterId={c.id} />}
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
    <div className="space-y-6 px-5 py-4">
      <div className="rounded-2xl bg-paper2 p-4">
        <p className="text-sm font-bold text-ink">言葉で変える</p>
        <p className="mt-1 text-xs leading-5 text-sub">「もっとツンデレに」「あの作品のあの子っぽく」など。名前はそのまま、性格と話し方を作り直します。</p>
        <textarea className="field mt-3 min-h-20 text-sm" placeholder="例：もう少しクールで、たまに毒舌" value={desc} onChange={(e) => setDesc(e.target.value)} />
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
        <p className="mb-2 text-sm font-bold text-ink">細かく変える</p>
        <div className="divide-y divide-line rounded-2xl border border-line">
          {(Object.keys(STEP_META) as EditorStep[]).map((s) => (
            <div key={s}>
              <button className="flex w-full items-center justify-between px-4 py-3.5 text-left text-sm" onClick={() => setOpen(open === s ? null : s)}>
                <span className="font-bold text-ink">{STEP_META[s].label.replace(/^\d+ /, "")}</span>
                <span className="text-note">{open === s ? "－" : "＋"}</span>
              </button>
              {open === s && (
                <div className="px-4 pb-5">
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
