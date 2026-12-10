"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Demo, Sheet, useAppState } from "@/components/ui";
import { api, previewVoice, type Profile } from "@/lib/client";
import { TEMPLATES, yen } from "@/lib/catalog";

const ROLE: Record<string, string> = { friend: "友だち", partner: "相棒", family: "家族", lover: "恋人", mentor: "先輩・師匠", listener: "聞き役" };

export default function TemplateDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { state } = useAppState();
  const [buy, setBuy] = useState(false);
  const [busy, setBusy] = useState(false);
  const t = TEMPLATES.find((x) => x.id === id);
  if (!t) return <p className="p-6 text-sm text-sub">見つかりませんでした</p>;
  const profile: Profile | undefined = t.profile ?? state?.presets.find((p) => p.id === t.presetId)?.profile;
  const usable = !!profile && !t.demo && (t.price === 0 || t.inPlan);

  const adopt = async () => {
    if (!profile) return;
    setBusy(true);
    await api("/api/characters", { method: "POST", json: { preset: t.presetId ?? t.id, profile } });
    router.push("/home");
  };

  return (
    <div className="pb-32">
      <div className="relative">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={t.image} alt="" className="aspect-square w-full object-cover" />
        <Link href="/explore" aria-label="もどる" className="absolute left-4 top-4 flex h-11 w-11 items-center justify-center rounded-full border border-white/30 bg-black/30 text-white backdrop-blur-md">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="m15 5-7 7 7 7" /></svg>
        </Link>
      </div>
      <div className="relative -mt-7 rounded-t-[28px] bg-white px-4 pt-6">
        <div className="flex items-center gap-2">
          {t.category === "official" && <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold text-white">公式</span>}
          {t.demo && <Demo />}
        </div>
        <h1 className="mt-2 text-[28px] font-bold leading-tight tracking-[-0.01em] text-ink">{t.name}</h1>
        <p className="mt-1 text-[15px] text-body">{t.tagline}</p>
        <p className="mt-2 text-xs text-sub">
          {t.rating > 0 && <>★ {t.rating.toFixed(1)}・</>}
          {t.uses > 0 && <>{t.uses.toLocaleString("ja-JP")}人が迎えた・</>}
          つくった人：{t.creator}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {t.tags.map((g) => <span key={g} className="rounded-full bg-paper2 px-3 py-1 text-xs text-body">{g}</span>)}
        </div>

        {profile ? (
          <div className="mt-8 space-y-6">
            <div>
              <h2 className="text-[20px] font-bold tracking-[-0.01em] text-ink">どんな子？</h2>
              <p className="mt-2 text-[15px] leading-7 text-body">{profile.identity.background}。{profile.personality.notes}</p>
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-[18px] bg-paper2 p-3"><p className="text-[10px] text-sub">関係</p><p className="mt-1 text-sm font-bold text-ink">{ROLE[profile.relationship.role]}</p></div>
              <div className="rounded-[18px] bg-paper2 p-3"><p className="text-[10px] text-sub">一人称</p><p className="mt-1 text-sm font-bold text-ink">{profile.speech.firstPerson}</p></div>
              <div className="rounded-[18px] bg-paper2 p-3"><p className="text-[10px] text-sub">話し方</p><p className="mt-1 text-sm font-bold text-ink">{profile.speech.dialect || (profile.speech.politeness === "polite" ? "ていねい" : "くだけた")}</p></div>
            </div>
            <div>
              <h2 className="text-[20px] font-bold tracking-[-0.01em] text-ink">こんなふうに話す</h2>
              <div className="mt-3 space-y-2">
                {profile.speech.samples.map((s) => (
                  <button key={s} className="flex w-full items-start gap-3 rounded-[20px] bg-paper2 px-4 py-3 text-left" onClick={() => void previewVoice(profile.voice, s)}>
                    <span className="text-xs text-accent">▶</span>
                    <span className="flex-1 text-sm text-ink">「{s}」</span>
                  </button>
                ))}
              </div>
            </div>
            <p className="text-xs leading-5 text-note">迎えたあとも、名前・性格・話し方・声は自由に変えられます。この子の暮らしと記憶は、あなたとの間で育ちます。</p>
          </div>
        ) : (
          <div className="mt-8 rounded-[22px] bg-paper2 p-5 text-sm leading-7 text-body">
            {t.category === "official"
              ? "作品の会社と組んで、公式のキャラクターの性格と、本人の許諾を得た声で届ける枠です。ここに並ぶのは正式な許諾があるものだけで、利用者が作った「似せたキャラ」は公開できません。"
              : "クリエイターが作ったテンプレートの見本です。"}
          </div>
        )}
      </div>

      <div className="fixed inset-x-0 bottom-[61px] z-20 mx-auto flex max-w-md items-center gap-4 border-t border-line/70 bg-white/85 px-4 py-3 backdrop-blur-xl">
        <div className="flex-1">
          <p className="text-base font-bold text-ink">{t.inPlan ? "Plus で使える" : yen(t.price)}</p>
          <p className="text-[10px] text-note">{t.price > 0 ? "買い切り（仮）" : "価格は仮"}</p>
        </div>
        {usable ? (
          <button className="btn" disabled={busy} onClick={adopt}>{busy ? "迎えています…" : `${t.name}を迎える`}</button>
        ) : (
          <button className="btn" onClick={() => setBuy(true)}>{t.price > 0 ? "購入する" : "迎える"}</button>
        )}
      </div>

      <Sheet open={buy} onClose={() => setBuy(false)}>
        <div className="flex items-center gap-2"><p className="text-lg font-bold text-ink">購入（見本）</p><Demo /></div>
        <p className="mt-3 text-sm leading-7 text-body">
          ここで {t.name}（{yen(t.price)}）を買う流れになります。支払いはアプリ内課金で、迎えた子はアカウントに残り、本体を替えても続きます。
          {t.category === "official" && "公式コラボは、売上の一部が作品の会社に入ります。"}
        </p>
        <button className="btn mt-6 w-full" onClick={() => setBuy(false)}>閉じる</button>
      </Sheet>
    </div>
  );
}
