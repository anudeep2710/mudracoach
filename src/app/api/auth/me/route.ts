import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { handle } from "@/lib/http";

export const dynamic = "force-dynamic";

// GET /api/auth/me -> { user } or { user: null }
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await getCurrentUser(req);
    return NextResponse.json({ user });
  });
}
