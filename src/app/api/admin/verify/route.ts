import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSessionToken, startStepUp, verifyPassword } from "@/lib/auth";
import { assertSameOrigin, handle, HttpError, readJsonBody, requireAdmin } from "@/lib/http";
import { rateLimit } from "@/lib/rateLimit";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

/** Password tries per admin account, whatever device they come from. */
const VERIFY_LIMIT = { limit: 5, windowMs: 10 * 60 * 1000 };

// POST /api/admin/verify  { password } -> { until }
// Confirms the signed-in admin's own password and opens the admin routes for 15 minutes on this device.
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const admin = await requireAdmin(req);
    if (!rateLimit(`stepup:${admin.id}`, VERIFY_LIMIT).allowed) {
      throw new HttpError(429, "Too many tries. Please wait a few minutes and try again.");
    }
    const body = await readJsonBody(req, 2 * 1024);
    const password = typeof body.password === "string" ? body.password : "";
    if (!password || password.length > 200) throw new HttpError(400, "Enter your password.");

    const record = await getRepository().getUserById(admin.id);
    if (!(await verifyPassword(password, record?.passwordHash ?? null))) {
      await audit(req, "admin_stepup_failed", admin.id);
      // 403, not 401: the session is still good.
      throw new HttpError(403, "That password is not correct.");
    }

    const token = await getSessionToken(req);
    const res = NextResponse.json({ ok: true });
    if (!token || !(await startStepUp(res, token))) {
      throw new HttpError(503, "Your password is correct, but it could not be confirmed just now. Please try again.");
    }
    await audit(req, "admin_stepup_ok", admin.id);
    return res;
  });
}
