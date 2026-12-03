import { getSettings, q } from "@cp/core";

/** 本体の画面に出た6桁の番号で、本体とキャラをひも付ける */
export async function POST(req: Request) {
  const { code, characterId } = (await req.json()) as { code: string; characterId?: string };
  const cid = characterId || (await getSettings()).activeCharacterId;
  const rows = await q<{ id: string }>(
    `update devices set activated_at = now(), character_id = $2 where activation_code = $1 returning id`,
    [String(code).trim(), cid],
  );
  if (!rows.length) return Response.json({ ok: false, message: "番号が見つかりません。本体の画面の番号をもう一度確かめてください" }, { status: 404 });
  return Response.json({ ok: true, deviceId: rows[0].id });
}

/** ひも付け済みの本体の話し相手を切り替える */
export async function PUT(req: Request) {
  const { deviceId, characterId } = (await req.json()) as { deviceId: string; characterId: string };
  await q(`update devices set character_id = $2 where id = $1`, [deviceId, characterId]);
  return Response.json({ ok: true });
}
