import { NextRequest } from "next/server";
import { isSupportedLanguage } from "@/lib/languages";
import {
  badRequest,
  BoundedCache,
  liveGate,
  sarvamFetch,
  sarvamHeaders,
  sarvamResponse,
  thrownFailureReason,
  upstreamFailureReason,
} from "@/lib/sarvam";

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
  const startedAt = Date.now();

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return badRequest("Body must be a JSON object.");
    body = parsed as Record<string, unknown>;
  } catch {
    return badRequest("Body must be valid JSON.");
  }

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

  const gate = liveGate(req);
  if (!gate.live) return preview(gate.reason);

  try {
    const res = await sarvamFetch(
      "/translate",
      {
        method: "POST",
        headers: sarvamHeaders(gate.apiKey, "application/json"),
        body: JSON.stringify({
          input: text,
          source_language_code: source,
          target_language_code: target,
          model: "mayura:v1",
          mode: "colloquial",
          enable_preprocessing: true,
        }),
      },
      10000
    );

    if (!res.ok) return preview(await upstreamFailureReason("Mayura translate", res));

    const data = (await res.json()) as { translated_text?: unknown } | null;
    const translatedText = typeof data?.translated_text === "string" ? data.translated_text.trim() : "";
    if (!translatedText) return preview("Mayura translate returned no text.");

    translateCache.set(cacheKey, translatedText);
    return respond("live", translatedText, true, false);
  } catch (err) {
    return preview(thrownFailureReason("Mayura translate", err));
  }
}
