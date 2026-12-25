import { NextRequest, NextResponse } from "next/server";
import {
  createSession,
  getSessionToken,
  revokeSession,
  setSessionCookie,
  toPublicUser,
  verifyDummyPassword,
  verifyPassword,
} from "@/lib/auth";
import { asString, assertSameOrigin, handle, HttpError, readJsonBody } from "@/lib/http";
import { clientIp, rateLimit, SIGNIN_EMAIL_LIMIT } from "@/lib/rateLimit";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

const TOO_MANY = "Too many sign-in attempts. Please try again in a few minutes.";

// POST /api/auth/signin  { email, password }
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);

    const limited = rateLimit(`signin:${clientIp(req)}`, { limit: 10, windowMs: 10 * 60 * 1000 });
    if (!limited.allowed) throw new HttpError(429, TOO_MANY);

    const body = await readJsonBody(req, 4 * 1024);
    const email = asString(body.email, 254)?.toLowerCase() ?? null;
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || !password || password.length > 200) throw new HttpError(400, "Email and password are required.");

    // Per-email budget (10 per 10 minutes), whatever IP the attempts come from. Charged before any
    // password work, and for unknown emails too, so it does not reveal which emails are registered.
    const emailLimited = rateLimit(`signin:email:${email}`, SIGNIN_EMAIL_LIMIT);
    if (!emailLimited.allowed) throw new HttpError(429, TOO_MANY);

    const record = await getRepository().getUserByEmail(email);
    // verifyPassword is async and MUST be awaited. When there is no account (or no password on it),
    // the same scrypt work is spent on a dummy hash so the response time does not reveal that.
    const passwordOk = record?.passwordHash
      ? await verifyPassword(password, record.passwordHash)
      : await verifyDummyPassword(password);
    // Same message for "no such account" and "wrong password" so emails cannot be probed.
    if (!record || !passwordOk) throw new HttpError(401, "Incorrect email or password.");

    const oldToken = await getSessionToken(req);
    if (oldToken) await revokeSession(oldToken); // e.g. a guest session being replaced
    const token = await createSession(record.id);

    const res = NextResponse.json({ user: toPublicUser(record) });
    setSessionCookie(res, token);
    return res;
  });
}
