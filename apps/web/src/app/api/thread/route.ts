import { q } from "@cp/core";
import { resolveCharacter, withUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** 会話の流れ（本体・web・キャラからの話しかけを1本に並べる） */
export const GET = withUser(async (userId, req: Request) => {
  const url = new URL(req.url);
  const characterId = await resolveCharacter(userId, url.searchParams.get("characterId"));
  const rows = await q<{ id: number; session_id: number; role: string; text: string; created_at: string; source: string }>(
    `select t.id, t.session_id, t.role, t.text, t.created_at, s.source from turns t join sessions s on s.id = t.session_id
     where s.character_id = $1 order by t.id desc limit 150`,
    [characterId],
  );
  return Response.json({ messages: rows.reverse() });
});
