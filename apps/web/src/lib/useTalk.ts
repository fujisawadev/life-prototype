"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type Line = { who: "user" | "ai"; text: string; metrics?: Record<string, number | string> };
export type TalkStatus = "connecting" | "idle" | "listening" | "thinking" | "speaking" | "error";

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: unknown) => void) | null;
  start(): void;
  stop(): void;
};

/**
 * ブラウザで話す。音声サーバーに WebSocket でつなぎ、押して話す。
 * 聞き取りのキーがなければブラウザの音声認識、声のキーがなければブラウザの読み上げで代わりにする。
 */
export function useTalk(wsUrl: string, characterId: string | undefined, ticket?: string) {
  const [status, setStatus] = useState<TalkStatus>("connecting");
  const [lines, setLines] = useState<Line[]>([]);
  const [sessionId, setSessionId] = useState<number>();
  const [partial, setPartial] = useState("");
  const [caps, setCaps] = useState({ stt: false, tts: false });
  const [error, setError] = useState("");
  const ws = useRef<WebSocket | null>(null);
  const capsRef = useRef(caps);
  const mic = useRef<{ ctx: AudioContext; stream: MediaStream; node: AudioWorkletNode } | null>(null);
  const out = useRef<{ ctx: AudioContext; next: number } | null>(null);
  const rec = useRef<SpeechRecognitionLike | null>(null);
  const speakingUntil = useRef(0);

  const send = (obj: unknown) => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify(obj));

  const ensureOut = () => {
    if (!out.current) {
      const ctx = new AudioContext({ sampleRate: 24000 });
      out.current = { ctx, next: 0 };
    }
    if (out.current.ctx.state === "suspended") void out.current.ctx.resume();
    return out.current;
  };

  const playPcm = (buf: ArrayBuffer) => {
    const o = ensureOut();
    const i16 = new Int16Array(buf);
    const f32 = new Float32Array(i16.length);
    for (let i = 0; i < i16.length; i++) f32[i] = i16[i] / 0x8000;
    const ab = o.ctx.createBuffer(1, f32.length, 24000);
    ab.copyToChannel(f32, 0);
    const src = o.ctx.createBufferSource();
    src.buffer = ab;
    src.connect(o.ctx.destination);
    const start = Math.max(o.ctx.currentTime + 0.03, o.next);
    src.start(start);
    o.next = start + ab.duration;
    speakingUntil.current = performance.now() + (o.next - o.ctx.currentTime) * 1000;
    setStatus("speaking");
  };

  // 話し終わったら待機に戻す
  useEffect(() => {
    const t = setInterval(() => {
      setStatus((s) => (s === "speaking" && performance.now() > speakingUntil.current ? "idle" : s));
    }, 200);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    if (!characterId) return;
    const sock = new WebSocket(wsUrl);
    sock.binaryType = "arraybuffer";
    ws.current = sock;
    setStatus("connecting");
    setLines([]);
    sock.onopen = () => sock.send(JSON.stringify({ type: "hello", characterId, ticket }));
    sock.onerror = () => {
      setError("音声サーバーにつながりません");
      setStatus("error");
    };
    sock.onmessage = (ev) => {
      if (ev.data instanceof ArrayBuffer) {
        playPcm(ev.data);
        return;
      }
      const msg = JSON.parse(ev.data as string);
      switch (msg.type) {
        case "ready":
          setSessionId(msg.sessionId);
          capsRef.current = { stt: msg.stt, tts: msg.tts };
          setCaps(capsRef.current);
          setError("");
          setStatus("idle");
          break;
        case "partial":
          setPartial(msg.text);
          break;
        case "stt":
          setPartial("");
          if (msg.text) setLines((l) => [...l, { who: "user", text: msg.text }]);
          setStatus("thinking");
          break;
        case "sentence":
          setLines((l) => {
            const last = l[l.length - 1];
            if (last?.who === "ai" && !last.metrics) {
              return [...l.slice(0, -1), { ...last, text: last.text + msg.text }];
            }
            return [...l, { who: "ai", text: msg.text }];
          });
          if (!capsRef.current.tts) {
            const u = new SpeechSynthesisUtterance(msg.text);
            u.lang = "ja-JP";
            speechSynthesis.speak(u);
            setStatus("speaking");
            u.onend = () => setStatus((s) => (s === "speaking" && !speechSynthesis.speaking ? "idle" : s));
          }
          break;
        case "done":
          setLines((l) => {
            const last = l[l.length - 1];
            if (last?.who === "ai") return [...l.slice(0, -1), { ...last, metrics: msg.metrics }];
            return l;
          });
          setStatus((s) => (s === "thinking" ? "idle" : s));
          break;
        case "error":
          setError(msg.message);
          setStatus("idle");
          break;
      }
    };
    return () => {
      sock.onopen = null;
      sock.onerror = null;
      sock.onmessage = null;
      sock.close();
      ws.current = null;
    };
  }, [wsUrl, characterId, ticket]);

  // 準備中（マイクの許可待ちなど）に止めるよう言われたら、準備が終わった時点で止める
  const starting = useRef(false);
  const stopRequested = useRef(false);
  const stopTalkRef = useRef<() => void>(() => {});
  const startTalk = useCallback(async () => {
    starting.current = true;
    stopRequested.current = false;
    try {
      await startTalkInner();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setStatus("idle");
    } finally {
      starting.current = false;
    }
    if (stopRequested.current) {
      stopRequested.current = false;
      stopTalkRef.current();
    }
  }, []);
  const startTalkInner = async () => {
    setError("");
    ensureOut();
    speechSynthesis.cancel();
    if (capsRef.current.stt) {
      const ctx = new AudioContext({ sampleRate: 16000 });
      await ctx.audioWorklet.addModule("/pcm-worklet.js");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      const src = ctx.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ctx, "pcm-capture");
      node.port.onmessage = (e) => {
        if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(e.data as ArrayBuffer);
      };
      src.connect(node);
      mic.current = { ctx, stream, node };
      send({ type: "start" });
      setStatus("listening");
      return;
    }
    // 代わり：ブラウザの音声認識
    const W = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
    const SR = W.SpeechRecognition ?? W.webkitSpeechRecognition;
    if (!SR) {
      setError("このブラウザは音声認識に対応していません。文字で話しかけてください");
      return;
    }
    const r = new SR();
    r.lang = "ja-JP";
    r.interimResults = true;
    r.continuous = true;
    let finalText = "";
    r.onresult = (e) => {
      let interim = "";
      finalText = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) finalText += res[0].transcript;
        else interim += res[0].transcript;
      }
      setPartial(finalText + interim);
    };
    r.onend = () => {
      const t = finalText.trim();
      setPartial("");
      if (t) send({ type: "text", text: t });
      else setStatus("idle");
    };
    r.onerror = () => setStatus("idle");
    rec.current = r;
    r.start();
    setStatus("listening");
  };

  const stopTalk = useCallback(() => {
    if (starting.current) {
      stopRequested.current = true;
      return;
    }
    if (mic.current) {
      const m = mic.current;
      mic.current = null;
      // 最後の音が送られるのを少し待ってから止める
      setTimeout(() => {
        m.stream.getTracks().forEach((t) => t.stop());
        void m.ctx.close();
        send({ type: "stop" });
      }, 250);
      setStatus("thinking");
      return;
    }
    if (rec.current) {
      rec.current.stop();
      rec.current = null;
      setStatus("thinking");
    }
  }, []);

  const sendText = useCallback((text: string) => {
    ensureOut();
    if (text.trim()) {
      send({ type: "text", text: text.trim() });
      setStatus("thinking");
    }
  }, []);

  const askOpening = useCallback(() => {
    ensureOut();
    send({ type: "opening" });
    setStatus("thinking");
  }, []);

  stopTalkRef.current = stopTalk;
  return { status, lines, partial, caps, error, startTalk, stopTalk, sendText, askOpening, sessionId };
}
