import { NextRequest, NextResponse } from "next/server";
import {
  createSession,
  getAdminEmail,
  getCurrentUser,
  getSessionToken,
  hashPassword,
  revokeAllSessions,
  revokeSession,
  setSessionCookie,
  toPublicUser,
} from "@/lib/auth";
import { audit } from "@/lib/audit";
import { asString, assertSameOrigin, handle, HttpError, readJsonBody } from "@/lib/http";
import { clientIp, rateLimit, SIGNUP_IP_LIMIT } from "@/lib/rateLimit";
import { getRepository, isUniqueViolation } from "@/lib/repository";
import type { UserRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DUPLICATE_EMAIL = "An account with this email already exists. Please sign in instead.";
const MIN_PASSWORD_CHARS = 8;

// POST /api/auth/signup  { email, password (>= 8 characters, not counting spaces at the ends), fullName }
// If the caller is currently a guest, that guest row is upgraded in place so their
// workouts, scans and logs carry over to the new account.
export async function POST(req: NextRequest) {
  return handle(async () => {
    // Checked before the rate limit, so another site cannot spend this network's sign-up budget.
    assertSameOrigin(req);

    const limited = rateLimit(`signup:${clientIp(req)}`, SIGNUP_IP_LIMIT);
    if (!limited.allowed) throw new HttpError(429, "Too many accounts created from this network. Please try again later.");

    const body = await readJsonBody(req, 4 * 1024); // also enforces same-origin + JSON content type
    const email = asString(body.email, 254)?.toLowerCase() ?? null;
    const fullName = asString(body.fullName, 80);
    const password = typeof body.password === "string" ? body.password : "";

    if (!email || !EMAIL_RE.test(email)) throw new HttpError(400, "Please enter a valid email address.");
    if (password.trim().length < MIN_PASSWORD_CHARS) {
      throw new HttpError(400, `Password must be at least ${MIN_PASSWORD_CHARS} characters (spaces at the ends do not count).`);
    }
    if (password.length > 200) throw new HttpError(400, "Password must be at most 200 characters.");
    if (!fullName) throw new HttpError(400, "Please enter your name (1-80 characters).");
    if (email === getAdminEmail()) {
      throw new HttpError(403, "This email address is reserved. Please sign in instead.");
    }

    const repo = getRepository();
    if (await repo.getUserByEmail(email)) throw new HttpError(409, DUPLICATE_EMAIL);

    const passwordHash = await hashPassword(password);
    const current = await getCurrentUser(req);
    const oldToken = await getSessionToken(req);

    let record: UserRecord | null = null;
    let upgradedFromGuest = false;
    try {
      if (current?.isGuest) {
        record = await repo.upgradeGuest(current.id, { email, passwordHash, fullName });
        // Null means this guest was upgraded by another request a moment ago. Creating a second
        // user here would split their data across two accounts, so refuse instead.
        if (!record) {
          throw new HttpError(409, "This guest session was already turned into an account. Please sign in instead.");
        }
        upgradedFromGuest = true;
      } else {
        record = await repo.createUser({ email, passwordHash, fullName, isGuest: false });
      }
    } catch (err) {
      // Two sign-ups racing for the same email: the unique index decides.
      if (isUniqueViolation(err)) throw new HttpError(409, DUPLICATE_EMAIL);
      throw err;
    }

    // Always issue a fresh session token when the account's privileges change.
    if (upgradedFromGuest) {
      // Every old guest session (other tabs, other devices, copied cookies) dies with the upgrade.
      await revokeAllSessions(record.id);
    } else if (oldToken) {
      await revokeSession(oldToken);
    }
    const token = await createSession(record.id, req);
    await audit(req, "signup", record.id);

    const res = NextResponse.json({ user: toPublicUser(record), upgradedFromGuest }, { status: 201 });
    setSessionCookie(res, token);
    return res;
  });
}
