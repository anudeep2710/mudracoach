import { NextRequest, NextResponse } from "next/server";
import { handle, HttpError, readJsonBody, requireUser } from "@/lib/http";
import { outdoorNow, roundPlace } from "@/lib/outdoor";
import { rateLimit, rateLimitKey } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/** Outdoor lookups per signed-in user: the panel asks once per visit, so this is generous. */
const OUTDOOR_LIMIT = { limit: 30, windowMs: 10 * 60 * 1000 };

// POST /api/outdoor  { lat, lon }  ->  { outdoor: OutdoorNow | null }
// The place travels in the body, not the address, and is rounded to about 11 km before any lookup.
// Nothing is stored. `outdoor` is null when the weather service gave no answer.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    const body = await readJsonBody(req, 1024);
    const place = roundPlace(body.lat, body.lon);
    if (!place) throw new HttpError(400, "lat and lon must be numbers for a real place.");
    const limit = rateLimit(`outdoor:${rateLimitKey(req, user.id)}`, OUTDOOR_LIMIT);
    if (!limit.allowed) throw new HttpError(429, "Too many requests. Try again in a few minutes.");
    return NextResponse.json({ outdoor: await outdoorNow(place) });
  });
}
