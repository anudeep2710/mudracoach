import { NextRequest, NextResponse } from "next/server";
import { createSession, getCurrentUser, setSessionCookie, toPublicUser } from "@/lib/auth";
import { assertSameOrigin, handle, HttpError } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

// POST /api/auth/guest  (no body)
// One-tap guest account so judges can try the app immediately. A guest can later
// become a real account via /api/auth/signup without losing any data.
export async function POST(req: NextRequest) {
  return handle(async () => {
    // No body, so there is no JSON content-type check to lean on: the origin is checked directly.
    assertSameOrigin(req);

    // Already signed in (guest or real): reuse that account instead of creating another row.
    const existing = await getCurrentUser(req);
    if (existing) return NextResponse.json({ user: existing, reused: true });

    const limited = rateLimit(`guest:${clientIp(req)}`, { limit: 20, windowMs: 10 * 60 * 1000 });
    if (!limited.allowed) throw new HttpError(429, "Too many guest sessions from this network. Please try again later.");

    const record = await getRepository().createUser({
      email: null,
      passwordHash: null,
      fullName: "Guest Athlete",
      isGuest: true,
    });
    const token = await createSession(record.id);

    const res = NextResponse.json({ user: toPublicUser(record), reused: false }, { status: 201 });
    setSessionCookie(res, token);
    return res;
  });
}
