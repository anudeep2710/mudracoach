import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie, clearStepUpCookie, getSessionToken, revokeSession } from "@/lib/auth";
import { assertSameOrigin, handle } from "@/lib/http";

export const dynamic = "force-dynamic";

// POST /api/auth/signout — revokes the current session token and clears the cookie.
export async function POST(req: NextRequest) {
  return handle(async () => {
    // Another site must not be able to sign the user out (403 before anything is touched).
    assertSameOrigin(req);

    const res = NextResponse.json({ ok: true });
    // Clear the cookie no matter what, so the browser is signed out even if the database is down.
    clearSessionCookie(res);
    clearStepUpCookie(res);
    try {
      const token = await getSessionToken(req);
      if (token) await revokeSession(token);
    } catch (err) {
      console.error("[auth] signout could not revoke session:", err instanceof Error ? err.message : err);
    }
    return res;
  });
}
