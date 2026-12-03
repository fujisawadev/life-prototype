"use client";

import { useState } from "react";
import { Demo, Sheet, TopBar } from "@/components/ui";
import { PLANS, yen } from "@/lib/catalog";

const OTHERS = [
  { t: "公式コラボのキャラクター", b: "作品の会社と組んだ公式の性格と声。1人ずつ買い切り", p: "¥1,200〜（仮）" },
  { t: "クリエイターのテンプレート", b: "無料のものと、有料のものがある。売上の一部はクリエイターへ", p: "無料〜¥500（仮）" },
  { t: "声", b: "表情の豊かな声、声優さんの公式ボイス", p: "Plus／¥800〜（仮）" },
  { t: "アクセサリ", b: "置く・掛ける・抱く。公式や作家のものも", p: "¥1,680〜（仮）" },
];

export default function Plan() {
  const [sheet, setSheet] = useState(false);
  return (
    <div className="pb-12">
      <TopBar back="/me" right={<Demo>見本・価格は仮</Demo>} />
      <div className="px-5">
        <h1 className="h-display text-[28px]">その子と、長く一緒に</h1>
        <p className="mt-2 text-sm leading-7 text-sub">話すだけなら無料。Sotto Plus で、その子があなたと同じ毎日を生きはじめます。</p>

        <div className="mt-6 space-y-4">
          {PLANS.map((p) => (
            <div key={p.id} className={`rounded-3xl p-6 ${p.highlight ? "bg-ink text-paper" : "border border-line"}`}>
              <p className={`text-xs font-bold ${p.highlight ? "opacity-70" : "text-accent"}`}>{p.lead}</p>
              <div className="mt-1 flex items-baseline justify-between">
                <p className="text-xl font-black">{p.name}</p>
                <p className="text-lg font-black">{p.price === 0 ? "無料" : `${yen(p.price)}／月`}</p>
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                {p.items.map((i) => (
                  <li key={i} className="flex gap-2"><span className={p.highlight ? "text-accent3" : "text-accent"}>✓</span><span>{i}</span></li>
                ))}
              </ul>
              {p.highlight && <button className="mt-6 w-full rounded-full bg-paper py-3 text-sm font-bold text-ink" onClick={() => setSheet(true)}>Plus をはじめる</button>}
            </div>
          ))}
        </div>

        <h2 className="mt-10 text-lg font-black text-ink">ひとつずつ選べるもの</h2>
        <div className="mt-3 divide-y divide-line rounded-2xl border border-line">
          {OTHERS.map((o) => (
            <div key={o.t} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-sm font-bold text-ink">{o.t}</p>
                <p className="shrink-0 text-xs text-ink">{o.p}</p>
              </div>
              <p className="mt-0.5 text-xs leading-5 text-sub">{o.b}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 text-[11px] leading-5 text-note">価格はすべて仮です。月額は、1人あたりの計算費（話していない間の暮らしを含む）を実測してから決めます。愛着を課金に結びつける作り（会えなくなる、さびしがる）にはしません。</p>
      </div>

      <Sheet open={sheet} onClose={() => setSheet(false)}>
        <div className="flex items-center gap-2"><p className="text-lg font-black text-ink">Sotto Plus（見本）</p><Demo /></div>
        <p className="mt-3 text-sm leading-7 text-body">ここでアプリ内課金の画面が開く想定です。試作では、Plus の機能（暮らし、話しかけ、頼まれごと）はすでに誰でも使えます。</p>
        <button className="btn mt-6 w-full" onClick={() => setSheet(false)}>閉じる</button>
      </Sheet>
    </div>
  );
}
