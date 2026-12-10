import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/session";

/**
 * ログインしていない人を止める。
 * 入れるのは LP（/）、ログイン（/login）、登録（/signup）、ログイン用の API だけ。
 * API は 401 を返し、ページはログインへ送る。
 */
const PUBLIC = [/^\/$/, /^\/login\/?$/, /^\/signup\/?$/, /^\/api\/auth\//];

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.some((r) => r.test(pathname))) return NextResponse.next();
  if (verifySession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) return NextResponse.json({ message: "ログインしてください" }, { status: 401 });
  const url = new URL("/login", req.url);
  url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // 画像・Next の静的ファイル・拡張子つきのファイル（public/ の中身）は通す
  matcher: ["/((?!_next/static|_next/image|favicon.ico|img/|.*\\.[a-zA-Z0-9]+$).*)"],
};
