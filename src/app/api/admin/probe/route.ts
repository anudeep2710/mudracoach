import { NextRequest, NextResponse } from "next/server";
import { audit } from "@/lib/audit";
import { assertSameOrigin, handle, HttpError, readJsonBody, requireStepUp } from "@/lib/http";

export const dynamic = "force-dynamic";

const PRODUCTS = ["prism", "chat", "translate", "tts"];

// POST /api/admin/probe  { product } -> { ok }
// Asked before each live check on the admin page: needs the password confirmation and records the check.
// The check itself then uses the same Sarvam route as normal coaching, with the same quota.
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const { admin } = await requireStepUp(req);
    const { product } = await readJsonBody(req, 1024);
    if (typeof product !== "string" || !PRODUCTS.includes(product)) throw new HttpError(400, "Choose a service to check.");
    await audit(req, "admin_probe", admin.id, product);
    return NextResponse.json({ ok: true });
  });
}
