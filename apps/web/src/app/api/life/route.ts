import { getSettings, jst, q, seasonOf, weatherOf, worldNow, worldOfCharacter, type LifeEvent } from "@cp/core";

export const dynamic = "force-dynamic";

/** キャラの暮らしの記録と、世界の今 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const characterId = url.searchParams.get("characterId") || (await getSettings()).activeCharacterId;
  const world = await worldOfCharacter(characterId);
  if (!world) return Response.json({ world: null, events: [] });
  const now = worldNow(world);
  const today = jst(now).date;
  const [events, chars] = await Promise.all([
    q<LifeEvent>(
      `select id, character_id, world_time, kind, text from life_events where character_id = $1 order by world_time desc, id desc limit 200`,
      [characterId],
    ),
    q<{ state: Record<string, unknown> }>(`select state from characters where id = $1`, [characterId]),
  ]);
  return Response.json({
    world: {
      id: world.id,
      name: world.name,
      setting: world.setting,
      offsetMinutes: world.time_offset_minutes,
      now: now.toISOString(),
      nowLabel: jst(now).label,
      weather: weatherOf(world.id, today),
      season: seasonOf(today),
    },
    state: chars[0]?.state ?? {},
    events,
  });
}
