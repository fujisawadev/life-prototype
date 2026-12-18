/**
 * 文字を声にする（TTS）。本体（voice）と、アプリの試聴（web）の両方から使う。
 * エンジン：Soniox（既定）、ElevenLabs、Fish Audio、Azure。キーがあるものだけ使える。
 * どのエンジンも 16bit モノラルの生 PCM を、届いた順に返す。
 */
import { resolveVoice, type TtsProvider } from "./presets";
import { speechForTts, stripSpeechTags } from "./persona";
import type { Profile } from "./types";

export type SampleRate = 16000 | 24000;

/** いまのサーバーで使えるエンジン */
export const ttsProviders = (): Record<TtsProvider, boolean> => ({
  soniox: !!process.env.SONIOX_API_KEY,
  azure: !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
  elevenlabs: !!process.env.ELEVENLABS_API_KEY,
  fish: !!process.env.FISH_API_KEY,
});

/** 声を出せるか（どれか1つのエンジンのキーがあればよい） */
export const ttsAvailable = () => Object.values(ttsProviders()).some(Boolean);

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
const pct = (n: number) => `${n >= 0 ? "+" : ""}${n.toFixed(0)}%`;
/** rate（-30〜+30 の％）を、各社の速さの倍率に */
const speedOf = (rate: number, min: number, max: number) => Math.min(max, Math.max(min, 1 + rate / 100));

export function ssml(text: string, voice: Profile["voice"]): string {
  const inner = `<prosody rate="${pct(voice.rate)}" pitch="${pct(voice.pitch)}">${esc(text)}</prosody>`;
  const body = voice.style ? `<mstts:express-as style="${esc(voice.style)}">${inner}</mstts:express-as>` : inner;
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="ja-JP"><voice name="${esc(voice.name)}">${body}</voice></speak>`;
}

async function ok(res: Response, who: string): Promise<ReadableStream<Uint8Array>> {
  if (!res.ok || !res.body) throw new Error(`${who} TTS ${res.status}: ${await res.text().catch(() => "")}`);
  return res.body;
}

function azureTts(text: string, voice: Profile["voice"], sampleRate: SampleRate) {
  return fetch(`https://${process.env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": sampleRate === 24000 ? "raw-24khz-16bit-mono-pcm" : "raw-16khz-16bit-mono-pcm",
      "User-Agent": "companion-prototype",
    },
    body: ssml(text, voice),
  }).then((r) => ok(r, "Azure"));
}

function sonioxTts(text: string, voice: Profile["voice"], sampleRate: SampleRate) {
  return fetch("https://tts-rt.soniox.com/tts", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.SONIOX_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.SONIOX_TTS_MODEL || "tts-rt-v2",
      language: "ja",
      voice: voice.name,
      audio_format: "pcm_s16le",
      sample_rate: sampleRate,
      speed: speedOf(voice.rate, 0.7, 1.3),
      text,
    }),
  }).then((r) => ok(r, "Soniox"));
}

/**
 * ElevenLabs：声の名前は "el:<voice_id>"。速さ重視の v4 Turbo を既定にする。
 * 訛り（voice.accent）：
 * - "katakoto"：1つ前の世代の速いモデルに、言語を指定せずに読ませる。漢字の読みや抑揚が日本語らしくなくなる
 * - そのほか：v4 の演技タグ [strong X accent] を文の頭に付ける（効き方は声によってばらつく）
 */
function elevenTts(text: string, voice: Profile["voice"], sampleRate: SampleRate) {
  const id = voice.name.slice("el:".length);
  const accent = (voice.accent ?? "").trim();
  const katakoto = accent === "katakoto";
  const body: Record<string, unknown> = {
    model_id: katakoto ? "eleven_flash_v2_5" : process.env.ELEVENLABS_TTS_MODEL || "eleven_v4_turbo",
    text: (accent && !katakoto ? `[strong ${accent} accent] ` : "") + text.replace(/\[whispering\]/g, "[whispers]"),
    voice_settings: {
      speed: speedOf(voice.rate, 0.7, 1.2),
      ...(voice.stability !== undefined ? { stability: Math.min(1, Math.max(0, voice.stability)) } : {}),
    },
  };
  if (!katakoto) body.language_code = "ja";
  return fetch(`https://api.elevenlabs.io/v1/text-to-speech/${id}/stream?output_format=pcm_${sampleRate}`, {
    method: "POST",
    headers: { "xi-api-key": process.env.ELEVENLABS_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).then((r) => ok(r, "ElevenLabs"));
}

/** Fish Audio：声の名前は "fish:<reference_id>"。latency=balanced で、最初の音を早く返す */
function fishTts(text: string, voice: Profile["voice"], sampleRate: SampleRate) {
  return fetch("https://api.fish.audio/v1/tts", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.FISH_API_KEY}`,
      "Content-Type": "application/json",
      model: process.env.FISH_TTS_MODEL || "s3-pro",
    },
    body: JSON.stringify({
      text,
      reference_id: voice.name.slice("fish:".length),
      format: "pcm",
      sample_rate: sampleRate,
      latency: "balanced",
      prosody: { speed: speedOf(voice.rate, 0.7, 1.3) },
    }),
  }).then((r) => ok(r, "Fish"));
}

/**
 * 文字を声にして、生 PCM のストリームを返す。
 * 演技タグ（[laughs] など）は Soniox・ElevenLabs・Fish が解釈する。Azure では取り除く。
 */
export async function synthPcm(text: string, voice: Profile["voice"], sampleRate: SampleRate = 24000) {
  const v = resolveVoice(voice, ttsProviders());
  if (!v) throw new Error("音声合成のキーがありません");
  switch (v.provider) {
    case "azure":
      return azureTts(stripSpeechTags(text), v.voice, sampleRate);
    case "elevenlabs":
      return elevenTts(speechForTts(text), v.voice, sampleRate);
    case "fish":
      return fishTts(speechForTts(text), v.voice, sampleRate);
    default:
      return sonioxTts(speechForTts(text), v.voice, sampleRate);
  }
}
