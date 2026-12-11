import { getSettings, listCharacters, PRESETS, q, VOICES } from "@cp/core";
import { withUser } from "@/lib/auth";
import { voiceTicket } from "@/lib/session";

/** 画面に必要なもの一式。キャラ・本体・名前は、ログインしている人の分だけ */
export const GET = withUser(async (userId) => {
  const [characters, settings, users, devices] = await Promise.all([
    listCharacters(userId),
    getSettings(),
    q<{ login: string | null; name: string; call_name: string; active_character_id: string | null }>(
      `select login, name, call_name, active_character_id from app_user where id = $1`,
      [userId],
    ),
    q(
      `select d.id, d.character_id, d.activation_code, d.activated_at, d.last_seen_at, d.online, d.pending_command,
              d.info->'application'->>'version' as fw_version, d.info->'board'->>'type' as fw_board
         from devices d join characters c on c.id = d.character_id
        where c.owner_id = $1
        order by d.last_seen_at desc nulls last`,
      [userId],
    ),
  ]);
  const u = users[0];
  // 「いま話す相手」は人ごと。設定のほかの項目（モデルなど）は全体で共通（試作の調整用）
  const active = characters.find((c) => c.id === u?.active_character_id)?.id ?? characters[0]?.id ?? "";
  return Response.json({
    characters,
    settings: { ...settings, activeCharacterId: active },
    user: { login: u?.login ?? "", name: u?.name ?? "", call_name: u?.call_name ?? "" },
    devices,
    presets: PRESETS.map((p) => ({ id: p.id, label: p.label, tagline: p.tagline, profile: p.profile })),
    voices: VOICES.map((v) => ({
      ...v,
      available:
        v.provider === "azure"
          ? !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION)
          : !!process.env.SONIOX_API_KEY,
    })),
    voiceWs: process.env.VOICE_WS_URL || process.env.NEXT_PUBLIC_VOICE_WS || "",
    voiceTicket: voiceTicket(userId),
  });
});
