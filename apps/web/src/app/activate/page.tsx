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
      setStep(4);
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "うまくいきませんでした");
    }
  };

  const steps = [
    {
      title: "Sotto を組み立てる（試作機）",
      body: "画面のある小さな本体（AtomS3R）を、スピーカーの台（Echo Base）の上に重ねて差し込みます。",
      ph: "AtomS3R を Echo Base に重ねる手元の写真",
    },
    {
      title: "電源を入れる",
      body: "台（Echo Base）側の USB-C に電源をつなぎます。画面に Wi-Fi の設定の案内が出たら次へ。出ないときは、起動している間に画面（ボタン）を1回押して離します。それでも出なければ、1分ほど待つと設定の案内に切り替わります。",
      ph: "台の USB-C に電源をつないだ写真",
    },
    {
      title: "Wi-Fi につなぐ",
      body: "",
      ph: "",
    },
    {
      title: "番号を入れる",
      body: "Sotto の画面に6桁の番号が出て、声でも読み上げます。その番号を入れてください。",
      ph: "",
    },
  ];

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col px-6 py-8">
      <div className="mb-6 flex items-center justify-between">
        <span className="font-mont text-base font-bold tracking-[0.2em] text-ink">SOTTO</span>
        <Link href="/home" className="text-[13px] font-semibold text-ink">本体なしで試す</Link>
      </div>
      <h1 className="text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">{step < 4 ? `Sotto と${name}をつなぐ` : "つながりました"}</h1>

      {step < 4 && (
        <>
          <div className="mt-6 flex gap-2">
            {steps.map((s, i) => (
              <div key={s.title} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-ink" : "bg-paper2"}`} />
            ))}
          </div>
          <p className="mt-6 text-[13px] font-medium text-sub">ステップ {step + 1} / {steps.length}</p>
          <h2 className="mt-1 text-[22px] font-bold tracking-[-0.01em] text-ink">{steps[step].title}</h2>

          {step <= 1 && (
            <>
              <p className="mt-3 text-sm leading-7">{steps[step].body}</p>
              <div className="ph mt-5 aspect-[4/3]">写真：{steps[step].ph}</div>
            </>
          )}

          {step === 2 && (
            <div className="mt-3 space-y-4 text-sm leading-7">
              <ol className="list-decimal space-y-2 pl-5">
                <li>スマホの Wi-Fi 設定で、<b className="text-ink">「Xiaozhi-」</b>で始まるネットワークにつなぎます。</li>
                <li>設定ページが自動で開きます。開かないときは <b className="text-ink">http://192.168.4.1</b> を開きます。</li>
                <li>上のタブの<b className="text-ink">「詳細設定」</b>を押し、<b className="text-ink">「OTA」</b>を開きます。</li>
                <li><b className="text-ink">「カスタムOTA URL」</b>に下のアドレスを貼り、<b className="text-ink">「保存」</b>を押します。</li>
                <li>上のタブの<b className="text-ink">「Wi-Fi設定」</b>に戻り、家の Wi-Fi（<b className="text-ink">2.4GHz</b>）を選んで接続します。</li>
              </ol>
              <p className="rounded-2xl bg-paper2 px-4 py-3 text-xs leading-5 text-ink">アドレスの保存は、Wi-Fi の接続より先に。接続するとすぐ再起動します。</p>
              <div className="card flex items-center gap-2 !p-3">
                <code className="flex-1 break-all text-xs text-ink">{ota}</code>
                <button className="chip !bg-white !py-1 text-xs" onClick={async () => { await navigator.clipboard.writeText(ota); setCopied(true); }}>{copied ? "コピー済み" : "コピー"}</button>
              </div>
              <p className="text-xs text-note">試作では、本体のファーム（小智 AI）の設定画面を使います。製品版では、このアプリから直接つなぎます。</p>
            </div>
          )}

          {step === 3 && (
            <div className="mt-3">
              <p className="text-sm leading-7">{steps[3].body}</p>
              <input className="field mt-5 text-center font-mont text-3xl tracking-[0.4em]" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} placeholder="000000" />
              {msg && <p className="mt-3 text-sm text-[#FF3B30]">{msg}</p>}
            </div>
          )}

          <div className="mt-auto flex gap-3 pt-10">
            {step > 0 && <button className="btn btn-ghost" onClick={() => setStep(step - 1)}>もどる</button>}
            {step < 3 ? (
              <button className="btn flex-1" onClick={() => setStep(step + 1)}>できた</button>
            ) : (
              <button className="btn flex-1" disabled={code.length !== 6} onClick={submit}>つなぐ</button>
            )}
          </div>
        </>
      )}

      {step === 4 && (
        <div className="flex flex-1 flex-col">
          <p className="mt-3 text-sm leading-7">Sotto のボタンを押して、{name}に話しかけてみてください。最初のひと言は、{name}から話しかけてきます。</p>
          <div className="ph mt-6 aspect-square">写真：棚の子が「はじめまして」と話している</div>
          <button className="btn mt-auto w-full" onClick={() => router.push("/home")}>ホームへ</button>
        </div>
      )}
    </main>
  );
}
