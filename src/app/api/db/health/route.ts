import { NextRequest, NextResponse } from "next/server";
import { checkDbHealth } from "@/lib/db";
import { handle, requireAdmin } from "@/lib/http";
import { getSarvamKey } from "@/lib/sarvam";

export const dynamic = "force-dynamic";

// GET /api/db/health — Admin-only detailed health check (401/403 for non-admins).
export async function GET(req: NextRequest) {
  return handle(async () => {
    await requireAdmin(req);
    const health = await checkDbHealth();
    return NextResponse.json({ ...health, sarvamConfigured: getSarvamKey() !== null });
  });
}
