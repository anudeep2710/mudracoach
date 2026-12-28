import { NextRequest } from "next/server";
import { parseSummaryInput, readSummary, sameSummary, SUMMARY_SCHEMA, summaryPrompt } from "@/lib/coachLines";
import { askGroq, isGroqConfigured } from "@/lib/groq";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import { getLanguageByCode, isEnglish, isSupportedLanguage } from "@/lib/languages";
import { badRequest, getSarvamKey, liveGate, NO_KEY_REASON, sarvamResponse } from "@/lib/sarvam";
import { translateLines } from "@/lib/translateLines";
import { getUserQuota } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// POST /api/spotter/summary { exercise, count, faults: [{ cueKey, count }], languageCode }
// After a set: Groq words what the device counted, Sarvam 105B translates it (not for English).
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const body = await readJsonBody(req, 2048);
    const input = parseSummaryInput(body);
    const { languageCode } = body;
    if (!input) return badRequest("This set cannot be summed up.");
    if (typeof languageCode !== "string" || !isSupportedLanguage(languageCode)) return badRequest("Unsupported language code.");

    const respond = (summary: string | null, reason?: string) =>
      sarvamResponse<{ summary: string | null }>({ mode: summary ? "live" : "preview", reason, data: { summary }, latencyMs: Date.now() - startedAt });

    if (!isGroqConfigured()) return respond(null, "Groq is not connected on this server (GROQ_API_KEY is not set).");
    if (!getSarvamKey()) return respond(null, NO_KEY_REASON);
    const quota = await getUserQuota(user);
    const used = quota && (quota.usedToday >= quota.limitToday || (quota.limitLifetime !== null && quota.usedLifetime >= quota.limitLifetime));
    if (!quota || used) return respond(null, "This account has no AI calls left right now.");

    const answer = await askGroq(summaryPrompt(input), "summary", SUMMARY_SCHEMA, user.id);
    if (!answer.ok) return respond(null, answer.reason);
    const english = readSummary(answer.content, input);
    if (!english) return respond(null, "Groq's summary did not match what was measured, so it is not used.");

    const gate = await liveGate(req, user);
    if (!gate.live) return respond(null, gate.reason);
    if (isEnglish(languageCode)) return respond(english);
    const native = await translateLines(gate.apiKey, [english], getLanguageByCode(languageCode).name);
    if (!native.ok) return respond(null, native.reason);
    if (!sameSummary(english, native.lines[0])) return respond(null, "The translation changed the numbers, so it is not used.");
    return respond(native.lines[0]);
  });
}
