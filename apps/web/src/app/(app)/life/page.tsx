"use client";

import Link from "next/link";
import { useState } from "react";
import { DiaryTab, LifeTab } from "@/components/companion";
import { useAppState } from "@/components/ui";

/** 暮らし：その子が今日やったこと（話したいこと・頼まれごとも）と、その子が書く日記。ホームの「すべて見る」から */
export default function Life() {
  const { state, active, reload } = useAppState();
  const [view, setView] = useState<"today" | "diary">("today");
  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  return (
    <div className="pb-10">
      <header className="sticky top-0 z-10 bg-white/90 px-2 pb-3 pt-2 backdrop-blur-xl">
        <div className="flex items-center gap-1">
          <Link href="/home" aria-label="ホームにもどる" className="flex h-11 w-11 items-center justify-center">
            <svg viewBox="0 0 24 24" className="h-[22px] w-[22px] text-ink" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
          </Link>
          <h1 className="text-base font-semibold text-ink">{active.name}の暮らし</h1>
        </div>
        <div className="seg mx-3 mt-2">
          <button data-on={view === "today"} onClick={() => setView("today")}>きょう</button>
          <button data-on={view === "diary"} onClick={() => setView("diary")}>日記</button>
        </div>
      </header>
      {view === "today" ? <LifeTab characterId={active.id} onAfter={reload} /> : <DiaryTab characterId={active.id} />}
    </div>
  );
}
