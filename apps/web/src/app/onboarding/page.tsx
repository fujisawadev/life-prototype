"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Create } from "@/components/Create";
import { useAppState } from "@/components/ui";
import { api } from "@/lib/client";

/** はじめての人：あなたのこと → 迎え方を選ぶ → その子をつくる → Sotto をつなぐ（あとでもよい） */
export default function Onboarding() {
  const { state } = useAppState();
  const [stage, setStage] = useState<"you" | "create" | "done">("you");
  const [name, setName] = useState("");
  const [callName, setCallName] = useState("");
  const [newName, setNewName] = useState("");
  useEffect(() => {
    if (!state) return;
    setName(state.user.name === "あなた" ? "" : state.user.name);
    setCallName(state.user.call_name);
  }, [state]);
  if (!state) return <main className="p-10 text-sm text-sub">読み込み中…</main>;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-white px-6 py-8">
      <div className="mb-8 flex items-center justify-between">
        <span className="font-mont text-base font-bold tracking-[0.2em] text-ink">SOTTO</span>
        <span className="text-xs text-note">{stage === "you" ? "1" : stage === "create" ? "2" : "3"} / 3</span>
      </div>

      {stage === "you" && (
        <section className="flex flex-1 flex-col">
          <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">はじめまして</h1>
          <p className="mt-2 text-[15px] text-sub">その子が、あなたを呼ぶときに使います。</p>
          <div className="mt-8 space-y-4">
            <label className="block"><span className="mb-1.5 block px-1 text-[13px] font-semibold text-sub">お名前</span><input className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="例：たいち" /></label>
            <label className="block"><span className="mb-1.5 block px-1 text-[13px] font-semibold text-sub">呼ばれたい名前（任意）</span><input className="field" value={callName} onChange={(e) => setCallName(e.target.value)} placeholder="例：たいちゃん" /></label>
          </div>
          <button
            className="btn mt-auto w-full"
            disabled={!name}
            onClick={async () => {
              await api("/api/user", { method: "PUT", json: { name, call_name: callName } });
              setStage("create");
            }}
          >
            つぎへ
          </button>
        </section>
      )}

      {stage === "create" && (
        <Create
          state={state}
          onBack={() => setStage("you")}
          onDone={async (id) => {
            const s = await api<{ characters: Array<{ id: string; name: string }> }>("/api/state");
            setNewName(s.characters.find((c) => c.id === id)?.name ?? "");
            setStage("done");
          }}
        />
      )}

      {stage === "done" && (
        <section className="flex flex-1 flex-col">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/img/place.jpg" alt="" className="aspect-[16/10] w-full rounded-[28px] object-cover" />
          <h1 className="mt-6 text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">{newName}が来ました</h1>
          <p className="mt-2 text-sm leading-7 text-sub">Sotto をつなぐと、好きな子のそばで声で話せます。持っていなくても、アプリで今すぐ話せます。</p>
          <div className="mt-auto space-y-3">
            <Link href="/activate" className="btn w-full">Sotto をつなぐ</Link>
            <Link href="/home" className="btn btn-ghost w-full">あとで。まずアプリで話す</Link>
          </div>
        </section>
      )}
    </main>
  );
}
