import { withUser } from "@/lib/auth";
import { eleven, fail } from "@/lib/eleven";

/** 試聴用に読ませる文（100文字以上が必要） */
const SAMPLE =
  "ねえねえ、ちょっと聞いて。今日ね、すごくどうでもいいことを調べてたんだけど、それが思ったよりおもしろくてさ。あとでゆっくり話すから、楽しみにしててね。ところで、きみは今日どんな一日だった？よかったら聞かせて。";

/**
 * 言葉で声を作る：説明から、声の候補を3つ作る（まだ保存しない）。
 * from があれば、その声を説明のとおりに作り変える（リミックス）。
 */
export const POST = withUser(async (_userId, req: Request) => {
  const { description, from } = (await req.json()) as { description: string; from?: string };
  if (!description || description.trim().length < 20) return Response.json({ message: "声の説明は20文字以上で書いてください" }, { status: 400 });
  const path = from ? `/v1/text-to-voice/${from.replace(/^el:/, "")}/remix` : "/v1/text-to-voice/design";
  const res = await eleven(`${path}?output_format=mp3_44100_64`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice_description: description.trim(), text: SAMPLE, ...(from ? {} : { model_id: "eleven_multilingual_ttv_v2" }) }),
  });
  if (!res.ok) return fail(res);
  const j = (await res.json()) as { previews: Array<{ generated_voice_id: string; audio_base_64: string; media_type: string }> };
  return Response.json({
    previews: j.previews.map((p) => ({ id: p.generated_voice_id, audio: `data:${p.media_type || "audio/mpeg"};base64,${p.audio_base_64}` })),
  });
});
