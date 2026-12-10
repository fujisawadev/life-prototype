import { q } from "@cp/core";
import { resolveCharacter, withUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** 会話の記録だけを消して、出会う前に戻す（暮らしの記録は残す）。試作で何度も最初の出会いを試すため */
export const POST = withUser(async (userId, req: Request) => {
  const body = (await req.json().catch(() => ({}))) as { characterId?: string };
  const characterId = await resolveCharacter(userId, body.characterId);
  await q(`delete from turns where session_id in (select id from sessions where character_id = $1)`, [characterId]);
  await q(`delete from sessions where character_id = $1`, [characterId]);
  await q(`delete from memories where character_id = $1`, [characterId]);
  await q(`delete from requests where character_id = $1`, [characterId]);
  await q(`delete from life_events where character_id = $1 and kind in ('talk', 'self')`, [characterId]);
  await q(
    `update characters set state = state - 'stage' - 'talkDays' - 'lastTalkedAt' - 'totalTurns', updated_at = now() where id = $1`,
    [characterId],
  );
  await q(`update app_user set name = 'あなた', call_name = '' where id = $1`, [userId]);
  return Response.json({ ok: true });
});
