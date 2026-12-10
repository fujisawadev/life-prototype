"use client";

import { LifeTab } from "@/components/companion";
import { TopBar, useAppState } from "@/components/ui";

/** 開発者向け：その子の頭の中（いま・話したいこと・記録・内側の状態・魂）。利用者向けの画面には出さない */
export default function LifeInside() {
  const { state, active, reload } = useAppState();
  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  return (
    <div className="pb-10">
      <TopBar title={`${active.name}の頭の中（試作用）`} back="/me" />
      <LifeTab characterId={active.id} onAfter={reload} />
    </div>
  );
}
