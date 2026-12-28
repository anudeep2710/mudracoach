import { NextRequest } from "next/server";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import { isSupportedLanguage } from "@/lib/languages";
import { mayuraTranslate } from "@/lib/mayura";
import { badRequest, BoundedCache, liveGate, sarvamResponse } from "@/lib/sarvam";

export const dynamic = "force-dynamic";
export const maxDuration = 20;

const translateCache = new BoundedCache<string>(200);

interface TranslateData {
  /** The translation, or the original text unchanged when `translated` is false. */
  translatedText: string;
  /** True only when Mayura really translated the text. */
  translated: boolean;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  cached: boolean;
}

function languageCode(value: unknown, fallback: string): string | null {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string") return null;
  return value === "en-IN" || isSupportedLanguage(value) ? value : null;
}

// Product 7: Mayura (Sarvam Translate) across the 10 supported Indian languages and English
// Endpoint: POST https://api.sarvam.ai/translate
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const body = await readJsonBody(req, 16 * 1024);

    const text = typeof body.text === "string" ? body.text.trim().slice(0, 1000) : "";
    if (!text) return badRequest("Missing text to translate.");

    const source = languageCode(body.sourceLanguageCode, "en-IN");
    const target = languageCode(body.targetLanguageCode, "hi-IN");
    if (!source || !target) return badRequest("Unsupported language code.");

    const respond = (mode: "live" | "preview", translatedText: string, translated: boolean, cached: boolean, reason?: string) =>
      sarvamResponse<TranslateData>({
        mode,
        reason,
        data: { translatedText, translated, sourceLanguageCode: source, targetLanguageCode: target, cached },
        latencyMs: Date.now() - startedAt,
      });

    // Preview returns the ORIGINAL text, clearly marked untranslated. It never substitutes an unrelated phrase.
    const preview = (reason: string) => respond("preview", text, false, false, `${reason} The text is shown untranslated.`);

    if (source === target) {
      return respond("preview", text, false, false, "Source and target language are the same, so no translation was needed.");
    }

    const cacheKey = `${source}->${target}:${text}`;
    const cached = translateCache.get(cacheKey);
    if (cached) return respond("live", cached, true, true);

    const gate = await liveGate(req, user);
    if (!gate.live) return preview(gate.reason);

    const result = await mayuraTranslate(gate.apiKey, text, source, target);
    if (!result.ok) return preview(result.reason);
    translateCache.set(cacheKey, result.text);
    return respond("live", result.text, true, false);
  });
}
