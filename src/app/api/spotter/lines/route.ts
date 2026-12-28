import { NextRequest } from "next/server";
import { checkedLines, cuesFor, linesInEnglish, linesPrompt, linesSchema, LIST_SCHEMA, readBackPrompt, readLines, readList, type Lines } from "@/lib/coachLines";
import { askGroq, isGroqConfigured } from "@/lib/groq";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import { getLanguageByCode, isEnglish, isSupportedLanguage } from "@/lib/languages";
import { isExerciseName, type CueKey } from "@/lib/pose/rules";
import { badRequest, BoundedCache, getSarvamKey, liveGate, NO_KEY_REASON, sarvamResponse } from "@/lib/sarvam";
import { translateLines } from "@/lib/translateLines";
import { getUserQuota } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const maxDuration = 40;

// The same sentences serve everyone who does this exercise in this language. The English ones are kept too, so a
// refused translation does not cost a second Groq call later.
const englishLines = new BoundedCache<[CueKey, string][]>(8);
const nativeLines = new BoundedCache<Lines>(80);

// POST /api/spotter/lines { exercise, languageCode }
// Before a set: Groq writes the warnings, Sarvam 105B translates them, Groq reads them back, and only those that
// still mean the same are returned. In English, Groq's own sentences are returned as they are.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const { exercise, languageCode } = await readJsonBody(req, 1024);
    if (!isExerciseName(exercise)) return badRequest("Unknown exercise.");
    if (typeof languageCode !== "string" || !isSupportedLanguage(languageCode)) return badRequest("Unsupported language code.");

    const respond = (lines: Lines | null, cached: boolean, reason?: string) =>
      sarvamResponse<{ lines: Lines | null; cached: boolean }>({
        mode: lines ? "live" : "preview",
        reason,
        data: { lines, cached },
        latencyMs: Date.now() - startedAt,
      });

    const nativeKey = `${exercise}|${languageCode}`;
    const saved = nativeLines.get(nativeKey);
    if (saved) return respond(saved, true);

    // Groq is not asked when Sarvam would refuse anyway.
    if (!isGroqConfigured()) return respond(null, false, "Groq is not connected on this server (GROQ_API_KEY is not set).");
    if (!getSarvamKey()) return respond(null, false, NO_KEY_REASON);
    const quota = await getUserQuota(user);
    const used = quota && (quota.usedToday >= quota.limitToday || (quota.limitLifetime !== null && quota.usedLifetime >= quota.limitLifetime));
    if (!quota || used) return respond(null, false, "This account has no AI calls left right now.");

    let english = englishLines.get(exercise);
    if (!english) {
      english = [];
      let reason = "Groq's sentences did not pass the checks.";
      // Groq sometimes leaves some out, so what is missing is asked for once more.
      for (let round = 0; round < 2; round++) {
        const missing = cuesFor(exercise).filter((key) => !english?.some(([cue]) => cue === key));
        if (missing.length === 0) break;
        const answer = await askGroq(linesPrompt(exercise, missing), "warnings", linesSchema(missing), user.id);
        if (answer.ok) english.push(...readLines(answer.content, exercise));
        else reason = answer.reason;
      }
      if (english.length === 0) return respond(null, false, reason);
      englishLines.set(exercise, english);
    }

    const gate = await liveGate(req, user);
    if (!gate.live) return respond(null, false, gate.reason);
    // The set still counts as one AI call, so English has the same limits as every other language.
    if (isEnglish(languageCode)) {
      const lines = linesInEnglish(english);
      nativeLines.set(nativeKey, lines);
      return respond(lines, false);
    }
    const { name } = getLanguageByCode(languageCode);
    const native = await translateLines(gate.apiKey, english.map(([, text]) => text), name);
    if (!native.ok) return respond(null, false, native.reason);

    const answer = await askGroq(readBackPrompt(name, native.lines), "read_back", LIST_SCHEMA, user.id);
    if (!answer.ok) return respond(null, false, answer.reason);
    const back = readList(answer.content, native.lines.length);
    if (!back) return respond(null, false, "The translations could not be checked, so they are not used.");
    const lines = checkedLines(english, native.lines, back);
    const kept = Object.values(lines).flat().length;
    console.info(`[spotter] ${nativeKey}: ${kept} of ${english.length} sentences kept`);
    if (kept === 0) return respond(null, false, "No translation passed the meaning check.");

    nativeLines.set(nativeKey, lines);
    return respond(lines, false);
  });
}
