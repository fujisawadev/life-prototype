import { heartbeat } from "@cp/core";
import { resolveCharacter, withUser } from "@/lib/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 今すぐキャラを起こす（30分ごとの定期起床を待たずに試すため） */
export const POST = withUser(async (userId, req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { characterId?: string };
  const characterId = await resolveCharacter(userId, body.characterId);
  const actions = await heartbeat(characterId, { force: true });
  return Response.json({ actions });
});
