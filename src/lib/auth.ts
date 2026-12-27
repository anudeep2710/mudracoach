import { createHash, randomBytes, scrypt, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { NextRequest, NextResponse } from "next/server";
import { deviceName, maskIp } from "@/lib/device";
import { clientIp } from "@/lib/rateLimit";
import { getRepository } from "@/lib/repository";
import type { UserProfile, UserRecord } from "@/lib/types";

export const SESSION_COOKIE = "mudra_session";
const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
/** Proof that the admin typed their password in the last 15 minutes. Sent to the admin routes only. */
export const STEP_UP_COOKIE = "mudra_admin_stepup";
const STEP_UP_TTL_SECONDS = 15 * 60;
const SCRYPT_KEY_LENGTH = 64;
const DEFAULT_ADMIN_EMAIL = "anudeepbatchu10@gmail.com";

export function getAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || DEFAULT_ADMIN_EMAIL).trim().toLowerCase();
}

export function isAdminEmail(email: string | null | undefined): boolean {
  return Boolean(email && email.trim().toLowerCase() === getAdminEmail());
}

// ---------------------------------------------------------------------------
// Passwords: scrypt with a 16-byte random salt, stored as "saltHex:hashHex"
// ---------------------------------------------------------------------------

// Async scrypt: the work runs on the libuv thread pool, so hashing never blocks the event loop.
function scryptAsync(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, SCRYPT_KEY_LENGTH, (err, derivedKey) => (err ? reject(err) : resolve(derivedKey)));
  });
}

/** ASYNC: always `await` this. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(password, salt)).toString("hex");
  return `${salt}:${hash}`;
}

/** ASYNC: always `await` this. An un-awaited call is a truthy Promise and would accept any password. */
export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  if (!stored) return false;
  const [salt, hashHex] = stored.split(":");
  if (!salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, "hex");
  if (expected.length !== SCRYPT_KEY_LENGTH) return false;
  const actual = await scryptAsync(password, salt);
  // Lengths are equal here, which timingSafeEqual requires.
  return timingSafeEqual(actual, expected);
}

// A real, well-formed hash of a random password that nobody knows. Computed once per server instance.
let dummyHashPromise: Promise<string> | null = null;

/**
 * Spends the same scrypt work as a real check and always returns false.
 * Used when no account (or no password) exists for an email, so the response time
 * does not reveal whether the email is registered.
 */
export async function verifyDummyPassword(password: string): Promise<false> {
  if (!dummyHashPromise) dummyHashPromise = hashPassword(randomBytes(32).toString("hex"));
  await verifyPassword(password, await dummyHashPromise);
  return false;
}

// ---------------------------------------------------------------------------
// Sessions: opaque 32-byte token in the cookie, only its SHA-256 in the database
// ---------------------------------------------------------------------------

export function hashToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

/** Creates a session row and returns the raw token (to be put in the cookie, never stored). */
export async function createSession(userId: string, req: NextRequest): Promise<string> {
  const rawToken = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  await getRepository().createAuthSession(userId, hashToken(rawToken), expiresAt, {
    device: deviceName(req.headers.get("user-agent")),
    ipHint: maskIp(clientIp(req)),
  });
  return rawToken;
}

export async function revokeSession(rawToken: string): Promise<void> {
  await getRepository().deleteAuthSession(hashToken(rawToken));
}

/** Signs the user out everywhere: deletes every session row for this user. */
export async function revokeAllSessions(userId: string): Promise<void> {
  await getRepository().revokeAllUserSessions(userId);
}

export function setSessionCookie(res: NextResponse, rawToken: string): void {
  res.cookies.set({
    name: SESSION_COOKIE,
    value: rawToken,
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearSessionCookie(res: NextResponse): void {
  res.cookies.set({
    name: SESSION_COOKIE,
    value: "",
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 0,
  });
}

// ---------------------------------------------------------------------------
// Admin step-up: a second random token, tied to one session row and good for 15 minutes
// ---------------------------------------------------------------------------

const TOKEN_RE = /^[a-f0-9]{64}$/;

function writeStepUpCookie(res: NextResponse, value: string, maxAge: number): void {
  res.cookies.set({
    name: STEP_UP_COOKIE,
    value,
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/api/admin",
    maxAge,
  });
}

/** Marks this session as confirmed and sets the cookie. Returns when it ends, or null if it could not be stored. */
export async function startStepUp(res: NextResponse, sessionToken: string): Promise<string | null> {
  const raw = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + STEP_UP_TTL_SECONDS * 1000);
  if (!(await getRepository().setStepUp(hashToken(sessionToken), hashToken(raw), expiresAt))) return null;
  writeStepUpCookie(res, raw, STEP_UP_TTL_SECONDS);
  return expiresAt.toISOString();
}

export function clearStepUpCookie(res: NextResponse): void {
  writeStepUpCookie(res, "", 0);
}

/** When the admin's confirmation ends, or null when there is none. The cookie works only with the session it was made for. */
export async function stepUpExpiry(req: NextRequest): Promise<string | null> {
  const token = await getSessionToken(req);
  const raw = req.cookies.get(STEP_UP_COOKIE)?.value;
  if (!token || !raw || !TOKEN_RE.test(raw)) return null;
  return getRepository().getStepUpExpiry(hashToken(token), hashToken(raw));
}

/** Raw session token from the request (or from next/headers when no request is passed). */
export async function getSessionToken(req?: NextRequest): Promise<string | null> {
  const value = req ? req.cookies.get(SESSION_COOKIE)?.value : (await cookies()).get(SESSION_COOKIE)?.value;
  // Tokens are 64 hex chars; anything else cannot be valid, so skip the lookup.
  return value && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

export function toPublicUser(record: UserRecord): UserProfile {
  // Drop the password hash explicitly so it can never leak into a response.
  const { passwordHash, ...profile } = record;
  void passwordHash;
  return {
    ...profile,
    isAdmin: isAdminEmail(profile.email),
  };
}

/** The signed-in user (public shape), or null. Throws only if the database itself fails. */
export async function getCurrentUser(req?: NextRequest): Promise<UserProfile | null> {
  const token = await getSessionToken(req);
  if (!token) return null;
  const record = await getRepository().getUserByTokenHash(hashToken(token));
  return record ? toPublicUser(record) : null;
}

/**
 * Like getCurrentUser but never throws. For routes where the user is optional context
 * (Sarvam personalization), a database outage must not take the route down.
 */
export async function getOptionalUser(req?: NextRequest): Promise<UserProfile | null> {
  try {
    return await getCurrentUser(req);
  } catch (err) {
    console.error("[auth] could not load current user:", err instanceof Error ? err.message : err);
    return null;
  }
}
