import { NextRequest, NextResponse } from "next/server";
import { assertSameOrigin, assertWriteAllowed, handle, HttpError, isUuid, requireUser } from "@/lib/http";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

// DELETE /api/logs/:id — deletes only if the log belongs to the signed-in user.
export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id);
    const { id } = await context.params;
    if (!isUuid(id)) throw new HttpError(404, "Log not found.");

    const deleted = await getRepository().deleteVoiceLog(user.id, id);
    if (!deleted) throw new HttpError(404, "Log not found.");
    return NextResponse.json({ ok: true });
  });
}
