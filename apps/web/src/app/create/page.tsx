"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Create } from "@/components/Create";
import { TopBar, useAppState } from "@/components/ui";

function Inner() {
  const router = useRouter();
  const mode = useSearchParams().get("mode");
  const { state } = useAppState();
  if (!state) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col bg-white">
      <TopBar back="/explore" />
      <div className="flex flex-1 flex-col px-6 pb-8">
        <Create state={state} initial={mode === "describe" ? "describe" : mode === "scratch" ? "scratch" : undefined} onDone={() => router.push("/home")} />
      </div>
    </main>
  );
}

export default function CreatePage() {
  return (
    <Suspense>
      <Inner />
    </Suspense>
  );
}
