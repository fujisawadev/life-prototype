import WebSocket from "ws";

/**
 * Soniox のリアルタイム聞き取り（日本語）。
 * - 押して話す（ブラウザ）：stop で finalize を送り、確定した文字を受け取る
 * - 話し終わりの自動判定（本体）：<end> が来たら onEndpoint を呼ぶ
 */
export class SonioxStt {
  private ws: WebSocket;
  private open: Promise<void>;
  private finalText = "";
  private partial = "";
  private waiters: Array<(t: string) => void> = [];
  private closed = false;
  startedAt = Date.now();

  constructor(opts: {
    endpointDetection?: boolean;
    onPartial?: (text: string) => void;
    onEndpoint?: (text: string) => void;
    onError?: (msg: string) => void;
    /** 聞き取りで出やすくしたい言葉（キャラの名前など）。Soniox の context.terms */
    terms?: string[];
  }) {
    const key = process.env.SONIOX_API_KEY;
    if (!key) throw new Error("SONIOX_API_KEY がありません");
    this.ws = new WebSocket("wss://stt-rt.soniox.com/transcribe-websocket", {
      headers: { Authorization: `Bearer ${key}` },
    });
    this.open = new Promise((resolve, reject) => {
      this.ws.once("open", () => {
        this.ws.send(
          JSON.stringify({
            model: process.env.SONIOX_MODEL || "stt-rt-v6",
            audio_format: "pcm_s16le",
            sample_rate: 16000,
            num_channels: 1,
            language_hints: ["ja"],
            enable_endpoint_detection: !!opts.endpointDetection,
            ...(opts.terms?.length ? { context: { terms: opts.terms } } : {}),
          }),
        );
        resolve();
      });
      this.ws.once("error", reject);
    });
    this.ws.on("message", (raw) => {
      let msg: {
        tokens?: Array<{ text: string; is_final: boolean }>;
        error_type?: string;
        error_message?: string;
        finished?: boolean;
      };
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (msg.error_type) {
        opts.onError?.(`${msg.error_type}: ${msg.error_message}`);
        this.flushWaiters();
        return;
      }
      let partial = "";
      let endpoint = false;
      let fin = false;
      for (const t of msg.tokens ?? []) {
        if (t.text === "<end>") {
          endpoint = true;
          continue;
        }
        if (t.text === "<fin>") {
          fin = true;
          continue;
        }
        if (t.is_final) this.finalText += t.text;
        else partial += t.text;
      }
      this.partial = partial;
      opts.onPartial?.(this.finalText + partial);
      if (endpoint && this.finalText.trim()) {
        const text = this.take();
        opts.onEndpoint?.(text);
      }
      if (fin || msg.finished) this.flushWaiters();
    });
    this.ws.on("close", () => {
      this.closed = true;
      this.flushWaiters();
    });
  }

  private take(): string {
    const t = this.finalText.trim();
    this.finalText = "";
    this.partial = "";
    return t;
  }

  private flushWaiters() {
    const w = this.waiters;
    this.waiters = [];
    const t = this.take();
    for (const f of w) f(t);
  }

  async write(pcm16k: Buffer) {
    await this.open;
    if (!this.closed && this.ws.readyState === WebSocket.OPEN) this.ws.send(pcm16k);
  }

  /** ここまでの音声を確定させて、文字を返す（押して話す用） */
  async finalize(timeoutMs = 4000): Promise<string> {
    await this.open;
    if (this.closed) return this.take();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== done);
        resolve((this.finalText + this.partial).trim());
        this.finalText = "";
        this.partial = "";
      }, timeoutMs);
      const done = (t: string) => {
        clearTimeout(timer);
        resolve(t);
      };
      this.waiters.push(done);
      this.ws.send(JSON.stringify({ type: "finalize" }));
    });
  }

  close() {
    if (this.closed) return;
    try {
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send("");
      setTimeout(() => this.ws.close(), 1500);
    } catch {
      /* noop */
    }
  }
}

export const sttAvailable = () => !!process.env.SONIOX_API_KEY;
