import { NextRequest, NextResponse } from "next/server";
import { handle, HttpError, readJsonBody, requireUser } from "@/lib/http";
import { rateLimit, rateLimitKey } from "@/lib/rateLimit";
import { exerciseGuide, pinnedExercise } from "@/lib/wger";

export const dynamic = "force-dynamic";

/** Exercise guides per signed-in user. Answers are kept for a day, so most of these never leave the server. */
const EXERCISE_LIMIT = { limit: 40, windowMs: 10 * 60 * 1000 };

// POST /api/exercise  { name }  ->  { exercise: ExerciseGuide | null }
// `name` must be one of the exercises pinned in lib/wger.ts. Only that exercise's wger id is sent out.
// Nothing is stored. `exercise` is null when wger gave no answer or its entry has changed.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    const body = await readJsonBody(req, 1024);
    const name = pinnedExercise(body.name);
    if (!name) throw new HttpError(400, "That exercise has no guide.");
    const limit = rateLimit(`exercise:${rateLimitKey(req, user.id)}`, EXERCISE_LIMIT);
    if (!limit.allowed) throw new HttpError(429, "Too many requests. Try again in a few minutes.");
    return NextResponse.json({ exercise: await exerciseGuide(name) });
  });
}
