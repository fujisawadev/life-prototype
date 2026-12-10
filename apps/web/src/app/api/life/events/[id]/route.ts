import { q } from "@cp/core";
import { withUser } from "@/lib/auth";

/** 暮らしの記録を1件消す（試作で、事実と違う「自分について言ったこと」などを取り除くため） */
export const DELETE = withUser(async (userId, _req: Request, ctx: { params: Promise<{ id: string }> }) => {
  const { id } = await ctx.params;
  const rows = await q<{ id: number }>(
    `delete from life_events where id = $1 and character_id in (select id from characters where owner_id = $2) returning id`,
    [Number(id), userId],
  );
  return Response.json({ ok: rows.length > 0 });
});
