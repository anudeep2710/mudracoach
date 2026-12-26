import { NextRequest, NextResponse } from "next/server";

// Kept in step with SESSION_COOKIE in lib/auth.ts, which cannot be imported here (it uses Node crypto).
const SESSION_COOKIE = "mudra_session";

/**
 * Guard for private pages. A request with no well-formed session cookie never reaches the page: it goes
 * to the sign-in form on the landing page and comes back to `next` after signing in.
 * The cookie is only checked for presence here; the page and every API route still verify it against
 * the database, and /api/auth/me clears a cookie that has expired, so this cannot loop.
 */
export function middleware(req: NextRequest) {
  const token = req.cookies.get(SESSION_COOKIE)?.value;
  if (token && /^[a-f0-9]{64}$/.test(token)) return NextResponse.next();

  const url = req.nextUrl.clone();
  url.pathname = "/";
  url.search = "";
  url.searchParams.set("auth", "signin");
  url.searchParams.set("next", req.nextUrl.pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/diagnostics/:path*"],
};
