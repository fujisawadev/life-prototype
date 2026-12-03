"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { STAGES } from "@/components/companion";
import { Avatar, Demo, SectionTitle, characterImage, useAppState } from "@/components/ui";
import { api } from "@/lib/client";
import { TEMPLATES, yen } from "@/lib/catalog";

type LifeLite = {
  world: { location: string; nowLabel: string; weather: string } | null;
  state: { doing?: { what: string } | null; mood?: { label: string; why: string } | null };
  notes: Array<{ id: number; kind: string; title: string }>;
  requests?: Array<{ id: number; kind: string; what: string; dueLabel: string }>;
  events: Array<{ id: number; world_time: string; kind: string; text: string }>;
};
type Msg = { id: number; role: string; text: string; created_at: string; source: string };

const greet = () => {
  const h = new Date().getHours();
  return h < 5 ? "こんばんは" : h < 11 ? "おはよう" : h < 18 ? "こんにちは" : "こんばんは";
};
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? "いま" : m < 60 ? `${m}分前` : m < 60 * 24 ? `${Math.round(m / 60)}時間前` : `${Math.round(m / 1440)}日前`;
};

export default function Home() {
  const { state, active } = useAppState();
  const [life, setLife] = useState<LifeLite>();
  const [last, setLast] = useState<Msg>();
  useEffect(() => {
    if (!active) return;
    void api<LifeLite>(`/api/life?characterId=${active.id}`).then(setLife);
    void api<{ messages: Msg[] }>(`/api/thread?characterId=${active.id}`).then((r) =>
      setLast([...r.messages].reverse().find((m) => m.source === "haru")),
    );
  }, [active]);

  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  const userName = state.user.name && state.user.name !== "あなた" ? `${state.user.call_name || state.user.name}さん` : "";
  const devices = state.devices.filter((d) => d.activated_at);
  const tell = life?.notes.filter((n) => n.kind === "to_tell") ?? [];
  const recent = life?.events.filter((e) => ["search", "note", "thought", "action", "rest", "talk_out", "request_done"].includes(e.kind)).slice(0, 3) ?? [];

  return (
    <div className="pb-8">
      <header className="flex items-center justify-between px-5 pb-2 pt-5">
        <div>
          <p className="text-xs text-sub">{life?.world ? `${life.world.location}・${life.world.weather.split("。")[0].replace(/^東京：/, "")}` : ""}</p>
          <h1 className="h-display mt-1 text-[26px]">
            {greet()}
            {userName && <span>、{userName}</span>}
          </h1>
        </div>
        <Link href="/me" aria-label="マイページ">
          <Avatar size={40} />
        </Link>
      </header>

      {/* その子のいま */}
      <section className="px-5 pt-3">
        <Link href={`/character/${active.id}`} className="tile block">
          <div className="relative aspect-[4/3]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={characterImage(active.preset)} alt="" className="photo" />
            <div className="absolute inset-0 bg-gradient-to-t from-ink/70 via-ink/10 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-5 text-white">
              <p className="text-xs opacity-80">{STAGES[active.state.stage ?? 0]}・話した日 {active.state.talkDays ?? 0}日</p>
              <p className="mt-1 text-2xl font-black">{active.name}</p>
              <p className="mt-1 text-sm leading-6 opacity-95">
                {life?.state.doing?.what ? `いま、${life.state.doing.what}` : "いま、のんびりしている"}
              </p>
            </div>
            {life?.state.mood && (
              <span className="absolute right-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-ink">{life.state.mood.label}</span>
            )}
          </div>
        </Link>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <Link href="/talk" className="btn">話す</Link>
          <Link href={`/character/${active.id}`} className="btn btn-ghost">暮らしを見る</Link>
        </div>
      </section>

      {/* 向こうから */}
      {last && (
        <section className="px-5 pt-7">
          <SectionTitle title={`${active.name}から`} />
          <Link href="/talk" className="card block !rounded-2xl">
            <div className="flex items-center gap-3">
              <Avatar src={characterImage(active.preset)} size={32} />
              <p className="flex-1 text-sm font-bold text-ink">{active.name}</p>
              <p className="text-xs text-note">{ago(last.created_at)}</p>
            </div>
            <p className="mt-3 text-[15px] leading-7 text-ink">{last.text}</p>
          </Link>
        </section>
      )}

      {/* 約束と話したいこと */}
      {(life?.requests?.length || tell.length > 0) && (
        <section className="px-5 pt-7">
          <SectionTitle title="ふたりのあいだのこと" sub="頼んだこと、この子が話したがっていること" />
          <div className="divide-y divide-line rounded-2xl border border-line">
            {life?.requests?.map((r) => (
              <div key={r.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 rounded-full bg-wash px-2 py-0.5 text-[10px] font-bold text-accent">{r.kind === "remind" ? r.dueLabel.split(" ")[1] : "調べもの"}</span>
                <p className="flex-1 text-sm text-ink">{r.what}</p>
              </div>
            ))}
            {tell.slice(0, 3).map((n) => (
              <div key={n.id} className="flex items-start gap-3 px-4 py-3">
                <span className="mt-0.5 rounded-full bg-paper2 px-2 py-0.5 text-[10px] font-bold text-sub">話したい</span>
                <p className="flex-1 text-sm text-ink">{n.title}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 今日のこの子 */}
      {recent.length > 0 && (
        <section className="px-5 pt-7">
          <SectionTitle title="今日の暮らし" href={`/character/${active.id}`} more="もっと見る" />
          <div className="space-y-3">
            {recent.map((e) => (
              <div key={e.id} className="flex gap-3">
                <span className="w-12 shrink-0 pt-0.5 font-mont text-xs text-note">
                  {new Date(e.world_time).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" })}
                </span>
                <p className="flex-1 text-sm leading-6 text-body">{e.text}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 本体 */}
      <section className="px-5 pt-7">
        <SectionTitle title="あなたの Sotto" />
        {devices.length > 0 ? (
          <div className="card flex items-center gap-4 !rounded-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/img/p_core.jpg" alt="" className="h-14 w-14 rounded-xl object-cover" />
            <div className="flex-1">
              <p className="text-sm font-bold text-ink">つながっています</p>
              <p className="text-xs text-sub">最後に話した：{devices[0].last_seen_at ? ago(devices[0].last_seen_at) : "まだ"}</p>
            </div>
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
          </div>
        ) : (
          <div className="card !rounded-2xl">
            <p className="text-sm font-bold text-ink">Sotto をつなぐと、声で話せます</p>
            <p className="mt-1 text-xs leading-5 text-sub">好きな子のそばに置くだけ。持っていなくても、アプリで話せます。</p>
            <div className="mt-3 flex gap-2">
              <Link href="/activate" className="chip">つなぐ</Link>
              <Link href="/shop" className="chip">ショップで見る</Link>
            </div>
          </div>
        )}
      </section>

      {/* Plus */}
      <section className="px-5 pt-7">
        <Link href="/plan" className="block overflow-hidden rounded-2xl bg-ink p-5 text-paper">
          <div className="flex items-center gap-2">
            <p className="font-mont text-xs font-black tracking-[0.2em]">SOTTO PLUS</p>
            <Demo>見本</Demo>
          </div>
          <p className="mt-2 text-lg font-black">その子が、あなたと同じ毎日を生きる</p>
          <p className="mt-1 text-xs leading-5 opacity-75">暮らし、向こうからの話しかけ、頼まれごと、ずっと覚えている。月680円（仮）</p>
        </Link>
      </section>

      {/* さがす */}
      <section className="pt-7">
        <div className="px-5">
          <SectionTitle title="ほかの子をさがす" sub="テンプレートから、言葉から、ゼロから" href="/explore" />
        </div>
        <div className="no-scrollbar flex gap-3 overflow-x-auto px-5 pb-2">
          {TEMPLATES.slice(3, 8).map((t) => (
            <Link key={t.id} href={`/explore/${t.id}`} className="w-40 shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={t.image} alt="" className="aspect-square w-40 rounded-2xl object-cover" />
              <p className="mt-2 text-sm font-bold text-ink">{t.name}</p>
              <p className="line-clamp-1 text-xs text-sub">{t.tagline}</p>
              <p className="mt-0.5 text-xs text-ink">{t.inPlan ? "Plus で使える" : yen(t.price)}</p>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
