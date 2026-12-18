import WS from "ws";
import type WebSocket from "ws";
import type { IncomingMessage } from "node:http";
import OpusScript from "opusscript";
import { endSession, getSettings, liveVoiceContext, q, recordTurn, startSession } from "@cp/core";
import { connectedDevices, type DeviceHandle } from "./device";

/**
 * 本体を、聞きながら話す音声モデル（OpenAI GPT-Live）につなぐ中継。試し用。
 * VOICE_ENGINE=gpt-live と OPENAI_API_KEY があるときだけ使う。
 *
 * つなぐ方式（STT→LLM→TTS、device.ts）との違い：
 * - 話す・待つ・相づち・遮られたら止まる、をモデル自身が決める。サーバーは音を運ぶだけ
 * - モデルの音は、黙っている間も含めて途切れずに届く。音の大きさで「話している」を見分けて、本体に知らせる
 * - 本体は「話しながら聞く」ファーム（エコー除去つき、2.6.3〜）が前提
 * 費用は、つないでいる時間で決まる。そのため、だれも話さない時間が続いたら切る。
 */
export const liveEngine = () => process.env.VOICE_ENGINE === "gpt-live" && !!process.env.OPENAI_API_KEY;

const RATE = 24000;
const FRAME_MS = 60;
const FRAME_SAMPLES = (RATE * FRAME_MS) / 1000;
const FRAME_BYTES = FRAME_SAMPLES * 2;
/** これより大きい音を「話している」とみなす（黙っている間は 0〜30、話すと 300 以上） */
const LOUD = 150;
/** 話し終わりとみなす、静かな時間 */
const QUIET_END_MS = 700;
/** だれも話さない時間がこれを超えたら、音声モデルとの接続を切って本体を待機に戻す */
const IDLE_CLOSE_MS = Number(process.env.LIVE_IDLE_MS ?? 30000);

const level = (pcm: Buffer) => {
  let e = 0;
  for (let i = 0; i + 1 < pcm.length; i += 2) e += Math.abs(pcm.readInt16LE(i));
  return pcm.length ? e / (pcm.length / 2) : 0;
};

