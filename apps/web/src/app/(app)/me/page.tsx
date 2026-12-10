"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Row, Toggle } from "@/components/companion";
import { Avatar, Demo, characterImage, useAppState } from "@/components/ui";
import { api, type Settings } from "@/lib/client";

export default function Me() {
  const { state, active, reload } = useAppState();
  const router = useRouter();
  const [name, setName] = useState("");
  const [call, setCall] = useState("");
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!state) return;
    setName(state.user.name === "あなた" ? "" : state.user.name);
    setCall(state.user.call_name);
  }, [state]);
  if (!state || !active) return <p className="p-6 text-sm text-sub">読み込み中…</p>;
  const setS = async (patch: Partial<Settings>) => {
    await api("/api/settings", { method: "PUT", json: patch });
    void reload();
  };
  const devices = state.devices.filter((d) => d.activated_at);

  const chevron = (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0 text-accent3" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
  );
  const Head = ({ children }: { children: React.ReactNode }) => <h2 className="mb-2 px-1 text-[13px] font-semibold text-sub">{children}</h2>;
  const select = "appearance-none bg-transparent pr-1 text-right text-[15px] text-sub outline-none";

  return (
    <div className="space-y-8 px-4 pb-12 pt-6">
      <h1 className="px-1 text-[32px] font-bold leading-tight tracking-[-0.02em] text-ink">設定</h1>

      {/* あなた */}
      <section className="card flex items-center gap-4">
        <Avatar size={60} />
        <div className="flex-1 space-y-2">
          <input className="field !bg-white !py-2 text-[15px]" placeholder="お名前" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="field !bg-white !py-2 text-[15px]" placeholder="呼ばれたい名前（任意）" value={call} onChange={(e) => setCall(e.target.value)} />
          <button
            className="text-[15px] font-semibold text-ink"
            onClick={async () => {
              await api("/api/user", { method: "PUT", json: { name, call_name: call } });
              setSaved(true);
              setTimeout(() => setSaved(false), 1500);
              void reload();
            }}
          >
            {saved ? "保存しました" : "名前を保存"}
          </button>
        </div>
      </section>

      <section>
        <Head>プラン</Head>
        <div className="ios-group"><Link href="/plan" className="flex items-center gap-3 py-3.5">
          <div className="flex-1">
            <p className="flex items-center gap-2 text-[15px] text-ink">フリー <Demo>見本</Demo></p>
            <p className="mt-1 text-xs leading-5 text-note">試作では、すべての機能を使えます。Sotto Plus（月680円・仮）で、暮らしと話しかけが使える想定です。</p>
          </div>
          {chevron}
        </Link></div>
      </section>

      <section>
        <Head>キャラクター</Head>
        <div className="ios-group">
          {state.characters.map((c) => (
            <div key={c.id} className="flex items-center gap-3 py-2.5">
              <Link href={`/character/${c.id}`} className="flex flex-1 items-center gap-3">
                <Avatar src={characterImage(c.preset)} size={44} />
                <span className="flex-1">
                  <span className="block text-[15px] text-ink">{c.name}</span>
                  <span className="block text-xs text-note">話した日 {c.state.talkDays ?? 0}日</span>
                </span>
              </Link>
              {c.id === active.id ? (
                <span className="text-[13px] font-semibold text-ink">いまの子</span>
              ) : (
                <button className="chip !bg-white !py-1.5 text-[13px]" onClick={() => setS({ activeCharacterId: c.id })}>この子にする</button>
              )}
            </div>
          ))}
          <Link href="/create" className="flex items-center gap-3 py-3.5 text-[15px] font-medium text-ink">
            <span className="flex h-[44px] w-[44px] items-center justify-center rounded-full bg-white text-xl leading-none">＋</span>
            新しい子を迎える
          </Link>
        </div>
        <p className="mt-2 px-1 text-xs text-note">切り替えると、本体の話し相手も替わります</p>
      </section>

      <section>
        <Head>Sotto（本体）</Head>
        <div className="space-y-3">
          {devices.map((d) => (
            <div key={d.id} className="ios-group">
              <div className="flex items-center justify-between py-3">
                <span className="font-mont text-[13px] text-sub">{d.id}</span>
                <span className="flex items-center gap-1.5 text-[13px] text-sub">
                  <span className={`h-1.5 w-1.5 rounded-full ${d.online ? "bg-[#34C759]" : "bg-note"}`} />
                  {d.online ? "接続中" : `最後：${d.last_seen_at ? new Date(d.last_seen_at).toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "まだ"}`}
                </span>
              </div>
              <Row label="話し相手">
                <select
                  className={select}
                  value={d.character_id ?? ""}
                  onChange={async (e) => {
                    await api("/api/activate", { method: "PUT", json: { deviceId: d.id, characterId: e.target.value } });
                    void reload();
                  }}
                >
                  {state.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Row>
              <FirmwareRow device={d} latest={d.fw_board ? state.settings.firmwareLatest?.[d.fw_board] : undefined} reload={reload} />
            </div>
          ))}
          <div className="ios-group">
            <Link href="/activate" className="flex items-center justify-between py-3.5 text-[15px] text-ink">
              {devices.length ? "別の Sotto をつなぐ" : "Sotto をつなぐ"}
              {chevron}
            </Link>
          </div>
        </div>
      </section>

      <section>
        <Head>会話</Head>
        <div className="ios-group">
          <Toggle label="向こうから話しかける" hint="話したいことができたら、本体から声で話しかけてくる" on={state.settings.openingFromMemory} onChange={(v) => setS({ openingFromMemory: v })} />
          <Toggle label="話しかけだけに答える" hint="テレビの声やほかの人との会話には返事をしない（判定に少し時間がかかる）" on={state.settings.addresseeCheck} onChange={(v) => setS({ addresseeCheck: v })} />
          <Toggle label="セーフティーモード" hint="子どもが使うとき用。話さない話題を決め、引き止めない" on={state.settings.safetyMode} onChange={(v) => setS({ safetyMode: v })} />
          <Row label="名前を呼ぶ頻度">
            <select className={select} value={state.settings.nameCall} onChange={(e) => setS({ nameCall: e.target.value as Settings["nameCall"] })}>
              <option value="often">よく呼ぶ</option>
              <option value="sometimes">ときどき</option>
              <option value="rarely">めったに呼ばない</option>
            </select>
          </Row>
        </div>
        <p className="mt-2 px-1 text-xs text-note">試作のあいだ、この欄と開発者向けの設定は、使っている全員に効きます。</p>
      </section>

      <section>
        <Head>開発者向け（試作）</Head>
        <div className="ios-group">
          <Row label="会話のモデル" hint="Haiku は速くて安い">
            <select className={select} value={state.settings.model} onChange={(e) => setS({ model: e.target.value as Settings["model"] })}>
              <option value="claude-haiku-5-5">Haiku 5.5</option>
              <option value="claude-sonnet-5-5">Sonnet 5.5</option>
            </select>
          </Row>
          <Link href="/life/inside" className="flex items-center justify-between py-3.5 text-[15px] text-ink">
            {active.name}の頭の中（話したいこと・記録・内側の状態）
            {chevron}
          </Link>
          <Link href="/me/logs" className="flex items-center justify-between py-3.5 text-[15px] text-ink">
            返事の速さと費用の記録
            {chevron}
          </Link>
        </div>
      </section>

      <section>
        <Head>アカウント</Head>
        <div className="ios-group">
          <div className="flex items-center justify-between py-3.5 text-[15px]">
            <span className="text-ink">ID</span>
            <span className="text-sub">{state.user.login}</span>
          </div>
          <button
            className="block w-full py-3.5 text-left text-[15px] text-[#FF3B30]"
            onClick={async () => {
              await api("/api/auth/logout", { method: "POST" });
              router.replace("/login");
            }}
          >
            ログアウト
          </button>
        </div>
      </section>
    </div>
  );
}

