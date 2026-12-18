import { synthPcm, ttsAvailable, type Profile } from "@cp/core";

export { ttsAvailable };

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

/**
 * 文字を声にする。16bit モノラルの生 PCM を、届いた順に流す。
 * エンジンの選び方と演技タグの扱いは @cp/core の synthPcm を参照。
 */
export async function* synth(text: string, voice: Profile["voice"], sampleRate: 16000 | 24000 = 24000) {
  yield* evenBytes(await synthPcm(text, voice, sampleRate));
}
