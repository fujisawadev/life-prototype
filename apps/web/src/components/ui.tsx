"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, type AppState } from "@/lib/client";

/** アプリ全体の状態（キャラ・設定・本体）。どの画面からも同じものを読む */
export function useAppState() {
  const [state, setState] = useState<AppState>();
  const reload = useCallback(() => api<AppState>("/api/state").then(setState), []);
  useEffect(() => {
    void reload();
  }, [reload]);
  // まだキャラがいない人は、はじめての流れへ
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (state && state.characters.length === 0 && !/^\/(onboarding|create)/.test(pathname)) router.replace("/onboarding");
  }, [state, pathname, router]);
  const active = state ? (state.characters.find((c) => c.id === state.settings.activeCharacterId) ?? state.characters[0]) : undefined;
  return { state, active, reload };
}

export function Demo({ children = "デモ" }: { children?: React.ReactNode }) {
  return <span className="demo">{children}</span>;
}

const Icon = {
  home: (
    <path d="M4 11.5 12 5l8 6.5V20a1 1 0 0 1-1 1h-4.5v-5.5h-5V21H5a1 1 0 0 1-1-1z" />
  ),
  talk: <path d="M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4h0A2.5 2.5 0 0 1 4 13.5z" />,
  explore: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4 4" />
    </>
  ),
  shop: <path d="M5 8h14l-1.2 11.1a1 1 0 0 1-1 .9H7.2a1 1 0 0 1-1-.9zM9 8V6.5a3 3 0 0 1 6 0V8" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
    </>
  ),
  me: (
    <>
      <circle cx="12" cy="8.5" r="3.5" />
      <path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
    </>
  ),
};

const TABS: Array<[string, string, keyof typeof Icon]> = [
  ["/home", "ホーム", "home"],
  ["/talk", "話す", "talk"],
  ["/shop", "ショップ", "shop"],
  ["/me", "設定", "settings"],
];

/** 話すタブの未読：キャラからの話しかけのうち、最後に話すタブを開いた時刻より新しいもの */
const TALK_SEEN_KEY = "sotto.talkSeenAt";
export function markTalkSeen() {
  try {
    localStorage.setItem(TALK_SEEN_KEY, new Date().toISOString());
  } catch {
    /* noop */
  }
}
function useTalkUnread(onTalk: boolean) {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (onTalk) {
      markTalkSeen();
      setN(0);
      return;
    }
    let stop = false;
    const check = async () => {
      try {
        const r = await api<{ messages: Array<{ role: string; source: string; created_at: string }> }>("/api/thread");
        // 初めて開いたときは、過去の話しかけを未読に数えない
        if (!localStorage.getItem(TALK_SEEN_KEY)) markTalkSeen();
        const seen = Date.parse(localStorage.getItem(TALK_SEEN_KEY) ?? "") || 0;
        const unread = r.messages.filter((m) => m.role === "assistant" && m.source === "haru" && Date.parse(m.created_at) > seen).length;
        if (!stop) setN(unread);
      } catch {
        /* noop */
      }
    };
    void check();
    const t = setInterval(check, 30000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [onTalk]);
  return n;
}

export function AppNav() {
  const path = usePathname();
  const unread = useTalkUnread(path.startsWith("/talk"));
  return (
    <nav className="sticky bottom-0 z-20 border-t border-black/5 bg-white/85 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl backdrop-saturate-150">
      <div className="mx-auto grid max-w-md grid-cols-4">
        {TABS.map(([href, label, icon]) => {
          const on =
            path === href ||
            path.startsWith(`${href}/`) ||
            (href === "/home" && (path.startsWith("/character") || path.startsWith("/life"))) ||
            (href === "/shop" && path.startsWith("/explore"));
          return (
            <Link key={href} href={href} className={`relative flex flex-col items-center gap-[3px] pb-2 pt-2.5 text-[10px] ${on ? "font-semibold text-ink" : "font-medium text-note"}`}>
              <svg viewBox="0 0 24 24" className="h-[26px] w-[26px]" fill={on && icon === "home" ? "currentColor" : "none"} stroke="currentColor" strokeWidth={on ? 2 : 1.7} strokeLinecap="round" strokeLinejoin="round">
                {Icon[icon]}
              </svg>
              {label}
              {href === "/talk" && unread > 0 && (
                <span className="absolute left-1/2 top-1 ml-[7px] flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-white bg-[#FF3B30] px-1 text-[10px] font-bold text-white">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function TopBar(props: { title?: string; back?: string; right?: React.ReactNode; big?: boolean }) {
  return (
    <header className="sticky top-0 z-10 bg-white/85 px-4 pb-3 pt-3 backdrop-blur-xl">
      <div className="flex min-h-8 items-center gap-3">
        {props.back && (
          <Link href={props.back} aria-label="もどる" className="-ml-1 flex h-8 w-8 items-center justify-center rounded-full hover:bg-paper2">
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="m15 5-7 7 7 7" /></svg>
          </Link>
        )}
        {props.title && !props.big && <p className="flex-1 text-[17px] font-semibold text-ink">{props.title}</p>}
        {(!props.title || props.big) && <span className="flex-1" />}
        {props.right}
      </div>
      {props.title && props.big && <h1 className="mt-1 text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">{props.title}</h1>}
    </header>
  );
}

/** 下から出る画面（購入の見本、詳細など） */
export function Sheet(props: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  if (!props.open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-[2px]" onClick={props.onClose}>
      <div className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[28px] bg-white px-5 pb-10 pt-3 shadow-[0_-8px_30px_rgba(0,0,0,0.12)]" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-5 h-[5px] w-9 rounded-full bg-[#d1d1d6]" />
        {props.children}
      </div>
    </div>
  );
}

export function SectionTitle(props: { title: string; sub?: string; href?: string; more?: string }) {
  return (
    <div className="mb-3 flex items-end justify-between gap-3">
      <div>
        <h2 className="text-[20px] font-bold tracking-[-0.01em] text-ink">{props.title}</h2>
        {props.sub && <p className="mt-0.5 text-xs text-sub">{props.sub}</p>}
      </div>
      {props.href && (
        <Link href={props.href} className="flex shrink-0 items-center gap-0.5 text-sm font-semibold text-ink">
          {props.more ?? "すべて見る"}
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
        </Link>
      )}
    </div>
  );
}

export function Avatar({ src, size = 40 }: { src?: string; size?: number }) {
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
  ) : (
    <div className="flex shrink-0 items-center justify-center rounded-full bg-white text-accent2" style={{ width: size, height: size }}>
      <svg viewBox="0 0 24 24" style={{ width: size * 0.5, height: size * 0.5 }} fill="currentColor"><circle cx="12" cy="8" r="4" /><path d="M4 20c0-4.4 3.6-7 8-7s8 2.6 8 7z" /></svg>
    </div>
  );
}

/** キャラの画像。テンプレートから来た子はその写真、それ以外は既定の写真 */
export function characterImage(preset?: string | null): string {
  const map: Record<string, string> = {
    haru: "/img/t_haru.jpg",
    mio: "/img/t_mio.jpg",
    ren: "/img/t_ren.jpg",
    kome: "/img/t_chef.jpg",
    asa: "/img/t_coach.jpg",
    pon: "/img/t_osaka.jpg",
  };
  return (preset && map[preset]) || "/img/shelf.jpg";
}
