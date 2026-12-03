import { advanceWorld, getSettings, skipTime, worldOfCharacter } from "@cp/core";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** 時間を早送りする（minutes=0 なら、今の時刻まで生活を追いつかせるだけ） */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { minutes?: number; characterId?: string };
  const characterId = body.characterId || (await getSettings()).activeCharacterId;
  const world = await worldOfCharacter(characterId);
  if (!world) return Response.json({ message: "世界が見つかりません" }, { status: 404 });
  const minutes = Math.max(0, Math.min(48 * 60, Number(body.minutes) || 0));
  const created = minutes > 0 ? await skipTime(world.id, minutes) : await advanceWorld(world.id, { force: true });
  return Response.json({ created });
}
