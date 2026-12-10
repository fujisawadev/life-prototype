import { q } from "@cp/core";
import { checkPassword, setSessionCookie } from "@/lib/auth";

/** ID とパスワードでログインする */
export async function POST(req: Request) {
  const { login, password } = (await req.json()) as { login?: string; password?: string };
  const id = String(login ?? "").trim().toLowerCase();
  const rows = await q<{ id: number; password_hash: string | null }>(`select id, password_hash from app_user where login = $1`, [id]);
  if (!rows.length || !checkPassword(String(password ?? ""), rows[0].password_hash)) {
    return Response.json({ message: "ID かパスワードが違います" }, { status: 401 });
  }
  await setSessionCookie(rows[0].id);
  const chars = await q(`select 1 from characters where owner_id = $1 limit 1`, [rows[0].id]);
  return Response.json({ ok: true, hasCharacter: chars.length > 0 });
}
