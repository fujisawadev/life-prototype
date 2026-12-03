import type WebSocket from "ws";
import type { IncomingMessage } from "node:http";
import OpusScript from "opusscript";
import { endSession, getSettings, q, startSession } from "@cp/core";
import { SonioxStt, sttAvailable } from "./stt";
import { runTurn } from "./turn";

const OUT_RATE = 24000;
const FRAME_MS = 60;
const OUT_FRAME_SAMPLES = (OUT_RATE * FRAME_MS) / 1000; // 1440
const OUT_FRAME_BYTES = OUT_FRAME_SAMPLES * 2;
const PREBUFFER_FRAMES = 5;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 本体（xiaozhi-esp32 のファーム）との WebSocket。プロトコルは xiaozhi の websocket.md に合わせる。 */
export function handleDevice(ws: WebSocket, req: IncomingMessage) {
  const deviceId = String(req.headers["device-id"] ?? "unknown").toLowerCase();
  const decoder = new OpusScript(16000, 1, OpusScript.Application.VOIP);
  const encoder = new OpusScript(OUT_RATE, 1, OpusScript.Application.VOIP);
  let sessionId: number | undefined;
  let characterId = "";
  let stt: SonioxStt | undefined;
  let speaking = false;
  let aborted = false;
  let listening = false;

  const sendJson = (obj: Record<string, unknown>) =>
    ws.readyState === ws.OPEN && ws.send(JSON.stringify({ session_id: String(sessionId ?? ""), ...obj }));

  // 音声を 60ms の Opus にして、実時間に合わせて送る
  let pending = Buffer.alloc(0);
  let clockStart = 0;
  let framesSent = 0;
  const sendFrame = async (pcmFrame: Buffer) => {
    if (aborted || ws.readyState !== ws.OPEN) return;
    if (framesSent === 0) clockStart = Date.now();
    const due = clockStart + (framesSent - PREBUFFER_FRAMES) * FRAME_MS;
    const wait = due - Date.now();
    if (wait > 0) await sleep(wait);
    ws.send(encoder.encode(pcmFrame, OUT_FRAME_SAMPLES));
    framesSent++;
  };
  const pushPcm = async (pcm: Buffer) => {
    pending = Buffer.concat([pending, pcm]);
    while (pending.length >= OUT_FRAME_BYTES) {
      const frame = pending.subarray(0, OUT_FRAME_BYTES);
      pending = pending.subarray(OUT_FRAME_BYTES);
      await sendFrame(Buffer.from(frame));
    }
  };
  const flushPcm = async () => {
    if (pending.length) {
      const frame = Buffer.alloc(OUT_FRAME_BYTES);
      pending.copy(frame);
      pending = Buffer.alloc(0);
      await sendFrame(frame);
    }
  };

  const speak = async (userText: string | null, sttMs?: number) => {
    if (!sessionId || speaking) return;
    speaking = true;
    aborted = false;
    framesSent = 0;
    try {
      if (userText) sendJson({ type: "stt", text: userText });
      sendJson({ type: "llm", emotion: "happy", text: "😊" });
      sendJson({ type: "tts", state: "start" });
      await runTurn({
        sessionId,
        characterId,
        userText,
        sttMs,
        sampleRate: OUT_RATE,
        sink: {
          onSentence: (text) => sendJson({ type: "tts", state: "sentence_start", text }),
          onAudio: (pcm) => pushPcm(pcm),
          onSentenceAudioEnd: () => flushPcm(),
          onDone: () => {},
        },
      });
      // 最後の音が鳴り終わるまで待ってから stop を送る
      const remain = clockStart + framesSent * FRAME_MS - Date.now();
      if (remain > 0) await sleep(remain);
    } catch (e) {
      console.error("device turn", e);
    } finally {
      sendJson({ type: "tts", state: "stop" });
      speaking = false;
    }
  };

  const startListening = () => {
    if (!sttAvailable()) {
      console.error("SONIOX_API_KEY がないため聞き取りできません");
      return;
    }
    stt?.close();
    listening = true;
    stt = new SonioxStt({
      endpointDetection: true,
      onEndpoint: (text) => {
        if (!listening || speaking) return;
        listening = false;
        stt?.close();
        stt = undefined;
        void speak(text);
      },
      onError: (m) => console.error("stt", m),
    });
  };

  ws.on("message", async (data, isBinary) => {
    if (isBinary) {
      if (!listening || speaking || !stt) return;
      try {
        const pcm = decoder.decode(data as Buffer);
        await stt.write(pcm);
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
      sessionId = await startSession(characterId, "device");
      await q(`update devices set last_seen_at = now() where id = $1`, [deviceId]);
      ws.send(
        JSON.stringify({
          type: "hello",
          transport: "websocket",
          session_id: String(sessionId),
          audio_params: { format: "opus", sample_rate: OUT_RATE, channels: 1, frame_duration: FRAME_MS },
        }),
      );
      if (settings.openingFromMemory) setTimeout(() => void speak(null), 300);
    } else if (msg.type === "listen") {
      if (msg.state === "start") startListening();
      else if (msg.state === "stop") {
        if (stt && listening) {
          listening = false;
          const s = stt;
          stt = undefined;
          const t = Date.now();
          const text = await s.finalize();
          s.close();
          if (text) void speak(text, Date.now() - t);
        }
      }
    } else if (msg.type === "abort") {
      aborted = true;
    }
  });

  ws.on("close", () => {
    stt?.close();
    decoder.delete();
    encoder.delete();
    if (sessionId) endSession(sessionId).catch((e) => console.error("endSession", e));
  });
}
