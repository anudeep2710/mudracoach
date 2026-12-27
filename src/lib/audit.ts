import type { NextRequest } from "next/server";
import { maskIp } from "@/lib/device";
import { clientIp } from "@/lib/rateLimit";
import { getRepository } from "@/lib/repository";
import type { AuditEvent } from "@/lib/types";

/**
 * Records a security event for the admin page. Never throws: a full or unreachable log must not stop a
 * sign-in or a deletion. `detail` must not hold a full email, a password, or any note or scan text.
 */
export async function audit(
  req: NextRequest,
  eventType: AuditEvent,
  actorUserId: string | null,
  detail: string | null = null
): Promise<void> {
  try {
    await getRepository().addAuditLog({ actorUserId, eventType, ipHint: maskIp(clientIp(req)), detail: detail?.slice(0, 200) ?? null });
  } catch (err) {
    console.error(`[audit] could not record ${eventType}:`, err instanceof Error ? err.message : err);
  }
}
