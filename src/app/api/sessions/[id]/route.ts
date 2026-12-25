import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin, assertWriteAllowed, handle, HttpError, isUuid, requireUser } from "@/lib/http";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

// DELETE /api/sessions/:id — deletes only if the session belongs to the signed-in user.
// Someone else's id gets the same 404 as a missing one, so ids cannot be probed.
export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id);
    const { id } = await context.params;
    if (!isUuid(id)) throw new HttpError(404, "Session not found.");

    const deleted = await getRepository().deleteWorkoutSession(user.id, id);
    if (!deleted) throw new HttpError(404, "Session not found.");
    return NextResponse.json({ ok: true });
  });
}
