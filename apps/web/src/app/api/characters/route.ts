import { ensureCore, q, type Profile } from "@cp/core";
import { randomUUID } from "node:crypto";
import { requireOwnCharacter, withUser } from "@/lib/auth";

/** キャラを作る／更新する。作ったキャラを「いま話す相手」にする。 */
export const POST = withUser(async (userId, req: Request) => {
  const body = (await req.json()) as { id?: string; preset?: string; profile: Profile; activate?: boolean };
  // 性格は芯だけで決める。芯のない子には、旧つまみから芯を持たせる
  body.profile = ensureCore(body.profile);
  if (body.id) {
    await requireOwnCharacter(userId, body.id);
    await q(`update characters set name = $2, profile = $3, updated_at = now() where id = $1`, [
      body.id,
      body.profile.identity.name,
      JSON.stringify(body.profile),
    ]);
  }
  const id = body.id || `c-${randomUUID().slice(0, 8)}`;
  if (!body.id) {
    await q(
      `insert into characters (id, name, preset, profile, world_id, owner_id) values ($1, $2, $3, $4, 'here', $5)`,
      [id, body.profile.identity.name, body.preset ?? null, JSON.stringify(body.profile), userId],
    );
  }
  if (body.activate !== false) await q(`update app_user set active_character_id = $2 where id = $1`, [userId, id]);
  return Response.json({ id });
});
