import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { q } from "@cp/core";
import { MAX_AGE, SESSION_COOKIE, sessionToken, verifySession } from "./session";

export { SESSION_COOKIE, verifySession };

/**
 * 社内試用のための最低限のログイン。
 * - 登録：ID・パスワード・チームの合言葉（環境変数 TEAM_PASSCODE）。合言葉を知っている人だけが作れる
 * - ログイン：ID・パスワード
 * - セッションは署名つきの cookie（ユーザー id と署名だけ。秘密の鍵は SESSION_SECRET）
 * 製品の認証（メール確認、パスワード再設定、外部ログイン）は別に作る。
 */
export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `${salt.toString("base64url")}.${scryptSync(pw, salt, 32).toString("base64url")}`;
}

export function checkPassword(pw: string, stored: string | null): boolean {
  if (!stored) return false;
  const [salt, hash] = stored.split(".");
  if (!salt || !hash) return false;
  const got = scryptSync(pw, Buffer.from(salt, "base64url"), 32);
  const want = Buffer.from(hash, "base64url");
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function setSessionCookie(userId: number) {
  (await cookies()).set(SESSION_COOKIE, sessionToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** ログインしている人の id。いなければ undefined */
export async function currentUserId(): Promise<number | undefined> {
  return verifySession((await cookies()).get(SESSION_COOKIE)?.value);
}

/** API の頭で呼ぶ。ログインしていなければ 401 を返す Response を投げる */
export async function requireUser(): Promise<number> {
  const id = await currentUserId();
  if (!id) throw Response.json({ message: "ログインしてください" }, { status: 401 });
  return id;
}

/** その人のキャラか。違えば 404 を投げる */
export async function requireOwnCharacter(userId: number, characterId: string): Promise<string> {
  const rows = await q<{ id: string }>(`select id from characters where id = $1 and owner_id = $2`, [characterId, userId]);
  if (!rows.length) throw Response.json({ message: "キャラが見つかりません" }, { status: 404 });
  return characterId;
}

/** 指定がなければ、その人が「いま話している」キャラ（なければ最初に作ったキャラ） */
export async function resolveCharacter(userId: number, characterId?: string | null): Promise<string> {
  if (characterId) return requireOwnCharacter(userId, characterId);
  const rows = await q<{ id: string }>(
    `select c.id from characters c join app_user u on u.id = c.owner_id
      where c.owner_id = $1
      order by (c.id = u.active_character_id) desc, c.created_at asc limit 1`,
    [userId],
  );
  if (!rows.length) throw Response.json({ message: "まだキャラがいません" }, { status: 404 });
  return rows[0].id;
}

/** その人の本体か。違えば 404 を投げる */
export async function requireOwnDevice(userId: number, deviceId: string): Promise<string> {
  const rows = await q<{ id: string }>(
    `select d.id from devices d join characters c on c.id = d.character_id where d.id = $1 and c.owner_id = $2`,
    [deviceId, userId],
  );
  if (!rows.length) throw Response.json({ message: "本体が見つかりません" }, { status: 404 });
  return deviceId;
}

/** Route Handler を包む。投げられた Response はそのまま返す */
export function withUser<A extends unknown[]>(fn: (userId: number, ...args: A) => Promise<Response>) {
  return async (...args: A): Promise<Response> => {
    try {
      return await fn(await requireUser(), ...args);
    } catch (e) {
      if (e instanceof Response) return e;
      throw e;
    }
  };
}
