"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";

/** ログインと登録（社内試用。サーバーに TEAM_PASSCODE があるときだけ、登録に合言葉が要る） */
export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";
  const [needPass, setNeedPass] = useState(false);
  useEffect(() => {
    if (signup) void api<{ passcode: boolean }>("/api/auth/signup").then((r) => setNeedPass(r.passcode)).catch(() => {});
  }, [signup]);

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 py-10">
      <Link href="/" className="font-mont text-lg font-bold tracking-[0.2em] text-ink">SOTTO</Link>
      <h1 className="mt-14 text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">{signup ? "アカウントを作る" : "ログイン"}</h1>
      <p className="mt-2 text-[15px] leading-7 text-sub">
        {signup
          ? needPass
            ? "記憶と設定は、このアカウントに保存されます。いまは社内の試用だけなので、チームの合言葉が要ります。"
            : "記憶と設定は、このアカウントに保存されます。"
          : "登録した ID とパスワードを入れてください。"}
      </p>
      <form
        className="mt-10 space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError("");
          try {
            const r = await api<{ hasCharacter: boolean }>(signup ? "/api/auth/signup" : "/api/auth/login", {
              method: "POST",
              json: signup ? { login, password, passcode } : { login, password },
            });
            const next = new URLSearchParams(window.location.search).get("next");
            router.replace(!r.hasCharacter ? "/onboarding" : next && next.startsWith("/") ? next : "/home");
          } catch (err) {
            setError(err instanceof Error ? err.message : "うまくいきませんでした");
            setBusy(false);
          }
        }}
      >
        <label className="block">
          <span className="mb-1.5 block px-1 text-[13px] font-semibold text-sub">ID</span>
          <input className="field" autoCapitalize="none" autoComplete="username" value={login} onChange={(e) => setLogin(e.target.value)} placeholder="例：yano（半角英数字）" />
        </label>
        <label className="block">
          <span className="mb-1.5 block px-1 text-[13px] font-semibold text-sub">パスワード</span>
          <input className="field" type="password" autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={signup ? "8文字以上" : ""} />
        </label>
        {signup && needPass && (
          <label className="block">
            <span className="mb-1.5 block px-1 text-[13px] font-semibold text-sub">チームの合言葉</span>
            <input className="field" type="password" value={passcode} onChange={(e) => setPasscode(e.target.value)} />
          </label>
        )}
        {error && <p className="text-sm text-[#FF3B30]">{error}</p>}
        <button className="btn w-full" disabled={busy || !login || !password || (signup && needPass && !passcode)}>
          {busy ? "少し待ってください" : signup ? "登録してはじめる" : "ログイン"}
        </button>
      </form>
      <p className="mt-6 text-center text-sm text-sub">
        {signup ? (
          <>アカウントをお持ちの方は <Link href="/login" className="font-semibold text-ink">ログイン</Link></>
        ) : (
          <>はじめての方は <Link href="/signup" className="font-semibold text-ink">アカウントを作る</Link></>
        )}
      </p>
    </main>
  );
}
