import { NextRequest, NextResponse } from "next/server";
import { toPublicUser } from "@/lib/auth";
import {
  assertSameOrigin,
  assertWriteAllowed,
  handle,
  HttpError,
  parseProfilePatch,
  readJsonBody,
  requireUser,
} from "@/lib/http";
import { DailyTargetUnavailableError, getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

// GET /api/profile -> { user }   (401 when signed out)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    return NextResponse.json({ user });
  });
}

// PATCH /api/profile — partial update. Only the fields listed in parseProfilePatch can change;
// email, password, isGuest and ids are never writable here.
export async function PATCH(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id); // 60 writes per 10 minutes per user
    const body = await readJsonBody(req, 16 * 1024);
    const patch = parseProfilePatch(body);
    if (Object.keys(patch).length === 0) throw new HttpError(400, "No valid profile fields to update.");

    const updated = await getRepository()
      .updateUser(user.id, patch)
      .catch((err: unknown) => {
        if (!(err instanceof DailyTargetUnavailableError)) throw err;
        throw new HttpError(503, "Your own daily target cannot be saved right now. Clear it to save the rest, or try again later.");
      });
    if (!updated) throw new HttpError(404, "Profile not found.");
    return NextResponse.json({ user: toPublicUser(updated) });
  });
}
