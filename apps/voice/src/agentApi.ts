import type { IncomingMessage, ServerResponse } from "node:http";
import { endSession, getSettings, liveVoiceContext, q, recordTurn, startSession } from "@cp/core";

/**
 * 音声エージェントの基盤（apps/agent、Pipecat）のための窓口。
 * 基盤は会話の制御（話し終わりの判定、割り込み、声の流し方）を受け持ち、
 * その子の中身（人格・記憶・暮らし）と会話の記録は、これまでどおりこちらが持つ。
 * AGENT_TOKEN を知っている相手だけが使える。
 */
const SESSION_IDLE_MS = 5 * 60 * 1000;
const sessions = new Map<string, { id: number; characterId: string; timer?: NodeJS.Timeout }>();

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

async function characterOf(deviceId: string): Promise<string> {
  const rows = await q<{ character_id: string | null }>(`select character_id from devices where id = $1`, [deviceId]);
  return rows[0]?.character_id || (await getSettings()).activeCharacterId;
}

const close = (deviceId: string) => {
  const s = sessions.get(deviceId);
  if (!s) return;
  clearTimeout(s.timer);
  sessions.delete(deviceId);
  endSession(s.id).catch((e) => console.error("endSession", e));
};

/** 会話のまとまり：最後のやりとりから5分たったら区切って、あらすじ・記憶・日記を作る */
async function ensure(deviceId: string) {
  let s = sessions.get(deviceId);
  if (!s) {
    const characterId = await characterOf(deviceId);
    s = { id: await startSession(characterId, "device"), characterId };
    sessions.set(deviceId, s);
  }
  clearTimeout(s.timer);
  s.timer = setTimeout(() => close(deviceId), SESSION_IDLE_MS);
  return s;
}

export async function handleAgentApi(req: IncomingMessage, res: ServerResponse, url: URL, body: string): Promise<void> {
  const token = process.env.AGENT_TOKEN;
  if (!token || req.headers["x-agent-token"] !== token) return json(res, 403, { error: "forbidden" });
  const data = body ? (JSON.parse(body) as { device?: string; role?: string; text?: string }) : {};
  const deviceId = String(url.searchParams.get("device") ?? data.device ?? "").toLowerCase();
  if (!deviceId) return json(res, 400, { error: "device がありません" });

  if (url.pathname === "/internal/context" && req.method === "GET") {
    const s = await ensure(deviceId);
    const ctx = await liveVoiceContext(s.id, s.characterId);
    await q(`update devices set last_seen_at = now(), online = true where id = $1`, [deviceId]);
    return json(res, 200, { characterId: s.characterId, ...ctx });
  }
  if (url.pathname === "/internal/turn" && req.method === "POST") {
    const s = await ensure(deviceId);
    if (data.text && (data.role === "user" || data.role === "assistant")) recordTurn(s.id, data.role, data.text);
    return json(res, 200, { ok: true });
  }
  if (url.pathname === "/internal/end" && req.method === "POST") {
    close(deviceId);
    await q(`update devices set online = false where id = $1`, [deviceId]);
    return json(res, 200, { ok: true });
  }
  return json(res, 404, { error: "not found" });
}
