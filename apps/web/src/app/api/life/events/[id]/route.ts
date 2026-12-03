import { q } from "@cp/core";

/** 暮らしの記録を1件消す（試作で、事実と違う「自分について言ったこと」などを取り除くため） */
export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const rows = await q<{ id: number }>(`delete from life_events where id = $1 returning id`, [Number(id)]);
  return Response.json({ ok: rows.length > 0 });
}
