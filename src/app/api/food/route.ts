import { NextRequest, NextResponse } from "next/server";
import { handle, HttpError, readJsonBody, requireUser } from "@/lib/http";
import { cleanQuery, foodByBarcode, searchFood, validBarcode } from "@/lib/openFoodFacts";
import { rateLimit, rateLimitKey } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

/** Food lookups per signed-in user. The source allows this whole server only about ten searches a minute. */
const FOOD_LIMIT = { limit: 12, windowMs: 10 * 60 * 1000 };

// POST /api/food  { code } or { query }  ->  { status, products }
// `code` is a barcode; `query` is a product name. Only that one short value goes to Open Food Facts,
// after it is cut down to letters, digits and spaces. Nothing is stored.
// `status` is "ok" (products may be empty), "unavailable" (no answer) or "busy" (try again in a minute).
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    const body = await readJsonBody(req, 1024);
    const code = typeof body.code === "string" && validBarcode(body.code) ? body.code : null;
    const query = code ? null : cleanQuery(body.query);
    if (!code && !query) throw new HttpError(400, "Send a product name of 2 to 60 letters, or a valid barcode.");
    const limit = rateLimit(`food:${rateLimitKey(req, user.id)}`, FOOD_LIMIT);
    if (!limit.allowed) throw new HttpError(429, "Too many product lookups. Try again in a few minutes.");
    // A name that is itself a barcode was already caught above; a typed barcode with spaces is not a name.
    const answer = code ? await foodByBarcode(code) : await searchFood(query as string);
    return NextResponse.json(answer);
  });
}
