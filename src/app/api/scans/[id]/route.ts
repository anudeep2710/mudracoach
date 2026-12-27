import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { assertSameOrigin, assertWriteAllowed, handle, HttpError, isUuid, requireUser } from "@/lib/http";
import { getRepository } from "@/lib/repository";

export const dynamic = "force-dynamic";

// DELETE /api/scans/:id — deletes only if the scan belongs to the signed-in user.
export async function DELETE(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id);
    const { id } = await context.params;
    if (!isUuid(id)) throw new HttpError(404, "Scan not found.");

    const deleted = await getRepository().deleteDocumentScan(user.id, id);
    if (!deleted) throw new HttpError(404, "Scan not found.");
    await audit(req, "scan_deleted", user.id);
    return NextResponse.json({ ok: true });
  });
}