/** 版を「2.6.1」のような数字の並びとして比べる */
function newer(a: string, b: string): boolean {
  const pa = a.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  }
  return false;
}

/** 本体のソフトウェア（ファーム）の版と、更新の導線 */
function FirmwareRow({
  device,
  latest,
  reload,
}: {
  device: { id: string; online: boolean; pending_command: string | null; fw_version: string | null };
  latest?: string;
  reload: () => Promise<unknown> | void;
}) {
  const [asked, setAsked] = useState(false);
  const current = device.fw_version;
  const hasUpdate = !!latest && !!current && newer(latest, current);
  const waiting = asked || device.pending_command === "reboot";
  return (
    <div className="py-3">
      <div className="flex items-center justify-between text-[15px]">
        <span className="text-ink">ソフトウェア</span>
        <span className="font-mont text-sub">{current ?? "不明"}</span>
      </div>
      {hasUpdate && (
        <div className="mt-2 rounded-2xl bg-white p-3">
          <p className="text-xs text-ink">新しいバージョン {latest} があります</p>
          <p className="mt-1 text-xs text-note">
            {device.online
              ? "更新中は本体の画面に進み具合が出ます。数分かかり、終わると自動で再起動します。"
              : "本体の電源を入れ直すと、自動で更新が始まります。"}
          </p>
          {device.online && (
            <button
              className="btn btn-ghost mt-2 w-full !py-2 text-sm"
              disabled={waiting}
              onClick={async () => {
                setAsked(true);
                await api("/api/device", { method: "POST", json: { deviceId: device.id, command: "reboot" } });
                void reload();
              }}
            >
              {waiting ? "本体に伝えました。画面を見ていてください" : "今すぐ更新"}
            </button>
          )}
        </div>
      )}
      {!hasUpdate && current && latest && <p className="mt-1 text-xs text-note">最新です</p>}
    </div>
  );
}
