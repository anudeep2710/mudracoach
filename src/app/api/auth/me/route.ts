import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, getCurrentUser, SESSION_COOKIE } from "@/lib/auth";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

// GET /api/auth/me -> { user } or { user: null }
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await getCurrentUser(req);
    const res = NextResponse.json({ user });
    // A cookie that no longer maps to a session (expired, revoked, malformed) is removed here, so the
    // browser stops presenting it and route guards that only look for the cookie cannot loop.
    if (!user && req.cookies.has(SESSION_COOKIE)) clearSessionCookie(res);
    return res;
  });
}
