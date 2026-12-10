"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Row, Toggle } from "@/components/companion";
import { Avatar, Demo, SectionTitle, characterImage, useAppState } from "@/components/ui";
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

  return (
    <div className="space-y-10 px-5 pb-12 pt-5">
      <header>
        <p className="eyebrow">MY PAGE</p>
        <h1 className="h-display mt-1 text-[28px]">マイページ</h1>
      </header>

      <section>
        <div className="flex items-center gap-4">
          <Avatar size={56} />
          <div className="flex-1 space-y-2">
            <input className="field !py-2 text-sm" placeholder="お名前" value={name} onChange={(e) => setName(e.target.value)} />
            <input className="field !py-2 text-sm" placeholder="呼ばれたい名前（任意）" value={call} onChange={(e) => setCall(e.target.value)} />
          </div>
        </div>
        <button
          className="chip mt-3"
          onClick={async () => {
            await api("/api/user", { method: "PUT", json: { name, call_name: call } });
            setSaved(true);
            setTimeout(() => setSaved(false), 1500);
            void reload();
          }}
        >
          {saved ? "保存しました" : "名前を保存"}
        </button>
      </section>

      <section>
        <SectionTitle title="プラン" />
        <Link href="/plan" className="flex items-center gap-4 rounded-2xl border border-line p-4">
          <div className="flex-1">
            <p className="text-sm font-bold text-ink">フリー <Demo>見本</Demo></p>
            <p className="mt-1 text-xs leading-5 text-sub">試作では、すべての機能を使えます。Sotto Plus（月680円・仮）で、暮らしと話しかけが使える想定です。</p>
          </div>
          <span className="text-note">›</span>
        </Link>
      </section>

      <section>
        <SectionTitle title="キャラクター" sub="話す相手を切り替えると、本体の相手も替わります" />
        <div className="space-y-3">
          {state.characters.map((c) => (
            <div key={c.id} className="flex items-center gap-3">
              <Avatar src={characterImage(c.preset)} size={48} />
              <Link href={`/character/${c.id}`} className="flex-1">
                <p className="text-sm font-bold text-ink">{c.name}</p>
                <p className="text-xs text-sub">話した日 {c.state.talkDays ?? 0}日</p>
              </Link>
              {c.id === active.id ? (
                <span className="rounded-full bg-ink px-3 py-1 text-[11px] font-bold text-paper">話し中</span>
              ) : (
                <button className="chip !py-1 text-xs" onClick={() => setS({ activeCharacterId: c.id })}>この子と話す</button>
              )}
            </div>
          ))}
        </div>
        <Link href="/create" className="btn btn-ghost mt-4 w-full">＋ 新しい子を迎える</Link>
      </section>

      <section>
        <SectionTitle title="Sotto（本体）" />
        {devices.length === 0 && <p className="text-sm text-sub">まだつないでいません。</p>}
        <div className="space-y-3">
          {devices.map((d) => (
            <div key={d.id} className="rounded-2xl border border-line p-4 text-sm">
              <p className="font-mont text-xs text-accent">{d.id}</p>
              <div className="mt-2 flex items-center justify-between">
                <span className="text-ink">話し相手</span>
                <select
                  className="field !w-auto !py-1.5 text-sm"
                  value={d.character_id ?? ""}
                  onChange={async (e) => {
                    await api("/api/activate", { method: "PUT", json: { deviceId: d.id, characterId: e.target.value } });
                    void reload();
                  }}
                >
                  {state.characters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <p className="mt-1 text-xs text-note">
                {d.online ? "つながっています" : `最後につながった：${d.last_seen_at ? new Date(d.last_seen_at).toLocaleString("ja-JP") : "まだ"}`}
              </p>
              <FirmwareRow device={d} latest={d.fw_board ? state.settings.firmwareLatest?.[d.fw_board] : undefined} reload={reload} />
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <Link href="/activate" className="chip">Sotto をつなぐ</Link>
          <Link href="/shop" className="chip">ショップ</Link>
        </div>
      </section>

      <section className="space-y-5">
        <SectionTitle title="会話の設定" />
        <p className="text-xs text-note">試作のあいだ、この欄と開発者向けの設定は、使っている全員に効きます。</p>
        <Toggle label="向こうから話しかける" hint="話したいことができたら、本体から声で話しかけてくる" on={state.settings.openingFromMemory} onChange={(v) => setS({ openingFromMemory: v })} />
        <Toggle label="話しかけだけに答える" hint="テレビの声やほかの人との会話には返事をしない（判定に少し時間がかかる）" on={state.settings.addresseeCheck} onChange={(v) => setS({ addresseeCheck: v })} />
        <Toggle label="セーフティーモード" hint="子どもが使うとき用。話さない話題を決め、引き止めない" on={state.settings.safetyMode} onChange={(v) => setS({ safetyMode: v })} />
        <Row label="名前を呼ぶ頻度">
          <select className="field !w-auto !py-2 text-sm" value={state.settings.nameCall} onChange={(e) => setS({ nameCall: e.target.value as Settings["nameCall"] })}>
            <option value="often">よく呼ぶ</option>
            <option value="sometimes">ときどき</option>
            <option value="rarely">めったに呼ばない</option>
          </select>
        </Row>
      </section>

      <section className="space-y-4 rounded-2xl bg-paper2 p-5">
        <p className="text-xs font-bold text-sub">開発者向け（試作）</p>
        <Row label="会話のモデル" hint="Haiku は速くて安い">
          <select className="field !w-auto !py-2 text-sm" value={state.settings.model} onChange={(e) => setS({ model: e.target.value as Settings["model"] })}>
            <option value="claude-haiku-5-5">Claude Haiku 5.5</option>
            <option value="claude-sonnet-5-5">Claude Sonnet 5.5</option>
          </select>
        </Row>
        <Link href="/me/logs" className="block text-sm text-ink underline underline-offset-4">返事の速さと費用の記録</Link>
      </section>

      <section className="flex items-center justify-between text-sm">
        <span className="text-sub">ID：{state.user.login}</span>
        <button
          className="chip"
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST" });
            router.replace("/login");
          }}
        >
          ログアウト
        </button>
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
    <div className="mt-3 border-t border-line pt-3">
      <div className="flex items-center justify-between">
        <span className="text-ink">ソフトウェア</span>
        <span className="font-mont text-xs text-sub">{current ?? "不明"}</span>
      </div>
      {hasUpdate && (
        <div className="mt-2 rounded-xl bg-paper2 p-3">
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
