"use client";

import { useState } from "react";
import Explore from "../explore/page";
import { Demo, SectionTitle, Sheet } from "@/components/ui";
import { PRODUCTS, yen, type Product } from "@/lib/catalog";

const PLACES: Array<{ style: Product["style"]; title: string; who: string }> = [
  { style: "置く", title: "置く", who: "棚や祭壇のフィギュア、アクスタ" },
  { style: "掛ける", title: "掛ける", who: "壁のポスター、タペストリー" },
  { style: "抱く", title: "抱く", who: "いつも抱いているぬいぐるみ" },
];

function HardwareShop() {
  const [open, setOpen] = useState<Product>();
  const [added, setAdded] = useState(false);
  const main = PRODUCTS.filter((p) => p.kind !== "accessory");
  return (
    <div className="pb-10">
      <div className="px-5 pt-1"><Demo>見本・価格は仮</Demo></div>

      <section className="px-5 pt-3">
        <div className="tile">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/img/lineup.jpg" alt="" className="aspect-[3/2] w-full object-cover" />
          <div className="p-5">
            <p className="text-sm leading-7 text-body">Sotto は、そばに置くだけで話せます。アクセサリは、その子の「いる場所」に合わせて選ぶものです。なくても話せます。</p>
          </div>
        </div>
      </section>

      <section className="px-5 pt-8">
        <SectionTitle title="Sotto" />
        <div className="space-y-4">
          {main.map((p) => (
            <button key={p.id} className="flex w-full items-center gap-4 text-left" onClick={() => setOpen(p)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.image} alt="" className="h-24 w-24 shrink-0 rounded-2xl bg-paper object-cover" />
              <div className="flex-1">
                {p.badge && <span className="rounded-full bg-wash px-2 py-0.5 text-[10px] font-bold text-accent">{p.badge}</span>}
                <p className="mt-1 text-[15px] font-bold text-ink">{p.name}</p>
                <p className="text-xs leading-5 text-sub">{p.lead}</p>
                <p className="mt-1 text-sm font-bold text-ink">{yen(p.price)}<span className="ml-1 text-[10px] font-normal text-note">（仮）</span></p>
              </div>
            </button>
          ))}
        </div>
      </section>

      <section className="pt-10">
        <div className="px-5">
          <SectionTitle title="アクセサリ" sub="その子は、どこにいますか？" />
        </div>
        <div className="space-y-6">
          {PLACES.map((pl) => (
            <div key={pl.title}>
              <p className="px-5 text-sm font-bold text-ink">{pl.title}<span className="ml-2 text-xs font-normal text-sub">{pl.who}</span></p>
              <div className="no-scrollbar mt-2 flex gap-3 overflow-x-auto px-5">
                {PRODUCTS.filter((p) => p.style === pl.style).map((p) => (
                  <button key={p.id} className="w-44 shrink-0 text-left" onClick={() => setOpen(p)}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.image} alt="" className="aspect-square w-44 rounded-2xl bg-paper object-cover" />
                    <p className="mt-2 text-sm font-bold text-ink">{p.name}</p>
                    <p className="text-xs text-sub">{yen(p.price)}（仮）</p>
                  </button>
                ))}
                <div className="flex aspect-square w-44 shrink-0 flex-col justify-end rounded-2xl border border-dashed border-line p-4">
                  <p className="text-xs font-bold text-ink">公式・作家のアクセサリ</p>
                  <p className="mt-1 text-[11px] leading-4 text-sub">作品の公式や、作家の作品が並ぶ予定</p>
                  <span className="mt-2"><Demo>これから</Demo></span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="px-5 pt-10">
        <div className="rounded-3xl bg-paper2 p-6">
          <p className="text-sm font-bold text-ink">Sotto がなくても、はじめられます</p>
          <p className="mt-1 text-xs leading-5 text-sub">アプリだけでも、キャラクターを作って話せます。本体はあとからつなげば、記憶も暮らしもそのまま続きます。</p>
        </div>
      </section>

      <Sheet open={!!open} onClose={() => { setOpen(undefined); setAdded(false); }}>
        {open && (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={open.image} alt="" className="aspect-square w-full rounded-2xl bg-paper object-cover" />
            <p className="mt-4 text-xl font-black text-ink">{open.name}</p>
            <p className="mt-1 text-sm leading-7 text-body">{open.lead}</p>
            <p className="mt-3 text-lg font-black text-ink">{yen(open.price)}<span className="ml-1 text-xs font-normal text-note">（仮）</span></p>
            <button className="btn mt-5 w-full" onClick={() => setAdded(true)}>{added ? "カートに入れました（見本）" : "カートに入れる"}</button>
            <p className="mt-3 text-center text-[11px] text-note">まだ購入はできません。Makuake（2027年8月予定）からお届けします。</p>
          </>
        )}
      </Sheet>
    </div>
  );
}

/** ショップ：いま選んでいる子（本体）に入れるキャラクターと、ハード */
export default function Shop() {
  const [view, setView] = useState<"character" | "hardware">("character");
  return (
    <div>
      <header className="px-5 pb-1 pt-6">
        <h1 className="text-[30px] font-black tracking-[-0.01em] text-ink">ショップ</h1>
        <div className="seg mt-3">
          <button data-on={view === "character"} onClick={() => setView("character")}>キャラクター</button>
          <button data-on={view === "hardware"} onClick={() => setView("hardware")}>ハード</button>
        </div>
      </header>
      {view === "character" ? <Explore /> : <HardwareShop />}
    </div>
  );
}
