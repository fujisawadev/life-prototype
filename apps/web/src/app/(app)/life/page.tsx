"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { NOTE_KIND, dayLabel, type LifeView, type Mem } from "@/components/companion";
import { useAppState } from "@/components/ui";
import { api } from "@/lib/client";

/** 暮らし：その子の日記、頼まれていること、ノート。ホームの「すべて見る」から。
 *  話したいこと・記録・内側の状態は、その子の頭の中なので見せない（設定 › 開発者向け から確認できる） */
export default function Life() {
  const { state, active } = useAppState();
  const [life, setLife] = useState<LifeView>();
  const [diary, setDiary] = useState<Mem[]>();
  const [allDiary, setAllDiary] = useState(false);
  const [openNote, setOpenNote] = useState<number>();
  useEffect(() => {
    if (!active) return;
    void api<LifeView>(`/api/life?characterId=${active.id}`).then(setLife);
    void api<{ diary: Mem[] }>(`/api/memories?characterId=${active.id}`).then((r) => setDiary(r.diary));
  }, [active]);
  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  const notes = (life?.notes ?? []).filter((n) => n.kind !== "to_tell");
  const shown = allDiary ? diary : diary?.slice(0, 3);
  const H = ({ children }: { children: React.ReactNode }) => <h2 className="mb-2 px-1 text-[20px] font-bold tracking-[-0.01em] text-ink">{children}</h2>;

  return (
    <div className="pb-12">
      <header className="sticky top-0 z-10 flex items-center gap-1 bg-white/85 px-2 py-2 backdrop-blur-xl">
        <Link href="/home" aria-label="ホームにもどる" className="flex h-11 w-11 items-center justify-center">
          <svg viewBox="0 0 24 24" className="h-[22px] w-[22px] text-ink" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M15 6l-6 6 6 6" /></svg>
        </Link>
        <h1 className="text-[17px] font-semibold text-ink">{active.name}の暮らし</h1>
      </header>

      <div className="space-y-9 px-4 pt-2">
        <section>
          <H>日記</H>
          {diary?.length === 0 && <p className="px-1 text-sm text-note">まだ日記はありません。話した日の終わりに、{active.name}が自分の言葉で書きます。</p>}
          <div className="space-y-3">
            {shown?.map((d) => (
              <article key={d.id} className="card">
                <p className="text-[13px] font-semibold text-sub">{dayLabel(d.created_at)}</p>
                <p className="mt-2 text-[15px] leading-[1.8] text-ink">{d.text}</p>
              </article>
            ))}
          </div>
          {!!diary && diary.length > 3 && (
            <button className="mt-3 w-full py-2 text-center text-sm font-semibold text-ink" onClick={() => setAllDiary(!allDiary)}>
              {allDiary ? "閉じる" : `前の日記も見る（あと${diary.length - 3}日）`}
            </button>
          )}
        </section>

        <section>
          <H>頼まれていること</H>
          {!life?.requests?.length ? (
            <p className="px-1 text-sm text-note">いまはありません</p>
          ) : (
            <div className="ios-group">
              {life.requests.map((r) => (
                <div key={r.id} className="flex items-baseline justify-between gap-3 py-3">
                  <p className="text-[15px] leading-6 text-ink">{r.what}</p>
                  <span className="shrink-0 text-xs text-sub">{r.kind === "remind" ? `${r.dueLabel} に知らせる` : "調べている"}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section>
          <H>ノート</H>
          {notes.length === 0 ? (
            <p className="px-1 text-sm text-note">まだありません</p>
          ) : (
            <div className="ios-group">
              {notes.map((n) => (
                <button key={n.id} className="block w-full py-3 text-left" onClick={() => setOpenNote(openNote === n.id ? undefined : n.id)}>
                  <span className="flex items-center gap-2">
                    <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[11px] font-medium text-sub">{NOTE_KIND[n.kind] ?? n.kind}</span>
                    <span className="flex-1 text-[15px] text-ink">{n.title}</span>
                    <svg viewBox="0 0 24 24" className={`h-4 w-4 shrink-0 text-note transition-transform ${openNote === n.id ? "rotate-90" : ""}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
                  </span>
                  {openNote === n.id && <span className="mt-2 block whitespace-pre-wrap text-[13px] leading-6 text-body">{n.body}</span>}
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
