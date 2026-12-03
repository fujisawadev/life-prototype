import { getSettings, q } from "@cp/core";

export const dynamic = "force-dynamic";

/** 会話の流れ（本体・web・キャラからの話しかけを1本に並べる） */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const characterId = url.searchParams.get("characterId") || (await getSettings()).activeCharacterId;
  const rows = await q<{ id: number; session_id: number; role: string; text: string; created_at: string; source: string }>(
    `select t.id, t.session_id, t.role, t.text, t.created_at, s.source from turns t join sessions s on s.id = t.session_id
     where s.character_id = $1 order by t.id desc limit 150`,
    [characterId],
  );
  return Response.json({ messages: rows.reverse() });
}
