"use client";

import Link from "next/link";
import { useEffect } from "react";
import { TalkTab } from "@/components/companion";
import { characterImage, markTalkSeen, useAppState } from "@/components/ui";

export default function Talk() {
  const { state, active, reload } = useAppState();
  useEffect(() => {
    markTalkSeen();
  }, []);
  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  const doing = active.state.doing?.what;
  return (
    <div className="flex min-h-[calc(100dvh-64px)] flex-col">
      <header className="sticky top-0 z-10 border-b border-line/70 bg-white/85 px-4 pb-2.5 pt-3 backdrop-blur-xl">
        <Link href={`/character/${active.id}`} className="mx-auto flex w-fit max-w-full flex-col items-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={characterImage(active.preset)} alt="" className="h-10 w-10 rounded-full object-cover" />
          <span className="mt-1 text-[13px] font-semibold text-ink">{active.name}</span>
          {doing && <span className="max-w-[280px] truncate text-[11px] text-sub">{doing}</span>}
        </Link>
      </header>
      <div className="flex flex-1 flex-col">
        <TalkTab state={state} characterId={active.id} onAfter={reload} />
      </div>
    </div>
  );
}
