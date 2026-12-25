import { NextResponse } from "next/server";
import { checkDbHealth } from "@/lib/db";
import { getSarvamKey } from "@/lib/sarvam";

export const dynamic = "force-dynamic";

// GET /api/db/health -> { storage: "neon" | "memory", connected, tablesReady, missingTables, sarvamConfigured }
// Reports configuration status only; never returns keys, URLs or error details.
export async function GET() {
  const health = await checkDbHealth();
  return NextResponse.json({ ...health, sarvamConfigured: getSarvamKey() !== null });
}
