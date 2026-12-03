import { q } from "@cp/core";

export async function GET() {
  const turns = await q(
    `select t.id, t.session_id, t.role, t.text, t.metrics, t.created_at, s.source, s.character_id
       from turns t join sessions s on s.id = t.session_id
      order by t.id desc limit 120`,
  );
  const totals = await q<{ cost: number; turns: number }>(
    `select coalesce(sum((metrics->>'costUsd')::float), 0) as cost, count(*)::int as turns from turns where role = 'assistant'`,
  );
  return Response.json({ turns, totals: totals[0] });
}
