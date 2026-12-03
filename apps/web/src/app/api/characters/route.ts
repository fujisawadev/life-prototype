import { q, setSetting, type Profile } from "@cp/core";
import { randomUUID } from "node:crypto";

/** キャラを作る／更新する。作ったキャラを「いま話す相手」にする。 */
export async function POST(req: Request) {
  const body = (await req.json()) as { id?: string; preset?: string; profile: Profile; activate?: boolean };
  const id = body.id || `c-${randomUUID().slice(0, 8)}`;
  await q(
    `insert into characters (id, name, preset, profile, world_id) values ($1, $2, $3, $4, 'here')
     on conflict (id) do update set name = $2, profile = $4, updated_at = now()`,
    [id, body.profile.identity.name, body.preset ?? null, JSON.stringify(body.profile)],
  );
  if (body.activate !== false) await setSetting("activeCharacterId", id);
  return Response.json({ id });
}
