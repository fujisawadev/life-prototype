import { getSettings, q, setSetting, type Settings } from "@cp/core";
import { requireOwnCharacter, withUser } from "@/lib/auth";

/**
 * 設定を変える。「いま話す相手」（activeCharacterId）は人ごとに持つ。
 * ほかの項目（モデル、セーフティーモード、話しかけ判定など）は全体で共通（試作の調整用）。
 */
export const PUT = withUser(async (userId, req: Request) => {
  const patch = (await req.json()) as Partial<Settings>;
  const { activeCharacterId, firmwareLatest: _ignored, ...rest } = patch;
  if (activeCharacterId) {
    await requireOwnCharacter(userId, activeCharacterId);
    await q(`update app_user set active_character_id = $2 where id = $1`, [userId, activeCharacterId]);
  }
  for (const [k, v] of Object.entries(rest)) {
    await setSetting(k as keyof Settings, v as never);
  }
  const u = await q<{ active_character_id: string | null }>(`select active_character_id from app_user where id = $1`, [userId]);
  return Response.json({ ...(await getSettings()), activeCharacterId: u[0]?.active_character_id ?? activeCharacterId ?? "" });
});
