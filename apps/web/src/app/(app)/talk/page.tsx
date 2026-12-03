"use client";

import Link from "next/link";
import { TalkTab } from "@/components/companion";
import { Avatar, characterImage, useAppState } from "@/components/ui";

export default function Talk() {
  const { state, active, reload } = useAppState();
  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  return (
    <div className="flex min-h-[calc(100dvh-64px)] flex-col">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-line bg-white/95 px-5 py-3 backdrop-blur">
        <Avatar src={characterImage(active.preset)} size={36} />
        <Link href={`/character/${active.id}`} className="flex-1">
          <p className="text-base font-bold leading-tight text-ink">{active.name}</p>
          <p className="text-xs text-sub">{active.state.doing?.what ? `${active.state.doing.what}` : "家でも外でも、会話は1本につながる"}</p>
        </Link>
      </header>
      <div className="flex flex-1 flex-col">
        <TalkTab state={state} characterId={active.id} onAfter={reload} />
      </div>
    </div>
  );
}
