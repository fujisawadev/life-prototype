import { q } from "@cp/core";
import { withUser } from "@/lib/auth";

export const DELETE = withUser(async (userId, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  await q(
    `update memories set deleted_at = now() where id = $1 and character_id in (select id from characters where owner_id = $2)`,
    [Number(id), userId],
  );
  return Response.json({ ok: true });
});
