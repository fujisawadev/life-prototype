"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, voiceWsUrl, type AppState } from "@/lib/client";

const otaUrlFrom = (ws: string) =>
  ws.replace(/^ws(s?):\/\//, "http$1://").replace(/\/browser\/?$/, "/xiaozhi/ota/");

export default function Activate() {
  const router = useRouter();
  const [state, setState] = useState<AppState>();
  const [step, setStep] = useState(0);
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api<AppState>("/api/state").then(setState);
  }, []);

  const ota = otaUrlFrom(voiceWsUrl(state?.voiceWs));
  const active = state?.characters.find((c) => c.id === state.settings.activeCharacterId);
  const name = active?.name ?? "あなたの子";

  const submit = async () => {
    setMsg("");
    try {
      await api("/api/activate", { method: "POST", json: { code } });
      setStep(DONE);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "うまくいきませんでした");
    }
  };

  const steps = [
    {
      title: "電源を入れる",
      body: "Sotto に電源をつなぎます（電池が入っているときは、電源を入れます）。はじめて起動すると、Wi-Fi の設定に入ったことを声で知らせます。",
    },
    { title: "Wi-Fi につなぐ", body: "" },
    {
      title: "番号を入れる",
      body: "Wi-Fi につながると、Sotto が6桁の番号を声で読み上げます。その番号を入れてください。",
    },
  ];
  const DONE = steps.length;

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 py-8">
      <div className="mb-6 flex items-center justify-between">
        <span className="font-mont text-base font-bold tracking-[0.2em] text-ink">SOTTO</span>
        <Link href="/home" className="text-[13px] font-semibold text-ink">本体なしで試す</Link>
      </div>
      <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">{step < DONE ? `Sotto と${name}をつなぐ` : "つながりました"}</h1>

      {step < DONE && (
        <>
          <div className="mt-6 flex gap-2">
            {steps.map((s, i) => (
              <div key={s.title} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-ink" : "bg-paper2"}`} />
            ))}
          </div>
          <p className="mt-6 text-[13px] font-medium text-sub">ステップ {step + 1} / {steps.length}</p>
          <h2 className="mt-1 text-[22px] font-bold tracking-[-0.01em] text-ink">{steps[step].title}</h2>

          {step === 0 && <p className="mt-3 text-sm leading-7">{steps[0].body}</p>}

          {step === 1 && (
            <div className="mt-3 space-y-4 text-sm leading-7">
              <ol className="list-decimal space-y-2 pl-5">
                <li>スマホの Wi-Fi 設定で、<b className="text-ink">「Xiaozhi-」</b>で始まるネットワークにつなぎます。</li>
                <li>設定ページが自動で開きます。開かないときは <b className="text-ink">http://192.168.4.1</b> を開きます。</li>
                <li>家の Wi-Fi（<b className="text-ink">2.4GHz</b>）を選び、パスワードを入れて接続します。Sotto はすぐに再起動します。</li>
              </ol>
              <p className="rounded-2xl bg-paper2 px-4 py-3 text-xs leading-5 text-ink">5GHz の Wi-Fi にはつながりません。2.4GHz と 5GHz で名前が分かれているときは、2.4GHz のほうを選びます。</p>
              <details className="text-xs leading-5 text-sub">
                <summary className="cursor-pointer font-semibold text-ink">番号が読み上げられないとき</summary>
                <p className="mt-2">ほかのサーバー向けのファームが入っているかもしれません。設定ページの「詳細設定」→「OTA」の「カスタムOTA URL」に下のアドレスを貼って保存し、もう一度 Wi-Fi を選んで接続します。</p>
                <div className="card mt-2 flex items-center gap-2 !p-3">
                  <code className="flex-1 break-all text-xs text-ink">{ota}</code>
                  <button className="chip !bg-white !py-1 text-xs" onClick={async () => { await navigator.clipboard.writeText(ota); setCopied(true); }}>{copied ? "コピー済み" : "コピー"}</button>
                </div>
              </details>
              <p className="text-xs text-note">試作では、本体のファーム（小智 AI）の設定ページを使います。製品版では、このアプリから直接つなぎます。</p>
            </div>
          )}

          {step === 2 && (
            <div className="mt-3">
              <p className="text-sm leading-7">{steps[2].body}</p>
              <p className="mt-1 text-xs leading-5 text-note">聞き逃したときは、電源を入れ直すと、もう一度読み上げます。</p>
              <input className="field mt-5 text-center font-mont text-3xl tracking-[0.4em]" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="000000" />
              {msg && <p className="mt-3 text-sm text-[#FF3B30]">{msg}</p>}
            </div>
          )}

          <div className="mt-auto flex gap-3 pt-10">
            {step > 0 && <button className="btn btn-ghost" onClick={() => setStep(step - 1)}>もどる</button>}
            {step < 2 ? (
              <button className="btn flex-1" onClick={() => setStep(step + 1)}>できた</button>
            ) : (
              <button className="btn flex-1" disabled={code.length !== 6} onClick={submit}>つなぐ</button>
            )}
          </div>
        </>
      )}

      {step === DONE && (
        <div className="flex flex-1 flex-col">
          <p className="mt-3 text-sm leading-7">Sotto に向かって、{name}に話しかけてみてください。ボタンを押さなくても、声がすると聞き始めます。少しすると、{name}のほうから話しかけてくることもあります。</p>
          <button className="btn mt-auto w-full" onClick={() => router.push("/home")}>ホームへ</button>
        </div>
      )}
    </main>
  );
}
