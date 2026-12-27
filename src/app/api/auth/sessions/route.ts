import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { getSessionToken, hashToken } from "@/lib/auth";
import { assertSameOrigin, assertWriteAllowed, handle, HttpError, isUuid, readJsonBody, requireUser } from "@/lib/http";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

async function currentHash(req: NextRequest): Promise<string> {
  const token = await getSessionToken(req);
  if (!token) throw new HttpError(401, "Please sign in first.");
  return hashToken(token);
}

// GET /api/auth/sessions -> { sessions }   (the signed-in user's own devices only)
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    return NextResponse.json({ sessions: await getRepository().listAuthSessions(user.id, await currentHash(req)) });
  });
}

// DELETE /api/auth/sessions  { id } ends one other device, { others: true } ends every other device.
// The current device is never touched here: that is what Sign out is for.
export async function DELETE(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id);
    const body = await readJsonBody(req, 1024);
    const hash = await currentHash(req);
    const repo = getRepository();

    let ended: number;
    if (body.others === true) {
      ended = await repo.deleteOtherAuthSessions(user.id, hash);
    } else {
      if (!isUuid(body.id)) throw new HttpError(400, "Choose a device to sign out.");
      if (!(await repo.deleteAuthSessionById(user.id, body.id, hash))) throw new HttpError(404, "That device is already signed out.");
      ended = 1;
    }
    if (ended > 0) await audit(req, "session_revoked", user.id, `${ended} ${ended === 1 ? "device" : "devices"}`);
    return NextResponse.json({ ended });
  });
}
