import { withUser } from "@/lib/auth";
import { eleven, fail } from "@/lib/eleven";

/** 選んだ候補を、名前を付けて声として保存する */
export const POST = withUser(async (_userId, req: Request) => {
  const { name, description, id } = (await req.json()) as { name: string; description: string; id: string };
  const res = await eleven("/v1/text-to-voice", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ voice_name: name.trim() || "Sotto の声", voice_description: description.trim(), generated_voice_id: id }),
  });
  if (!res.ok) return fail(res);
  const j = (await res.json()) as { voice_id: string };
  return Response.json({ name: `el:${j.voice_id}` });
});
