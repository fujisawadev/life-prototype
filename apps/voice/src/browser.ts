import type WebSocket from "ws";
import { endSession, getSettings, startSession } from "@cp/core";
import { ticketAllows } from "./ticket";
import { SonioxStt, sttAvailable } from "./stt";
import { ttsAvailable } from "./tts";
import { runTurn } from "./turn";

/**
 * ブラウザで話す。押して話す方式。
 * 受信：{type:'hello', characterId?} / {type:'start'} / 16kHz PCM（バイナリ） / {type:'stop'} / {type:'text', text} / {type:'opening'}
 * 送信：{type:'ready'} / {type:'partial'} / {type:'stt'} / {type:'sentence'} / 24kHz PCM（バイナリ） / {type:'audio_end'} / {type:'done'} / {type:'error'}
 */
export function handleBrowser(ws: WebSocket) {
  let sessionId: number | undefined;
  let characterId = "";
  let stt: SonioxStt | undefined;
  let busy = false;
  let sttStoppedAt = 0;

  const send = (obj: unknown): void => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
  };

  const doTurn = async (userText: string | null, sttMs?: number) => {
    if (!sessionId) return;
    busy = true;
    try {
      await runTurn({
        sessionId,
        characterId,
        userText,
        sttMs,
        sink: {
          onSentence: (text, index) => send({ type: "sentence", text, index }),
          onAudio: (pcm) => {
            if (ws.readyState === ws.OPEN) ws.send(pcm);
          },
          onSentenceAudioEnd: (index) => send({ type: "audio_end", index }),
          onDone: (text, metrics) => send({ type: "done", text, metrics }),
        },
      });
    } catch (e) {
      console.error(e);
      send({ type: "error", message: e instanceof Error ? e.message : String(e) });
    } finally {
      busy = false;
    }
  };

  ws.on("message", async (data, isBinary) => {
    if (isBinary) {
      if (stt) await stt.write(data as Buffer);
      return;
    }
    let msg: { type: string; characterId?: string; text?: string; ticket?: string };
    try {
      msg = JSON.parse(data.toString());
    } catch {
      return;
    }
    try {
      if (msg.type === "hello") {
        const settings = await getSettings();
        characterId = msg.characterId || settings.activeCharacterId;
        if (!(await ticketAllows(msg.ticket, characterId))) {
          send({ type: "error", message: "ログインし直してください" });
          ws.close();
          return;
        }
        sessionId = await startSession(characterId, "browser");
        send({ type: "ready", sessionId, characterId, stt: sttAvailable(), tts: ttsAvailable() });
      } else if (msg.type === "opening") {
        if (!busy) await doTurn(null);
      } else if (msg.type === "start") {
        if (!sttAvailable()) return send({ type: "error", message: "聞き取りのキー（SONIOX_API_KEY）がありません" });
        stt?.close();
        stt = new SonioxStt({
          onPartial: (text) => send({ type: "partial", text }),
          onError: (m) => send({ type: "error", message: m }),
        });
      } else if (msg.type === "stop") {
        if (!stt) return;
        sttStoppedAt = Date.now();
        const text = await stt.finalize();
        stt.close();
        stt = undefined;
        const sttMs = Date.now() - sttStoppedAt;
        send({ type: "stt", text, sttMs });
        if (text && !busy) await doTurn(text, sttMs);
      } else if (msg.type === "text" && msg.text) {
        send({ type: "stt", text: msg.text });
        if (!busy) await doTurn(msg.text);
      }
    } catch (e) {
      console.error(e);
      send({ type: "error", message: e instanceof Error ? e.message : String(e) });
    }
  });

  ws.on("close", () => {
    stt?.close();
    if (sessionId) endSession(sessionId).catch((e) => console.error("endSession", e));
  });
}
