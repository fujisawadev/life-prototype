import { q } from "@cp/core";

/** 本体への指示をためる。voice が数秒以内に、つながっている本体へ送る（今は「再起動して更新」だけ） */
export async function POST(req: Request) {
  const { deviceId, command } = (await req.json()) as { deviceId: string; command: string };
  if (command !== "reboot") return Response.json({ ok: false, message: "未対応の指示です" }, { status: 400 });
  await q(`update devices set pending_command = $2 where id = $1`, [deviceId, command]);
  return Response.json({ ok: true });
}
