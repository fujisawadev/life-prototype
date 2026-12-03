import { q } from "@cp/core";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  await q(`update memories set deleted_at = now() where id = $1`, [Number(id)]);
  return Response.json({ ok: true });
}
