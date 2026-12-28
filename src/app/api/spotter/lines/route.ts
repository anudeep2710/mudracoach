import { NextRequest } from "next/server";
import type { Lines } from "@/lib/coachLines";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import { isSupportedLanguage } from "@/lib/languages";
import { isExerciseName } from "@/lib/pose/rules";
import { badRequest, liveGate, sarvamResponse } from "@/lib/sarvam";
import { liveServices } from "../services";
import { savedWarnings, writeWarnings, type WordedBy } from "../words";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST /api/spotter/lines { exercise, languageCode }
// Before a set: Sarvam 105B writes the warnings (Groq if it cannot), translates them and reads them back, and only
// those that still mean the same are returned. In English there is nothing to translate.
// `wordedBy` stands beside `mode` and says who wrote the returned sentences; it is absent when there are none.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const { exercise, languageCode } = await readJsonBody(req, 1024);
    if (!isExerciseName(exercise)) return badRequest("Unknown exercise.");
    if (typeof languageCode !== "string" || !isSupportedLanguage(languageCode)) return badRequest("Unsupported language code.");

    const respond = (result: { lines: Lines; wordedBy: WordedBy } | null, cached: boolean, reason?: string) =>
      sarvamResponse<{ lines: Lines | null; cached: boolean }>({
        mode: result ? "live" : "preview",
        reason,
        data: { lines: result?.lines ?? null, cached },
        latencyMs: Date.now() - startedAt,
        wordedBy: result?.wordedBy,
      });

    const saved = savedWarnings(exercise, languageCode);
    if (saved) return respond(saved, true);

    // One AI call for the whole set of warnings. When the user has none left, Groq is not asked either.
    const gate = await liveGate(req, user);
    if (!gate.live) return respond(null, false, gate.reason);
    const written = await writeWarnings(liveServices(gate.apiKey, user.id), exercise, languageCode);
    return written.ok ? respond(written, false) : respond(null, false, written.reason);
  });
}
