import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** セッションの署名と確認だけ（proxy からも使うので、DB や next/headers に依存しない） */
export const SESSION_COOKIE = "sotto_session";
export const MAX_AGE = 60 * 60 * 24 * 60; // 60日

/**
 * 署名の鍵。SESSION_SECRET → TEAM_PASSCODE → DATABASE_URL から作る、の順。
 * 社内試用は Cloudflare Access の内側なので、鍵を足さなくても動くようにしている。
 * （DATABASE_URL から作った鍵は voice には渡らないので、voice は通行証を確かめない）
 */
function secret(): string {
  const s = process.env.SESSION_SECRET || process.env.TEAM_PASSCODE;
  if (s) return s;
  const db = process.env.DATABASE_URL;
  if (db) return createHash("sha256").update(`sotto-session:${db}`).digest("base64url");
  throw new Error("SESSION_SECRET（または TEAM_PASSCODE、DATABASE_URL）が設定されていません");
}

const sign = (v: string) => createHmac("sha256", secret()).update(v).digest("base64url");

export function sessionToken(userId: number): string {
  const v = String(userId);
  return `${v}.${sign(v)}`;
}

export function verifySession(token: string | undefined): number | undefined {
  if (!token) return undefined;
  const i = token.lastIndexOf(".");
  if (i <= 0) return undefined;
  const v = token.slice(0, i);
  const sig = Buffer.from(token.slice(i + 1));
  const want = Buffer.from(sign(v));
  if (sig.length !== want.length || !timingSafeEqual(sig, want)) return undefined;
  const id = Number(v);
  return Number.isInteger(id) && id > 0 ? id : undefined;
}

/** ブラウザから voice（声の会話）につなぐときの通行証。voice は同じ鍵で確かめ、キャラの持ち主と照らし合わせる */
export function voiceTicket(userId: number): string {
  const v = `voice:${userId}`;
  return `${userId}.${sign(v)}`;
}
