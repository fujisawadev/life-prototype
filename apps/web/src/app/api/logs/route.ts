import { q } from "@cp/core";
import { withUser } from "@/lib/auth";

/** 自分のキャラとの会話の記録と費用 */
export const GET = withUser(async (userId) => {
  const turns = await q(
    `select t.id, t.session_id, t.role, t.text, t.metrics, t.created_at, s.source, s.character_id
       from turns t join sessions s on s.id = t.session_id join characters c on c.id = s.character_id
      where c.owner_id = $1
      order by t.id desc limit 120`,
    [userId],
  );
  const totals = await q<{ cost: number; turns: number }>(
    `select coalesce(sum((t.metrics->>'costUsd')::float), 0) as cost, count(*)::int as turns
       from turns t join sessions s on s.id = t.session_id join characters c on c.id = s.character_id
      where t.role = 'assistant' and c.owner_id = $1`,
    [userId],
  );
  return Response.json({ turns, totals: totals[0] });
});
