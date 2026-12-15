import type WebSocket from "ws";
import type { IncomingMessage } from "node:http";
import OpusScript from "opusscript";
import { appendLiveHistory, endSession, getCharacter, getSettings, isAddressedToMe, q, startSession } from "@cp/core";
import { SonioxStt, sttAvailable } from "./stt";
import { synth, ttsAvailable } from "./tts";
import { runTurn, withTtsSlot } from "./turn";
import { isCalling, nameTerms } from "./wake";

const OUT_RATE = 24000;
const FRAME_MS = 60;
const OUT_FRAME_SAMPLES = (OUT_RATE * FRAME_MS) / 1000; // 1440
const OUT_FRAME_BYTES = OUT_FRAME_SAMPLES * 2;
const PREBUFFER_FRAMES = 5;
/** だれも話さない時間がこれを超えたら、会話を区切って要約・日記を作る */
const SESSION_IDLE_MS = 5 * 60 * 1000;
/** 聞き始めてから、話しかけが来ないまま待つ長さ。過ぎたら本体を待機に戻す */
const LISTEN_WINDOW_MS = 15 * 1000;
/** 本体の「120秒なにも届かないと切れた扱い」より短い間隔で送る生存確認 */
const PING_MS = 30 * 1000;
/**
 * 待機中の聞き方。
 * name（既定）＝名前で呼ばれた発話にだけ反応する。話したあと ENGAGED_MS の間は名前なしで続けられる
 * open＝声がしたら何でも聞き、話しかけかどうかは判定（Haiku）だけで決める（12/15 までの動き）
 */
const LISTEN_GATE = process.env.LISTEN_GATE === "open" ? "open" : "name";
/** 話し終えてから、名前なしで続けられる長さ */
const ENGAGED_MS = Number(process.env.WAKE_ENGAGED_MS) || 30 * 1000;
/** 会話中に、自分宛てでない発話がこれだけ続いたら、会話は終わったとみなして名前待ちに戻る */
const MAX_NOT_ADDRESSED = 2;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** つながっている本体。サーバーから話しかけるときに使う */
export type DeviceHandle = {
  deviceId: string;
  characterId: string;
  /** 話しても聞いてもいない */
  isIdle: () => boolean;
  /** 決まった文をそのまま声にして話す（ハルからの話しかけ） */
  say: (text: string) => Promise<void>;
  send: (obj: Record<string, unknown>) => void;
};
export const connectedDevices = new Map<string, DeviceHandle>();

export function deviceForCharacter(characterId: string): DeviceHandle | undefined {
  for (const d of connectedDevices.values()) if (d.characterId === characterId) return d;
  return undefined;
}

