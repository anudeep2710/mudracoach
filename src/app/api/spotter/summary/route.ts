import { NextRequest } from "next/server";
import { parseSummaryInput } from "@/lib/coachLines";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import { isSupportedLanguage } from "@/lib/languages";
import { badRequest, liveGate, sarvamResponse } from "@/lib/sarvam";
import { liveServices } from "../services";
import { writeSummary, type WordedBy } from "../words";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

// POST /api/spotter/summary { exercise, count, faults: [{ cueKey, count }], languageCode }
// After a set: Sarvam 105B words what the device counted (Groq if it cannot) and translates it (not for English).
// `wordedBy` stands beside `mode` and says who wrote the summary; it is absent when there is none.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const body = await readJsonBody(req, 2048);
    const input = parseSummaryInput(body);
    const { languageCode } = body;
    if (!input) return badRequest("This set cannot be summed up.");
    if (typeof languageCode !== "string" || !isSupportedLanguage(languageCode)) return badRequest("Unsupported language code.");

    const respond = (summary: string | null, reason?: string, wordedBy?: WordedBy) =>
      sarvamResponse<{ summary: string | null }>({ mode: summary ? "live" : "preview", reason, data: { summary }, latencyMs: Date.now() - startedAt, wordedBy });

    const gate = await liveGate(req, user);
    if (!gate.live) return respond(null, gate.reason);
    const written = await writeSummary(liveServices(gate.apiKey, user.id), input, languageCode);
    return written.ok ? respond(written.summary, undefined, written.wordedBy) : respond(null, written.reason);
  });
}
