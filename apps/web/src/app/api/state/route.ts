import { getSettings, listCharacters, PRESETS, q, VOICES } from "@cp/core";

export async function GET() {
  const [characters, settings, users, devices] = await Promise.all([
    listCharacters(),
    getSettings(),
    q<{ name: string; call_name: string }>(`select name, call_name from app_user where id = 1`),
    q(`select id, character_id, activation_code, activated_at, last_seen_at, online, pending_command, info->'application'->>'version' as fw_version from devices order by last_seen_at desc nulls last`),
  ]);
  return Response.json({
    characters,
    settings,
    user: users[0] ?? { name: "", call_name: "" },
    devices,
    presets: PRESETS.map((p) => ({ id: p.id, label: p.label, tagline: p.tagline, profile: p.profile })),
    voices: VOICES.map((v) => ({
      ...v,
      available:
        v.provider === "azure"
          ? !!(process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION)
          : !!process.env.SONIOX_API_KEY,
    })),
    voiceWs: process.env.NEXT_PUBLIC_VOICE_WS ?? "",
  });
}
