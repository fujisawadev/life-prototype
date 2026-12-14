import { withUser } from "@/lib/auth";
import { eleven, elevenReady, fail } from "@/lib/eleven";

type V = { voice_id: string; name: string; category: string; description: string | null };

/** 自分で作った声（言葉で作った声・録音から作った声）の一覧 */
export const GET = withUser(async () => {
  if (!elevenReady()) return Response.json({ voices: [] });
  const res = await eleven("/v2/voices?voice_type=personal&page_size=100&sort=created_at_unix&sort_direction=desc");
  if (!res.ok) return fail(res);
  const j = (await res.json()) as { voices: V[] };
  return Response.json({
    voices: j.voices.map((v) => ({ name: `el:${v.voice_id}`, label: v.name, category: v.category, description: v.description ?? "" })),
  });
});

/** 作った声を消す */
export const DELETE = withUser(async (_userId, req: Request) => {
  const id = (new URL(req.url).searchParams.get("name") ?? "").replace(/^el:/, "");
  if (!id) return Response.json({ message: "name がありません" }, { status: 400 });
  const res = await eleven(`/v1/voices/${id}`, { method: "DELETE" });
  if (!res.ok) return fail(res);
  return Response.json({ ok: true });
});
