"use client";

import Link from "next/link";
import { useState } from "react";
import { TemplateCard } from "@/components/cards";
import { Demo, SectionTitle } from "@/components/ui";
import { TEMPLATES, VOICE_PACKS, yen } from "@/lib/catalog";

const CATS: Array<[string, string]> = [
  ["all", "すべて"],
  ["original", "Sotto オリジナル"],
  ["creator", "クリエイター"],
  ["official", "公式コラボ"],
];

export default function Explore() {
  const [cat, setCat] = useState("all");
  const [q, setQ] = useState("");
  const list = TEMPLATES.filter((t) => (cat === "all" || t.category === cat) && (!q || `${t.name}${t.tagline}${t.tags.join("")}`.includes(q)));
  return (
    <div className="pb-10">
      <header className="sticky top-0 z-10 bg-white/95 px-5 pb-3 pt-5 backdrop-blur">
        <div className="flex items-center gap-3 rounded-full border border-line px-4 py-3 shadow-[var(--shadow-soft)]">
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-ink" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
          <input className="flex-1 bg-transparent text-sm outline-none placeholder:text-note" placeholder="どんな子と話したい？（例：料理、関西弁、夜）" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="no-scrollbar mt-3 flex gap-2 overflow-x-auto">
          {CATS.map(([k, label]) => (
            <button key={k} className="chip shrink-0 !py-1.5 text-xs" data-on={cat === k} onClick={() => setCat(k)}>{label}</button>
          ))}
        </div>
      </header>

      {/* 3つの作り方 */}
      {cat === "all" && !q && (
        <section className="px-5 pt-3">
          <Link href="/create?mode=describe" className="block overflow-hidden rounded-3xl bg-ink p-6 text-paper">
            <p className="text-xs font-bold opacity-70">いちばんかんたん</p>
            <p className="mt-2 text-xl font-black leading-snug">言葉で伝えるだけで、<br />その子ができる</p>
            <p className="mt-2 text-xs leading-5 opacity-75">「料理好きで関西弁の幼なじみ」「あの作品のあの子っぽく」。性格・話し方・声まで、まとめて決めます。</p>
            <span className="mt-4 inline-block rounded-full bg-paper px-4 py-2 text-xs font-bold text-ink">言葉でつくる</span>
          </Link>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <a href="#list" className="card !rounded-2xl !p-4">
              <p className="text-sm font-bold text-ink">テンプレートから</p>
              <p className="mt-1 text-xs leading-5 text-sub">誰かが作った子を、そのまま迎える</p>
            </a>
            <Link href="/create?mode=scratch" className="card !rounded-2xl !p-4">
              <p className="text-sm font-bold text-ink">ゼロから細かく</p>
              <p className="mt-1 text-xs leading-5 text-sub">名前、性格、関係、話し方、声を自分で</p>
            </Link>
          </div>
        </section>
      )}

      <section id="list" className="px-5 pt-8">
        <SectionTitle title={cat === "official" ? "公式コラボ" : q ? `「${q}」の子` : "人気のテンプレート"} sub={cat === "official" ? "作品の会社と組んで、公式のキャラクターと声を届けます" : "迎えたあとも、性格や話し方は自由に変えられます"} />
        <div className="grid grid-cols-2 gap-x-3 gap-y-6">
          {list.map((t) => <TemplateCard key={t.id} t={t} />)}
        </div>
        {list.length === 0 && <p className="py-10 text-center text-sm text-note">見つかりませんでした。言葉でつくってみませんか？</p>}
      </section>

      {cat === "all" && !q && (
        <>
          <section className="px-5 pt-10">
            <SectionTitle title="声" sub="声は、あとからでも変えられます" />
            <div className="divide-y divide-line rounded-2xl border border-line">
              {VOICE_PACKS.map((v) => (
                <div key={v.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-full bg-paper2 text-xs text-ink">♪</div>
                  <div className="flex-1">
                    <p className="text-sm font-bold text-ink">{v.name} {v.demo && <Demo />}</p>
                    <p className="text-xs text-sub">{v.note}</p>
                  </div>
                  <p className="text-xs font-bold text-ink">{v.inPlan ? "Plus" : yen(v.price)}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="px-5 pt-10">
            <div className="rounded-3xl border border-line p-6">
              <div className="flex items-center gap-2"><p className="text-xs font-bold text-accent">クリエイターの方へ</p><Demo>見本</Demo></div>
              <p className="mt-2 text-lg font-black text-ink">あなたの作った子を、誰かの話し相手に</p>
              <p className="mt-2 text-xs leading-5 text-sub">性格・話し方・声の組み合わせをテンプレートとして公開できます。有料にした場合は、売上の一部を受け取れます。既存の作品のキャラクターや、特定の人に似せた声は公開できません。</p>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
