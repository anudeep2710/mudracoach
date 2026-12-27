import { NextRequest, NextResponse } from "next/server";
import {
  asLanguage,
  asMode,
  asNumber,
  asString,
  assertSameOrigin,
  assertWriteAllowed,
  handle,
  HttpError,
  isUuid,
  parseLimit,
  readJsonBody,
  requireUser,
} from "@/lib/http";
import { pinnedExercise } from "@/lib/wger";
import { isExerciseName } from "@/lib/pose/rules";
import { getRepository } from "@/lib/repository";
import type { PrismEvent } from "@/lib/types";

export const dynamic = "force-dynamic";

// GET /api/sessions?limit=50 -> { sessions, stats: { totalReps, totalSessions, avgFormScore } }
// Only ever returns the signed-in user's own sessions.
export async function GET(req: NextRequest) {
  return handle(async () => {
    const user = await requireUser(req);
    const repo = getRepository();
    const [sessions, stats] = await Promise.all([
      repo.listWorkoutSessions(user.id, parseLimit(req)),
      repo.getSessionStats(user.id),
    ]);
    return NextResponse.json({ sessions, stats });
  });
}

function optionalNumber(value: unknown, min: number, max: number, field: string): number | null {
  if (value === undefined || value === null) return null;
  const n = asNumber(value, min, max);
  if (n === null) throw new HttpError(400, `${field} must be a number between ${min} and ${max}.`);
  return n;
}

function parseProbabilities(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 12)) {
    const p = asNumber(v, 0, 1);
    if (p !== null && key.length <= 40) out[key] = p;
  }
  return out;
}

// POST /api/sessions
// { exercise, reps, avgKneeAngle?, avgBackAngle?, formScore? (0-100), swappedExercise?, languageCode?, mode?,
//   prismEvent?: { exercise?, kneeAngle?, backAngle?, injuryRisk (0-1), formScore (0-1), recommendedAction,
//                  actionProbabilities?, latencyMs?, mode? } }
//
// Optional `id` (UUID) makes a retry safe: the same set is never stored twice.
// A set the user types in: { source: "manual", exercise, reps, sets? (1-10) } -> { session, sessions }.
// It never carries a form score, an angle or a Prism event, because no camera saw it.
export async function POST(req: NextRequest) {
  return handle(async () => {
    assertSameOrigin(req);
    const user = await requireUser(req);
    assertWriteAllowed(user.id);
    const body = await readJsonBody(req, 16 * 1024);

    const exercise = asString(body.exercise, 80);
    if (!exercise) throw new HttpError(400, "exercise is required (1-80 characters).");

    const reps = body.reps === undefined ? 0 : asNumber(body.reps, 0, 10000);
    if (reps === null) throw new HttpError(400, "reps must be a number between 0 and 10000.");

    if (body.source === "manual") {
      const name = isExerciseName(exercise) ? exercise : pinnedExercise(exercise);
      if (!name) throw new HttpError(400, "Choose an exercise from the list.");
      const count = body.sets === undefined ? 1 : asNumber(body.sets, 1, 10);
      if (count === null || !Number.isInteger(count)) throw new HttpError(400, "Sets must be a whole number between 1 and 10.");
      if (reps > 500 || reps < 1) throw new HttpError(400, "Reps must be between 1 and 500.");
      const sessions = await getRepository().createWorkoutSessions(
        user.id,
        {
          exercise: name,
          reps,
          avgKneeAngle: null,
          avgBackAngle: null,
          formScore: null,
          swappedExercise: null,
          source: "manual",
          languageCode: user.preferredLanguage,
          mode: "preview",
        },
        count
      );
      return NextResponse.json({ session: sessions[0], sessions, prismEvent: null }, { status: 201 });
    }

    // Validate the optional prism event before writing anything, so a bad payload saves nothing.
    let prismInput: {
      exercise: string;
      kneeAngle: number | null;
      backAngle: number | null;
      injuryRisk: number;
      formScore: number;
      recommendedAction: string;
      actionProbabilities: Record<string, number>;
      latencyMs: number | null;
      mode: "live" | "preview";
    } | null = null;

    if (body.prismEvent !== undefined && body.prismEvent !== null) {
      if (typeof body.prismEvent !== "object" || Array.isArray(body.prismEvent)) {
        throw new HttpError(400, "prismEvent must be an object.");
      }
      const p = body.prismEvent as Record<string, unknown>;
      const injuryRisk = asNumber(p.injuryRisk, 0, 1);
      const formScore = asNumber(p.formScore, 0, 1);
      const recommendedAction = asString(p.recommendedAction, 60);
      if (injuryRisk === null) throw new HttpError(400, "prismEvent.injuryRisk must be a number between 0 and 1.");
      if (formScore === null) throw new HttpError(400, "prismEvent.formScore must be a number between 0 and 1.");
      if (!recommendedAction) throw new HttpError(400, "prismEvent.recommendedAction is required.");
      prismInput = {
        exercise: asString(p.exercise, 80) ?? exercise,
        kneeAngle: optionalNumber(p.kneeAngle, 0, 360, "prismEvent.kneeAngle"),
        backAngle: optionalNumber(p.backAngle, 0, 360, "prismEvent.backAngle"),
        injuryRisk,
        formScore,
        recommendedAction,
        actionProbabilities: parseProbabilities(p.actionProbabilities),
        latencyMs: optionalNumber(p.latencyMs, 0, 600000, "prismEvent.latencyMs"),
        mode: asMode(p.mode),
      };
    }

    const repo = getRepository();
    // A retry of a set whose first answer was lost: it is already saved, so it is returned, not saved again.
    if (body.id !== undefined && !isUuid(body.id)) throw new HttpError(400, "id must be a UUID.");
    const id = body.id as string | undefined;
    const existing = id ? await repo.getWorkoutSession(user.id, id) : null;
    if (existing) return NextResponse.json({ session: existing, prismEvent: null });

    const session = await repo.createWorkoutSession(user.id, {
      id,
      exercise,
      reps,
      avgKneeAngle: optionalNumber(body.avgKneeAngle, 0, 360, "avgKneeAngle"),
      avgBackAngle: optionalNumber(body.avgBackAngle, 0, 360, "avgBackAngle"),
      formScore: optionalNumber(body.formScore, 0, 100, "formScore"),
      swappedExercise: asString(body.swappedExercise, 120),
      source: "camera",
      languageCode: asLanguage(body.languageCode, user.preferredLanguage),
      mode: asMode(body.mode),
    });

    if (!session) throw new HttpError(409, "This set is already being saved.");

    let prismEvent: PrismEvent | null = null;
    if (prismInput) {
      prismEvent = await repo.createPrismEvent(user.id, { ...prismInput, sessionId: session.id });
    }

    return NextResponse.json({ session, prismEvent }, { status: 201 });
  });
}
