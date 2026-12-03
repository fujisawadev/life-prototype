"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** 登録（見た目だけ。押すと次へ進む） */
export default function Signup() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 py-10">
      <Link href="/" className="font-mont text-lg font-black tracking-[0.2em] text-ink">SOTTO</Link>
      <p className="label mt-10">SIGN UP</p>
      <h1 className="mt-2 text-2xl font-black text-ink">アカウントを作る</h1>
      <p className="mt-2 text-sm text-sub">記憶と設定は、このアカウントに保存されます。本体やアクセサリを替えても、相手は続きます。</p>
      <form
        className="mt-8 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          router.push("/onboarding");
        }}
      >
        <button type="button" className="btn btn-ghost w-full" onClick={() => router.push("/onboarding")}>Apple でつづける</button>
        <button type="button" className="btn btn-ghost w-full" onClick={() => router.push("/onboarding")}>Google でつづける</button>
        <div className="flex items-center gap-3 py-2 text-xs text-note"><span className="h-px flex-1 bg-line" />または<span className="h-px flex-1 bg-line" /></div>
        <input className="field" type="email" placeholder="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input className="field" type="password" placeholder="パスワード（8文字以上）" />
        <label className="flex items-start gap-2 text-xs text-sub">
          <input type="checkbox" defaultChecked className="mt-0.5" />
          利用規約とプライバシーポリシーに同意します（試作のため、実際の登録は行いません）
        </label>
        <button className="btn w-full">登録してはじめる</button>
      </form>
      <p className="mt-6 text-center text-sm text-sub">
        アカウントをお持ちの方は <Link href="/home" className="underline">ログイン</Link>
      </p>
    </main>
  );
}