/**
 * 本体（xiaozhi-esp32 のファーム）との WebSocket。プロトコルは xiaozhi の websocket.md に合わせる。
 * Sotto 版のファーム（2.6.1〜）は、待機中もつなぎっぱなしにする。そのため 1接続＝1会話ではなく、
 * 黙っている時間で会話を区切る。古いファームでも、これまでどおり動く。
 */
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
  let listenMode: "auto" | "manual" | "realtime" = "auto";
  let queue: Promise<unknown> = Promise.resolve();
  let queued = 0;
  let sessionTimer: NodeJS.Timeout | undefined;
  let listenTimer: NodeJS.Timeout | undefined;
  /** キャラの名前（名前で起こす判定と、聞き取りで名前を出やすくするのに使う） */
  let characterName = "";
  /** この時刻までは、名前なしで話しかけられる（会話の続き） */
  let engagedUntil = 0;
  /** 会話中に、自分宛てでないと判定された発話が続いた数 */
  let notAddressed = 0;
  const engaged = () => LISTEN_GATE === "open" || Date.now() < engagedUntil;
  const engage = () => {
    engagedUntil = Date.now() + ENGAGED_MS;
    notAddressed = 0;
  };

  const sendJson = (obj: Record<string, unknown>) =>
    ws.readyState === ws.OPEN && ws.send(JSON.stringify({ session_id: String(sessionId ?? ""), ...obj }));

  // ---- 会話の区切り ----
  const closeSession = () => {
    clearTimeout(sessionTimer);
    const id = sessionId;
    sessionId = undefined;
    if (id) endSession(id).catch((e) => console.error("endSession", e));
  };
  const touchSession = () => {
    clearTimeout(sessionTimer);
    sessionTimer = setTimeout(closeSession, SESSION_IDLE_MS);
  };
  const ensureSession = async () => {
    if (!sessionId) sessionId = await startSession(characterId, "device");
    touchSession();
    return sessionId;
  };

  // ---- 音声を 60ms の Opus にして、実時間に合わせて送る ----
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
  const waitPlaybackEnd = async () => {
    const remain = clockStart + framesSent * FRAME_MS - Date.now();
    if (remain > 0) await sleep(remain);
  };

  /** 話す仕事は順番に1つずつ（話している最中の依頼を捨てない） */
  const enqueue = (job: () => Promise<void>) => {
    queued++;
    queue = queue
      .then(job)
      .catch((e) => console.error("device job", e))
      .finally(() => queued--);
    return queue as Promise<void>;
  };

  const beginSpeech = async () => {
    stopListening(false);
    speaking = true;
    aborted = false;
    framesSent = 0;
    pending = Buffer.alloc(0);
    sendJson({ type: "tts", state: "start" });
    // 本体が Speaking に切り替わるのを待ってから音を送る（最初の音が欠けないように）
    await sleep(150);
  };
  const endSpeech = async () => {
    await waitPlaybackEnd();
    sendJson({ type: "tts", state: "stop" });
    speaking = false;
    touchSession();
    // 話したあと（返事・持ち上げの最初のひと言・向こうからの話しかけ）は、名前なしで返事できる
    engage();
  };

  /** 返事、または相手が来た／持ち上げたときの最初のひと言 */
  const speak = (userText: string | null, opts: { sttMs?: number; scene?: "arrived" | "lifted" } = {}) =>
    enqueue(async () => {
      if (ws.readyState !== ws.OPEN) return;
      const sid = await ensureSession();
      await beginSpeech();
      try {
        if (userText) sendJson({ type: "stt", text: userText });
        sendJson({ type: "llm", emotion: "happy", text: "😊" });
        await runTurn({
          sessionId: sid,
          characterId,
          userText,
          sttMs: opts.sttMs,
          scene: opts.scene,
          sampleRate: OUT_RATE,
          sink: {
            onSentence: (text) => sendJson({ type: "tts", state: "sentence_start", text }),
            onAudio: (pcm) => pushPcm(pcm),
            onSentenceAudioEnd: () => flushPcm(),
            onDone: () => {},
          },
        });
      } catch (e) {
        console.error("device turn", e);
      } finally {
        await endSpeech();
      }
    });

  /** 決まった文をそのまま話す（LLM を通さない）。ハルからの話しかけ用 */
  const say = (text: string) =>
    enqueue(async () => {
      if (ws.readyState !== ws.OPEN || !ttsAvailable()) return;
      const character = await getCharacter(characterId);
      if (!character) return;
      await beginSpeech();
      try {
        sendJson({ type: "llm", emotion: "happy", text: "😊" });
        sendJson({ type: "tts", state: "sentence_start", text });
        await withTtsSlot(async () => {
          for await (const pcm of synth(text, character.profile.voice, OUT_RATE)) await pushPcm(pcm);
        });
        await flushPcm();
        if (sessionId) appendLiveHistory(sessionId, "assistant", text);
      } catch (e) {
        console.error("device say", e);
      } finally {
        await endSpeech();
      }
    });

  // ---- 聞き取り ----
  /** 聞くのをやめる。tellDevice なら本体にも待機に戻るよう伝える */
  function stopListening(tellDevice: boolean) {
    clearTimeout(listenTimer);
    listenTimer = undefined;
    if (stt) {
      stt.close();
      stt = undefined;
    }
    if (listening && tellDevice) sendJson({ type: "listen_end" });
    listening = false;
  }

  const openStt = () => {
    stt?.close();
    stt = new SonioxStt({
      endpointDetection: true,
      terms: characterName ? nameTerms(characterName) : undefined,
      onEndpoint: (text) => void onHeard(text),
      onError: (m) => console.error("stt", m),
    });
  };

  const startListening = () => {
    if (!sttAvailable()) {
      console.error("SONIOX_API_KEY がないため聞き取りできません");
      return;
    }
    listening = true;
    openStt();
    // 話しかけが来ないまま時間が過ぎたら、待機に戻す（テレビなどで聞きっぱなしにならないように）
    clearTimeout(listenTimer);
    listenTimer = setTimeout(() => {
      if (listening && !speaking) {
        console.log("device listen window ended");
        stopListening(true);
      }
    }, LISTEN_WINDOW_MS);
  };

  const onHeard = async (text: string) => {
    if (!listening || speaking) return;
    // 名前待ち：会話の続きでなければ、名前で呼ばれた発話だけを通す
    if (!engaged()) {
      const m = isCalling(text, characterName);
      if (!m.called) {
        console.log("device ignored (not called by name):", text);
        if (listening) openStt();
        return;
      }
      console.log(`device called by ${m.how}:`, text);
      engage();
      // カナで名前を呼ばれたのは、自分への話しかけなのが明らか。判定を飛ばして早く返す
      if (m.how === "name") {
        stopListening(false);
        void speak(text);
        return;
      }
    }
    const settings = await getSettings();
    if (settings.addresseeCheck && !(await isAddressedToMe(characterId, text))) {
      console.log("device ignored (not addressed):", text);
      // 会話中に関係ない声が続いた：会話は終わったとみなし、名前待ちに戻る
      if (LISTEN_GATE === "name" && ++notAddressed >= MAX_NOT_ADDRESSED) {
        console.log("device conversation over, waiting for name");
        engagedUntil = 0;
        notAddressed = 0;
        stopListening(true);
        return;
      }
      // 聞き続ける。ただし待つ時間は延ばさない
      if (listening) openStt();
      return;
    }
    notAddressed = 0;
    stopListening(false);
    void speak(text);
  };

  // ---- 生存確認 ----
  const ping = setInterval(() => sendJson({ type: "ping" }), PING_MS);

  const handle: DeviceHandle = {
    deviceId,
    get characterId() {
      return characterId;
    },
    isIdle: () => !speaking && !listening && queued === 0,
    say,
    send: sendJson,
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
      characterName = (await getCharacter(characterId).catch(() => undefined))?.profile.identity.name ?? "";
      await q(`update devices set last_seen_at = now(), online = true where id = $1`, [deviceId]);
      connectedDevices.set(deviceId, handle);
      ws.send(
        JSON.stringify({
          type: "hello",
          transport: "websocket",
          session_id: deviceId,
          audio_params: { format: "opus", sample_rate: OUT_RATE, channels: 1, frame_duration: FRAME_MS },
        }),
      );
    } else if (msg.type === "listen") {
      if (msg.state === "start") {
        if (msg.mode === "auto" || msg.mode === "manual" || msg.mode === "realtime") listenMode = msg.mode;
        // 押して話す：ボタンを押したこと自体が呼びかけ
        if (listenMode === "manual") engage();
        if (!speaking) startListening();
      } else if (msg.state === "detect") {
        // 持ち上げられた（Sotto 版ファーム）。最初のひと言を話し、そのあと本体が聞き始める
        if (msg.text === "lift") void speak(null, { scene: "lifted" });
      } else if (msg.state === "stop") {
        if (listenMode === "manual" && stt && listening) {
          // 押している間だけ話す使い方：離したら確定して返事
          const s = stt;
          stt = undefined;
          listening = false;
          clearTimeout(listenTimer);
          const t = Date.now();
          const text = await s.finalize();
          s.close();
          if (text) void speak(text, { sttMs: Date.now() - t });
        } else {
          // ボタンで聞くのをやめた：返事はしない
          stopListening(false);
        }
      }
    } else if (msg.type === "abort") {
      aborted = true;
    }
  });

  ws.on("close", () => {
    clearInterval(ping);
    stopListening(false);
    if (connectedDevices.get(deviceId) === handle) {
      connectedDevices.delete(deviceId);
      q(`update devices set online = false where id = $1`, [deviceId]).catch(() => {});
    }
    decoder.delete();
    encoder.delete();
    closeSession();
  });
}

