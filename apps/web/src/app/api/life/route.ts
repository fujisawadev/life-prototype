import { getWeather, jst, listNotes, openRequests, q, seasonOf, soulOf, weatherText, worldOfCharacter, type LifeEvent } from "@cp/core";

import { resolveCharacter, withUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** キャラの今・ノート・記録 */
export const GET = withUser(async (userId, req: Request) => {
  const url = new URL(req.url);
  const characterId = await resolveCharacter(userId, url.searchParams.get("characterId"));
  const world = await worldOfCharacter(characterId);
  if (!world) return Response.json({ world: null, events: [], notes: [] });
  const now = new Date();
  const [events, chars, notes, weather, history, requests] = await Promise.all([
    q<LifeEvent>(
      `select id, character_id, world_time, kind, text from life_events where character_id = $1 order by world_time desc, id desc limit 200`,
      [characterId],
    ),
    q<{ state: Record<string, unknown> }>(`select state from characters where id = $1`, [characterId]),
    listNotes(characterId),
    getWeather(world.setting.location),
    q<{ at: string; cause: string; inner: Record<string, unknown> }>(
      `select at, cause, snapshot as "inner" from inner_history where character_id = $1 order by at desc limit 40`,
      [characterId],
    ),
    openRequests(characterId),
  ]);
  return Response.json({
    world: {
      name: world.name,
      location: world.setting.location.name,
      nowLabel: jst(now).label,
      season: seasonOf(jst(now).date),
      weather: weatherText(world.setting.location, weather),
    },
    soul: soulOf(characterId),
    state: chars[0]?.state ?? {},
    notes,
    requests: requests.map((r) => ({ ...r, dueLabel: r.due_at ? jst(r.due_at).label : "" })),
    events,
    history,
  });
});
