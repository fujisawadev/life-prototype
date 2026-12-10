"use client";

import Link from "next/link";
import { Demo } from "@/components/ui";
import { yen, type Template } from "@/lib/catalog";

export function TemplateCard({ t, wide }: { t: Template; wide?: boolean }) {
  return (
    <Link href={`/explore/${t.id}`} className={`block ${wide ? "w-44 shrink-0" : ""}`}>
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={t.image} alt="" className="aspect-square w-full rounded-[20px] bg-paper2 object-cover" />
        {t.category === "official" && <span className="absolute left-2 top-2 rounded-full bg-white/95 px-2 py-0.5 text-[10px] font-bold text-ink">公式</span>}
        {t.demo && <span className="absolute right-2 top-2"><Demo /></span>}
      </div>
      <div className="mt-2 flex items-start justify-between gap-2">
        <p className="text-sm font-bold text-ink">{t.name}</p>
        {t.rating > 0 && <p className="shrink-0 text-xs text-ink">★ {t.rating.toFixed(1)}</p>}
      </div>
      <p className="line-clamp-2 text-xs leading-5 text-sub">{t.tagline}</p>
      <p className="mt-1 text-xs font-bold text-ink">{t.inPlan ? "Plus で使える" : yen(t.price)}</p>
    </Link>
  );
}

