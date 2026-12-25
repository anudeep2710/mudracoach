import { NextRequest, NextResponse } from "next/server";
import { BoundedCache, resolveSarvamKey, SARVAM_BASE_URL, sarvamHeaders } from "@/lib/sarvam";
import { getLanguageByCode } from "@/lib/languages";

const translateCache = new BoundedCache<string>(200);

// Product 7: Mayura / Sarvam Translate (10 Indian languages real-time localization)
// Endpoint: POST https://api.sarvam.ai/translate
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = await req.json();
    const { text, sourceLanguageCode = "en-IN", targetLanguageCode = "hi-IN" } = body;

    if (!text || typeof text !== "string") {
      return NextResponse.json({ error: "Missing text to translate." }, { status: 400 });
    }

    if (sourceLanguageCode === targetLanguageCode) {
      return NextResponse.json({
        translatedText: text,
        cached: true,
        latencyMs: 0,
        product: "Mayura v1",
      });
    }

    const cacheKey = `${sourceLanguageCode}->${targetLanguageCode}:${text}`;
    const cached = translateCache.get(cacheKey);
    if (cached) {
      return NextResponse.json({
        translatedText: cached,
        cached: true,
        latencyMs: Date.now() - startedAt,
        product: "Mayura v1 (Cached)",
      });
    }

    const apiKey = resolveSarvamKey(req);
    const targetLang = getLanguageByCode(targetLanguageCode);
    if (!apiKey) {
      return NextResponse.json({
        translatedText: `${targetLang.sampleSquatCue} (${targetLang.name} preview — add API key for live Mayura translation)`,
        demoFallback: true,
        latencyMs: Date.now() - startedAt,
        product: "Mayura v1 (Demo Fallback)",
      });
    }

    const res = await fetch(`${SARVAM_BASE_URL}/translate`, {
      method: "POST",
      headers: sarvamHeaders(apiKey, "application/json"),
      body: JSON.stringify({
        input: text.slice(0, 1000),
        source_language_code: sourceLanguageCode,
        target_language_code: targetLanguageCode,
        model: "mayura:v1",
        mode: "colloquial",
        enable_preprocessing: true,
      }),
    });

    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Mayura Translate error (${res.status}): ${errText.slice(0, 300)}`, latencyMs },
        { status: res.status }
      );
    }

    const data = await res.json();
    const translatedText: string = data?.translated_text || text;
    translateCache.set(cacheKey, translatedText);

    return NextResponse.json({
      translatedText,
      cached: false,
      latencyMs,
      product: "Mayura v1",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Translate error", latencyMs: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
