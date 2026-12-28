import { NextRequest, NextResponse } from "next/server";
import { isEncryptionConfigured } from "@/lib/cryptoBox";
import { checkDbHealth } from "@/lib/db";
import { isGroqConfigured } from "@/lib/groq";
import { handle, requireStepUp } from "@/lib/http";
import { getRepository } from "@/lib/repository";
import { getSarvamKey } from "@/lib/sarvam";
import { getAdminUsageSummary, QUOTA_CONFIG } from "@/lib/usage";

export const dynamic = "force-dynamic";

// GET /api/admin/diagnostics — Admin-only diagnostics, usage ledger and recent audit log.
// Needs the password confirmation from POST /api/admin/verify; answers 403 with code "stepup_required" without it.
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { admin, until } = await requireStepUp(req);
    const [health, usage, auditLogs] = await Promise.all([
      checkDbHealth(),
      getAdminUsageSummary(),
      getRepository().listAuditLogs(50),
    ]);
    return NextResponse.json({
      adminEmail: admin.email,
      stepUpUntil: until,
      health: { ...health, sarvamConfigured: getSarvamKey() !== null, groqConfigured: isGroqConfigured(), encryptionConfigured: isEncryptionConfigured() },
      quotaConfig: QUOTA_CONFIG,
      usage,
      auditLogs,
    });
  });
}
