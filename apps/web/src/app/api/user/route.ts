import { q } from "@cp/core";
import { withUser } from "@/lib/auth";

export const PUT = withUser(async (userId, req: Request) => {
  const b = (await req.json()) as { name?: string; call_name?: string };
  await q(`update app_user set name = coalesce($1, name), call_name = coalesce($2, call_name) where id = $3`, [
    b.name ?? null,
    b.call_name ?? null,
    userId,
  ]);
  return Response.json({ ok: true });
});
