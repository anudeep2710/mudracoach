import { NextRequest, NextResponse } from "next/server";
import {
  createSession,
  getSessionToken,
  revokeSession,
  setSessionCookie,
  toPublicUser,
  verifyPassword,
} from "@/lib/auth";
import { asString, handle, HttpError, readJsonBody } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

// POST /api/auth/signin  { email, password }
export async function POST(req: NextRequest) {
  return handle(async () => {
    const limited = rateLimit(`signin:${clientIp(req)}`, { limit: 10, windowMs: 10 * 60 * 1000 });
    if (!limited.allowed) throw new HttpError(429, "Too many sign-in attempts. Please try again in a few minutes.");

    const body = await readJsonBody(req, 4 * 1024);
    const email = asString(body.email, 254)?.toLowerCase() ?? null;
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || !password || password.length > 200) throw new HttpError(400, "Email and password are required.");

    const record = await getRepository().getUserByEmail(email);
    // Same message for "no such account" and "wrong password" so emails cannot be probed.
    if (!record || !verifyPassword(password, record.passwordHash)) {
      throw new HttpError(401, "Incorrect email or password.");
    }

    const oldToken = await getSessionToken(req);
    if (oldToken) await revokeSession(oldToken); // e.g. a guest session being replaced
    const token = await createSession(record.id);

    const res = NextResponse.json({ user: toPublicUser(record) });
    setSessionCookie(res, token);
    return res;
  });
}
