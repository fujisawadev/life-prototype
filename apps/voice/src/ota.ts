import type { IncomingMessage, ServerResponse } from "node:http";
import { randomInt } from "node:crypto";
import { q } from "@cp/core";
import { latestFirmware } from "./firmware";

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const publicWsUrl = (req: IncomingMessage) => {
  // 音声エージェントの基盤（apps/agent）を試すときは、本体をそちらにつながせる
  if (process.env.AGENT_WS_URL) return process.env.AGENT_WS_URL;
  const host = process.env.PUBLIC_HOST || req.headers["x-forwarded-host"] || req.headers.host;
  const proto = process.env.PUBLIC_HOST || req.headers["x-forwarded-proto"] === "https" ? "wss" : "ws"; // 公開先は常に wss
  return `${proto}://${host}/xiaozhi/v1/`;
};

/**
 * 本体が起動するたびに呼ぶ OTA。
 * - まだひも付いていない本体には、6桁の番号（activation）を返す。本体の画面に番号が出る。
 * - Web で番号を入れると、キャラとひも付き、次から WebSocket の行き先だけを返す。
 */
export async function handleOta(req: IncomingMessage, res: ServerResponse, body: string) {
  const deviceId = String(req.headers["device-id"] ?? "").toLowerCase();
  if (!deviceId) return json(res, 400, { error: "Device-Id がありません" });
  let info: unknown = {};
  try {
    info = JSON.parse(body || "{}");
  } catch {
    /* noop */
  }
  const rows = await q<{ activated_at: string | null; activation_code: string | null }>(
    `insert into devices (id, info, last_seen_at) values ($1, $2, now())
     on conflict (id) do update set info = $2, last_seen_at = now()
     returning activated_at, activation_code`,
    [deviceId, JSON.stringify(info)],
  );
  const d = rows[0];
  const app = (info as { application?: { version?: string } }).application;
  const board = (info as { board?: { type?: string } }).board?.type;
  // 配っているファームが同じ基板向けなら、その版と場所を返す。本体は自分より新しければ書き換える
  const fw = latestFirmware(board);
  const firmware =
    fw
      ?{ version: fw.version, url: `https://${process.env.PUBLIC_HOST || req.headers["x-forwarded-host"] || req.headers.host}/firmware/${fw.file}` }
      : { version: app?.version ?? "0.0.0", url: "" };
  const out: Record<string, unknown> = {
    server_time: { timestamp: Date.now(), timezone_offset: 540 },
    firmware,
    websocket: { url: publicWsUrl(req), token: process.env.DEVICE_TOKEN || "prototype" },
  };
  if (!d.activated_at) {
    let code = d.activation_code;
    if (!code) {
      code = String(randomInt(100000, 1000000));
      await q(`update devices set activation_code = $2 where id = $1`, [deviceId, code]);
    }
    out.activation = {
      code,
      message: `アプリで ${code} を入れてください`,
      challenge: deviceId,
    };
  }
  return json(res, 200, out);
}

/** 本体が番号の確定を待つあいだ呼び続ける。ひも付いたら 200、まだなら 202。 */
export async function handleActivate(req: IncomingMessage, res: ServerResponse) {
  const deviceId = String(req.headers["device-id"] ?? "").toLowerCase();
  const rows = await q<{ activated_at: string | null }>(`select activated_at from devices where id = $1`, [deviceId]);
  if (rows[0]?.activated_at) return json(res, 200, { status: "ok" });
  return json(res, 202, { status: "waiting" });
}
