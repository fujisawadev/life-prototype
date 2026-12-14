import { resolveVoice, speechForTts, stripSpeechTags, type Profile } from "@cp/core";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(0)}%`;

const providers = () => ({
  azure: !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
  soniox: !!process.env.SONIOX_API_KEY,
});

/** 声を出せるか（Soniox か Azure のどちらかがあればよい） */
export const ttsAvailable = () => {
  const p = providers();
  return p.azure || p.soniox;
};

export function ssml(text: string, voice: Profile["voice"]): string {
  const inner = `<prosody rate="${pct(voice.rate)}" pitch="${pct(voice.pitch)}">${esc(text)}</prosody>`;
  const body = voice.style ? `<mstts:express-as style="${esc(voice.style)}">${inner}</mstts:express-as>` : inner;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="ja-JP"><voice name="${esc(voice.name)}">${body}</voice></speak>`;
}

async function* evenBytes(body: ReadableStream<Uint8Array>) {
  let carry: Buffer | null = null;
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    let buf = Buffer.from(chunk);
    if (carry) {
      buf = Buffer.concat([carry, buf]);
      carry = null;
    }
    // 16bit なので偶数バイトにそろえる
    if (buf.length % 2) {
      carry = buf.subarray(buf.length - 1);
      buf = buf.subarray(0, buf.length - 1);
    }
    if (buf.length) yield buf;
  }
}

async function azureTts(text: string, voice: Profile["voice"], sampleRate: 16000 | 24000) {
  const region = process.env.AZURE_SPEECH_REGION!;
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": sampleRate === 24000 ? "raw-24khz-16bit-mono-pcm" : "raw-16khz-16bit-mono-pcm",
      "User-Agent": "companion-prototype",
    },
    body: ssml(text, voice),
  });
  if (!res.ok || !res.body) throw new Error(`Azure TTS ${res.status}: ${await res.text().catch(() => "")}`);
  return res.body;
}

async function sonioxTts(text: string, voice: Profile["voice"], sampleRate: 16000 | 24000) {
  const speed = Math.min(1.3, Math.max(0.7, 1 + voice.rate / 100));
  const res = await fetch("https://tts-rt.soniox.com/tts", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.SONIOX_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.SONIOX_TTS_MODEL || "tts-rt-v2",
      language: "ja",
      voice: voice.name,
      audio_format: "pcm_s16le",
      sample_rate: sampleRate,
      speed,
      text,
    }),
  });
  if (!res.ok || !res.body) throw new Error(`Soniox TTS ${res.status}: ${await res.text().catch(() => "")}`);
  return res.body;
}

/**
 * 文字を声にする。16bit モノラルの生 PCM を、届いた順に流す。
 * キャラの声が Azure の声でも、Azure の鍵がなければ Soniox の近い声に置き換える（逆も同じ）。
 */
export async function* synth(text: string, voice: Profile["voice"], sampleRate: 16000 | 24000 = 24000) {
  const v = resolveVoice(voice, providers());
  if (!v) throw new Error("音声合成のキーがありません");
  // 演技タグは Soniox だけが解釈する。Azure では取り除く
  const body = v.provider === "azure" ? await azureTts(stripSpeechTags(text), v.voice, sampleRate) : await sonioxTts(speechForTts(text), v.voice, sampleRate);
  yield* evenBytes(body);
}
