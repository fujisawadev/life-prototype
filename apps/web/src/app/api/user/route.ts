import { q } from "@cp/core";

export async function PUT(req: Request) {
  const b = (await req.json()) as { name?: string; call_name?: string };
  await q(`update app_user set name = coalesce($1, name), call_name = coalesce($2, call_name) where id = 1`, [
    b.name ?? null,
    b.call_name ?? null,
  ]);
  return Response.json({ ok: true });
}
