import { getSettings, heartbeat } from "@cp/core";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** 今すぐキャラを起こす（30分ごとの定期起床を待たずに試すため） */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { characterId?: string };
  const characterId = body.characterId || (await getSettings()).activeCharacterId;
  const actions = await heartbeat(characterId, { force: true });
  return Response.json({ actions });
}
