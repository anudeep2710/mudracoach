import { NextRequest, NextResponse } from "next/server";
import { checkDbHealth } from "@/lib/db";
import { handle, requireAdmin } from "@/lib/http";
import { getSarvamKey } from "@/lib/sarvam";
import { getAdminUsageSummary, QUOTA_CONFIG } from "@/lib/usage";

export const dynamic = "force-dynamic";

// GET /api/admin/diagnostics — Admin-only diagnostics & live credit/quota monitor.
export async function GET(req: NextRequest) {
  return handle(async () => {
    const admin = await requireAdmin(req);
    const [health, usage] = await Promise.all([checkDbHealth(), getAdminUsageSummary()]);
    return NextResponse.json({
      adminEmail: admin.email,
      health: { ...health, sarvamConfigured: getSarvamKey() !== null },
      quotaConfig: QUOTA_CONFIG,
      usage,
    });
  });
}
