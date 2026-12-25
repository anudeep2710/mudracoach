import { NextRequest, NextResponse } from "next/server";
import {
  createSession,
  getCurrentUser,
  getSessionToken,
  hashPassword,
  revokeSession,
  setSessionCookie,
  toPublicUser,
} from "@/lib/auth";
import { asString, handle, HttpError, readJsonBody } from "@/lib/http";
import { clientIp, rateLimit } from "@/lib/rateLimit";
import { getRepository, isUniqueViolation } from "@/lib/repository";
import type { UserRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUPLICATE_EMAIL = "An account with this email already exists. Please sign in instead.";

// POST /api/auth/signup  { email, password (>= 6 chars), fullName }
// If the caller is currently a guest, that guest row is upgraded in place so their
// workouts, scans and logs carry over to the new account.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const limited = rateLimit(`signup:${clientIp(req)}`, { limit: 10, windowMs: 10 * 60 * 1000 });
    if (!limited.allowed) throw new HttpError(429, "Too many sign-up attempts. Please try again in a few minutes.");

    const body = await readJsonBody(req, 4 * 1024);
    const email = asString(body.email, 254)?.toLowerCase() ?? null;
    const fullName = asString(body.fullName, 80);
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !EMAIL_RE.test(email)) throw new HttpError(400, "Please enter a valid email address.");
    if (password.length < 6) throw new HttpError(400, "Password must be at least 6 characters.");
    if (password.length > 200) throw new HttpError(400, "Password must be at most 200 characters.");
    if (!fullName) throw new HttpError(400, "Please enter your name (1-80 characters).");

    const repo = getRepository();
    if (await repo.getUserByEmail(email)) throw new HttpError(409, DUPLICATE_EMAIL);

    const passwordHash = hashPassword(password);
    const current = await getCurrentUser(req);
    const oldToken = await getSessionToken(req);

    let record: UserRecord | null = null;
    let upgradedFromGuest = false;
    try {
      if (current?.isGuest) {
        record = await repo.upgradeGuest(current.id, { email, passwordHash, fullName });
        upgradedFromGuest = record !== null;
      }
      if (!record) {
        record = await repo.createUser({ email, passwordHash, fullName, isGuest: false });
      }
    } catch (err) {
      // Two sign-ups racing for the same email: the unique index decides.
      if (isUniqueViolation(err)) throw new HttpError(409, DUPLICATE_EMAIL);
      throw err;
    }

    // Always issue a fresh session token when the account's privileges change.
    if (oldToken) await revokeSession(oldToken);
    const token = await createSession(record.id);

    const res = NextResponse.json({ user: toPublicUser(record), upgradedFromGuest }, { status: 201 });
    setSessionCookie(res, token);
    return res;
  });
}
