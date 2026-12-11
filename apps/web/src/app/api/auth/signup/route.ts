import { q } from "@cp/core";
import { hashPassword, setSessionCookie } from "@/lib/auth";

/**
 * 合言葉が要るか。TEAM_PASSCODE があっても、Cloudflare Access を通ってきた人（社内の認証済み）には聞かない。
 * Access は通した要求に Cf-Access-Authenticated-User-Email を付ける（/api/auth は Bypass にしない前提）。
 */
const needPasscode = (req: Request) =>
  Boolean(process.env.TEAM_PASSCODE) && !req.headers.get("cf-access-authenticated-user-email");

/** 登録にチームの合言葉が要るか（登録画面が欄を出すかどうかに使う） */
export function GET(req: Request) {
  return Response.json({ passcode: needPasscode(req) });
}

/**
 * アカウントを作る。TEAM_PASSCODE が設定されていれば、その合言葉を知っている人だけ。
 * 設定がないとき、または Cloudflare Access を通ってきたときは、合言葉なしで作れる。
 * ログイン導入前のデータ（id=1）が残っていれば、最初に登録した人がそれを引き継ぐ。
 */
export async function POST(req: Request) {
  const { login, password, passcode } = (await req.json()) as { login?: string; password?: string; passcode?: string };
  const team = process.env.TEAM_PASSCODE;
  if (needPasscode(req) && String(passcode ?? "") !== team) return Response.json({ message: "合言葉が違います" }, { status: 403 });
  const id = String(login ?? "").trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,32}$/.test(id)) {
    const bad = [...new Set(id.replace(/[a-z0-9._-]/g, ""))].join(" ");
    return Response.json(
      { message: bad ? `ID に使えない文字（${bad}）が入っています。半角の英数字と . _ - だけにしてください` : "ID は2〜32文字にしてください" },
      { status: 400 },
    );
  }
  if (String(password ?? "").length < 8) return Response.json({ message: "パスワードは8文字以上にしてください" }, { status: 400 });
  const taken = await q(`select 1 from app_user where login = $1`, [id]);
  if (taken.length) return Response.json({ message: "その ID はもう使われています" }, { status: 409 });
  const hash = hashPassword(String(password));
  const claimed = await q<{ id: number }>(
    `update app_user set login = $1, password_hash = $2 where id = 1 and login is null returning id`,
    [id, hash],
  );
  const userId =
    claimed[0]?.id ??
    (
      await q<{ id: number }>(
        `insert into app_user (id, login, password_hash) values ((select coalesce(max(id), 0) + 1 from app_user), $1, $2) returning id`,
        [id, hash],
      )
    )[0].id;
  await setSessionCookie(userId);
  const chars = await q(`select 1 from characters where owner_id = $1 limit 1`, [userId]);
  return Response.json({ ok: true, hasCharacter: chars.length > 0 });
}
