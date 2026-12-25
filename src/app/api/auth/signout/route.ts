import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, getSessionToken, revokeSession } from "@/lib/auth";

export const dynamic = "force-dynamic";

// POST /api/auth/signout — revokes the current session token and clears the cookie.
export async function POST(req: NextRequest) {
  const res = NextResponse.json({ ok: true });
  // Clear the cookie no matter what, so the browser is signed out even if the database is down.
  clearSessionCookie(res);
  try {
    const token = await getSessionToken(req);
    if (token) await revokeSession(token);
  } catch (err) {
    console.error("[auth] signout could not revoke session:", err instanceof Error ? err.message : err);
  }
  return res;
}