/** 届けずに捨てる古さ。本体がつながっていなかった話しかけは、web の会話の流れにだけ残る */
const DELIVER_MAX_AGE_MS = 10 * 60 * 1000;

/**
 * 5秒ごとに呼ぶ。
 * - ハルからの話しかけ・頼まれた知らせ（sessions.source='haru'）のうち、まだ本体に届けていないものを声で話す
 * - web から頼まれた本体への指示（今すぐ更新＝再起動）を送る
 */
export async function deliverToDevices(): Promise<void> {
  const rows = await q<{ id: number; character_id: string; text: string; created_at: string }>(
    `select s.id, s.character_id, t.text, t.created_at
     from sessions s join turns t on t.session_id = s.id and t.role = 'assistant'
     where s.source = 'haru' and s.delivered_at is null
     order by s.id limit 20`,
  );
  const settings = rows.length ? await getSettings() : undefined;
  for (const r of rows) {
    const old = Date.now() - Date.parse(r.created_at) > DELIVER_MAX_AGE_MS;
    if (old || !settings?.openingFromMemory) {
      await q(`update sessions set delivered_at = now() where id = $1`, [r.id]);
      continue;
    }
    const d = deviceForCharacter(r.character_id);
    if (!d || !d.isIdle()) continue; // つながったら・手があいたら次の回で
    await q(`update sessions set delivered_at = now() where id = $1`, [r.id]);
    void d.say(r.text);
  }

  const cmds = await q<{ id: string; pending_command: string }>(
    `select id, pending_command from devices where pending_command is not null`,
  );
  for (const c of cmds) {
    const d = connectedDevices.get(c.id);
    if (!d) continue;
    if (c.pending_command === "reboot") {
      console.log("device reboot for update:", c.id);
      d.send({ type: "system", command: "reboot" });
    }
    await q(`update devices set pending_command = null where id = $1`, [c.id]);
  }
}
