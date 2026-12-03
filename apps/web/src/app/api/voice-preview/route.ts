import { resolveVoice, type Profile } from "@cp/core";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const pct = (n: number) => `${n >= 0 ? "+" : ""}${Math.round(n)}%`;

/** 声の試聴。どちらのキーもなければ 204 を返し、ブラウザの読み上げで代わりに鳴らす。 */
export async function POST(req: Request) {
  const { voice, text } = (await req.json()) as { voice: Profile["voice"]; text: string };
  const available = {
    azure: !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION),
    soniox: !!process.env.SONIOX_API_KEY,
  };
  const v = resolveVoice(voice, available);
  if (!v) return new Response(null, { status: 204 });

  if (v.provider === "soniox") {
    const res = await fetch("https://tts-rt.soniox.com/tts", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.SONIOX_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.SONIOX_TTS_MODEL || "tts-rt-v2",
        language: "ja",
        voice: v.voice.name,
        audio_format: "wav",
        sample_rate: 24000,
        speed: Math.min(1.3, Math.max(0.7, 1 + v.voice.rate / 100)),
        text,
      }),
    });
    if (!res.ok) return new Response(await res.text(), { status: 502 });
    return new Response(res.body, { headers: { "Content-Type": "audio/wav" } });
  }

  const inner = `<prosody rate="${pct(v.voice.rate)}" pitch="${pct(v.voice.pitch)}">${esc(text)}</prosody>`;
  const body = v.voice.style ? `<mstts:express-as style="${esc(v.voice.style)}">${inner}</mstts:express-as>` : inner;
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="ja-JP"><voice name="${esc(v.voice.name)}">${body}</voice></speak>`;
  const res = await fetch(`https://${process.env.AZURE_SPEECH_REGION}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "riff-24khz-16bit-mono-pcm",
      "User-Agent": "companion-prototype",
    },
    body: ssml,
  });
  if (!res.ok) return new Response(await res.text(), { status: 502 });
  return new Response(res.body, { headers: { "Content-Type": "audio/wav" } });
}
