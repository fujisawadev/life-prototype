import { q } from "@cp/core";
import { resolveCharacter, withUser } from "@/lib/auth";

export const GET = withUser(async (userId, req: Request) => {
  const url = new URL(req.url);
  const characterId = await resolveCharacter(userId, url.searchParams.get("characterId"));
  const rows = await q<{ id: number; kind: string; text: string; created_at: string }>(
    `select id, kind, text, created_at from memories where character_id = $1 and deleted_at is null order by created_at desc limit 200`,
    [characterId],
  );
  return Response.json({
    facts: rows.filter((r) => r.kind === "fact"),
    diary: rows.filter((r) => r.kind === "diary"),
    summaries: rows.filter((r) => r.kind === "summary"),
  });
});
