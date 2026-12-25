import { NextRequest } from "next/server";
import { assertSameOrigin, handle, HttpError } from "@/lib/http";

export const dynamic = "force-dynamic";

// POST /api/auth/guest — disabled to protect shared Sarvam AI credits.
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    throw new HttpError(403, "Guest access is disabled. Please create an account to use MudraCoach.");
  });
}
