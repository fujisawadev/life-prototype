import { q } from "@cp/core";
import { requireOwnCharacter, requireOwnDevice, resolveCharacter, withUser } from "@/lib/auth";

/** 本体が知らせた6桁の番号で、本体とキャラ（自分のキャラ）をひも付ける */
export const POST = withUser(async (userId, req: Request) => {
  const { code, characterId } = (await req.json()) as { code: string; characterId?: string };
  const cid = await resolveCharacter(userId, characterId);
  const rows = await q<{ id: string }>(
    `update devices set activated_at = now(), character_id = $2 where activation_code = $1 returning id`,
    [String(code).trim(), cid],
  );
  if (!rows.length) return Response.json({ ok: false, message: "番号が見つかりません。本体が知らせた番号をもう一度確かめてください" }, { status: 404 });
  return Response.json({ ok: true, deviceId: rows[0].id });
});

/** ひも付け済みの本体の話し相手を切り替える（自分の本体と自分のキャラのあいだだけ） */
export const PUT = withUser(async (userId, req: Request) => {
  const { deviceId, characterId } = (await req.json()) as { deviceId: string; characterId: string };
  await requireOwnDevice(userId, deviceId);
  await requireOwnCharacter(userId, characterId);
  await q(`update devices set character_id = $2 where id = $1`, [deviceId, characterId]);
  return Response.json({ ok: true });
});
