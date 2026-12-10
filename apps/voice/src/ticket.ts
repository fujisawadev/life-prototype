import { createHmac, timingSafeEqual } from "node:crypto";
import { q } from "@cp/core";

/**
 * web が発行した通行証（apps/web/src/lib/session.ts の voiceTicket）を確かめ、
 * そのキャラがその人のものかを返す。鍵（SESSION_SECRET か TEAM_PASSCODE）が voice にない間は確かめない（ログイン導入前の互換）。
 */
export async function ticketAllows(ticket: string | undefined, characterId: string): Promise<boolean> {
  const secret = process.env.SESSION_SECRET || process.env.TEAM_PASSCODE;
  if (!secret) return true;
  if (!ticket) return false;
  const i = ticket.lastIndexOf(".");
  if (i <= 0) return false;
  const userId = Number(ticket.slice(0, i));
  const sig = Buffer.from(ticket.slice(i + 1));
  const want = Buffer.from(createHmac("sha256", secret).update(`voice:${userId}`).digest("base64url"));
  if (!Number.isInteger(userId) || sig.length !== want.length || !timingSafeEqual(sig, want)) return false;
  const rows = await q(`select 1 from characters where id = $1 and owner_id = $2`, [characterId, userId]);
  return rows.length > 0;
}
