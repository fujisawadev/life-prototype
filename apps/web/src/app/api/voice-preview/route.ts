import { synthPcm, ttsAvailable, type Profile } from "@cp/core";

/** 16bit モノラル PCM に WAV の頭を付ける */
function wav(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVE", 8); h.write("fmt ", 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

/** 声の試聴。どのエンジンのキーもなければ 204 を返し、ブラウザの読み上げで代わりに鳴らす。 */
export async function POST(req: Request) {
  const { voice, text } = (await req.json()) as { voice: Profile["voice"]; text: string };
  if (!ttsAvailable()) return new Response(null, { status: 204 });
  try {
    const body = await synthPcm(text, voice, 24000);
    const pcm = Buffer.from(await new Response(body).arrayBuffer());
    return new Response(new Uint8Array(wav(pcm, 24000)), { headers: { "Content-Type": "audio/wav" } });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : String(e), { status: 502 });
  }
}