export function handleDeviceLive(ws: WebSocket, req: IncomingMessage) {
  const deviceId = String(req.headers["device-id"] ?? "unknown").toLowerCase();
  const decoder = new OpusScript(RATE, 1, OpusScript.Application.VOIP);
  const encoder = new OpusScript(RATE, 1, OpusScript.Application.VOIP);
  let characterId = "";
  let sessionId: number | undefined;
  let oa: WS | undefined;
  let ready = false;
  let opening = false;
  /** 音声モデルの準備ができるまでの、本体からの音 */
  let preroll: Buffer[] = [];
  let carryIn = Buffer.alloc(0);
  // 本体へ
  let speaking = false;
  let starting = false;
  let held: Buffer[] = [];
  let quietMs = 0;
  let pending = Buffer.alloc(0);
  let lastActive = Date.now();
  // 記録
  let userBuf = "";
  let asstBuf = "";
  let evt = 0;

  const sendJson = (obj: Record<string, unknown>) =>
    ws.readyState === ws.OPEN && ws.send(JSON.stringify({ session_id: String(sessionId ?? ""), ...obj }));
  const sendOa = (obj: Record<string, unknown>) => oa?.readyState === WS.OPEN && oa.send(JSON.stringify(obj));

  const flushUser = () => {
    if (sessionId && userBuf.trim()) recordTurn(sessionId, "user", userBuf);
    userBuf = "";
  };
  const flushAsst = () => {
    if (sessionId && asstBuf.trim()) recordTurn(sessionId, "assistant", asstBuf);
    asstBuf = "";
  };

  // ---- 本体へ：60ms の Opus にして送る（モデルの音は実時間で届くので、そのまま流す）----
  const sendPcm = (pcm: Buffer) => {
    pending = Buffer.concat([pending, pcm]);
    while (pending.length >= FRAME_BYTES) {
      const frame = Buffer.from(pending.subarray(0, FRAME_BYTES));
      pending = pending.subarray(FRAME_BYTES);
      if (ws.readyState === ws.OPEN) ws.send(encoder.encode(frame, FRAME_SAMPLES));
    }
  };
  const stopSpeaking = () => {
    if (pending.length) {
      const frame = Buffer.alloc(FRAME_BYTES);
      pending.copy(frame);
      pending = Buffer.alloc(0);
      if (ws.readyState === ws.OPEN) ws.send(encoder.encode(frame, FRAME_SAMPLES));
    }
    if (speaking || starting) sendJson({ type: "tts", state: "stop" });
    speaking = false;
    starting = false;
    held = [];
    quietMs = 0;
  };
  const onModelAudio = (pcm: Buffer) => {
    const ms = (pcm.length / 2 / RATE) * 1000;
    if (level(pcm) > LOUD) {
      lastActive = Date.now();
      quietMs = 0;
      if (!speaking && !starting) {
        // 話し始め：本体を「話している」に切り替えてから、少し前の音ごと送る
        starting = true;
        sendJson({ type: "tts", state: "start" });
        sendJson({ type: "llm", emotion: "happy", text: "😊" });
        setTimeout(() => {
          if (!starting) return;
          starting = false;
          speaking = true;
          for (const h of held) sendPcm(h);
          held = [];
        }, 120);
      }
    } else quietMs += ms;
    if (speaking) {
      sendPcm(pcm);
      if (quietMs >= QUIET_END_MS) stopSpeaking();
    } else {
      held.push(pcm);
      // 話し始めの直前 200ms だけ持っておく（切り替えを待っている間は捨てない）
      if (!starting) while (held.length > 2) held.shift();
    }
  };

  // ---- 音声モデルとの接続 ----
  const closeLive = (tellDevice: boolean) => {
    const s = oa;
    oa = undefined;
    ready = false;
    preroll = [];
    stopSpeaking();
    if (tellDevice) sendJson({ type: "listen_end" });
    if (s && s.readyState === WS.OPEN) {
      s.send(JSON.stringify({ type: "session.close", event_id: `e${++evt}` }));
      setTimeout(() => s.close(), 3000);
    }
    flushUser();
    flushAsst();
    const id = sessionId;
    sessionId = undefined;
    if (id) endSession(id).catch((e) => console.error("endSession", e));
  };

  /** first：つないですぐ、その子から話すこと（持ち上げられた、話しかけたいことがある） */
  const openLive = async (first?: string) => {
    if (oa || opening || !characterId) return;
    opening = true;
    try {
      const sid = await startSession(characterId, "device");
      sessionId = sid;
      const ctx = await liveVoiceContext(sid, characterId);
      const t0 = Date.now();
      const sock = new WS("wss://api.openai.com/v1/live/sessions", {
        headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      });
      oa = sock;
      lastActive = Date.now();
      sock.on("open", () => {
        sock.send(
          JSON.stringify({
            type: "session.start",
            event_id: `e${++evt}`,
            session: {
              model: process.env.OPENAI_LIVE_MODEL || "gpt-live-1.1",
              instructions: ctx.instructions,
              audio: {
                format: { type: "audio/pcm", rate: RATE },
                output: { voice: process.env.OPENAI_LIVE_VOICE || (ctx.gender === "m" ? "shida" : "harema") },
              },
              ...(first ? { input: [{ role: "developer", content: [{ type: "input_text", text: first }] }] } : {}),
            },
          }),
        );
      });
      sock.on("message", (data) => {
        if (oa !== sock) return;
        let m: { type: string; delta?: string; error?: { message?: string; code?: string }; usage?: { seconds?: number }; reason?: string };
        try {
          m = JSON.parse(data.toString());
        } catch {
          return;
        }
        if (m.type === "session.output_audio.delta" && m.delta) onModelAudio(Buffer.from(m.delta, "base64"));
        else if (m.type === "session.input_transcript.delta" && m.delta) {
          lastActive = Date.now();
          flushAsst();
          userBuf += m.delta;
        } else if (m.type === "session.output_transcript.delta" && m.delta) {
          lastActive = Date.now();
          flushUser();
          asstBuf += m.delta;
        } else if (m.type === "session.started") {
          ready = true;
          console.log(`live started (${Date.now() - t0}ms, instructions ${ctx.instructions.length} chars)`);
          for (const p of preroll) sock.send(JSON.stringify({ type: "session.input_audio.append", audio: p.toString("base64") }));
          preroll = [];
        } else if (m.type === "session.closed") console.log(`live closed: ${m.reason}, ${m.usage?.seconds ?? "?"}s`);
        else if (m.type === "error") console.error("live error", m.error?.code, m.error?.message);
      });
      sock.on("close", () => {
        if (oa === sock) closeLive(true);
      });
      sock.on("error", (e) => console.error("live socket", e.message));
    } catch (e) {
      console.error("live open", e);
      sessionId = undefined;
    } finally {
      opening = false;
    }
  };

  const idle = setInterval(() => {
    if (oa && !speaking && Date.now() - lastActive > IDLE_CLOSE_MS) {
      console.log("live idle, closing");
      closeLive(true);
    }
  }, 2000);
  const ping = setInterval(() => sendJson({ type: "ping" }), 30000);

  const handle: DeviceHandle = {
    deviceId,
    get characterId() {
      return characterId;
    },
    isIdle: () => !oa && !opening,
    // その子からの話しかけ：自分の言葉で言い直して話す
    say: async (text) => {
      const ask = `相手に、次のことを、あなたの言葉で話しかける：「${text}」`;
      if (oa) sendOa({ type: "session.instructions.append", event_id: `e${++evt}`, content: ask });
      else await openLive(ask);
    },
    send: sendJson,
  };

  ws.on("message", async (data, isBinary) => {
    if (isBinary) {
      if (!oa) return;
      try {
        // 100ms ごとにまとめて送る
        carryIn = Buffer.concat([carryIn, decoder.decode(data as Buffer)]);
        if (carryIn.length < 4800) return;
        const chunk = carryIn;
        carryIn = Buffer.alloc(0);
        if (ready) sendOa({ type: "session.input_audio.append", audio: chunk.toString("base64") });
        else if (preroll.length < 40) preroll.push(chunk);
      } catch (e) {
        console.error("opus decode", e);
      }
      return;
    }
    let msg: { type: string; state?: string; mode?: string; text?: string };
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    if (msg.type === "hello") {
      const devices = await q<{ character_id: string | null }>(`select character_id from devices where id = $1`, [deviceId]);
      const settings = await getSettings();
      characterId = devices[0]?.character_id || settings.activeCharacterId;
      await q(`update devices set last_seen_at = now(), online = true where id = $1`, [deviceId]);
      connectedDevices.set(deviceId, handle);
      ws.send(
        JSON.stringify({
          type: "hello",
          transport: "websocket",
          session_id: deviceId,
          audio_params: { format: "opus", sample_rate: RATE, channels: 1, frame_duration: FRAME_MS },
        }),
      );
      console.log(`live device connected: ${deviceId} (${characterId})`);
    } else if (msg.type === "listen") {
      if (msg.state === "start") void openLive();
      else if (msg.state === "detect" && msg.text === "lift") {
        const lifted = "相手が、あなたのいる本体を手に取って持ち上げた。今の気分のまま、ひと言だけ反応する。";
        if (oa) sendOa({ type: "session.instructions.append", event_id: `e${++evt}`, content: lifted });
        else void openLive(lifted);
      } else if (msg.state === "stop") closeLive(false);
    }
  });

  ws.on("close", () => {
    clearInterval(idle);
    clearInterval(ping);
    if (connectedDevices.get(deviceId) === handle) {
      connectedDevices.delete(deviceId);
      q(`update devices set online = false where id = $1`, [deviceId]).catch(() => {});
    }
    closeLive(false);
    decoder.delete();
    encoder.delete();
  });
}
