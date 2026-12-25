import { NextRequest, NextResponse } from "next/server";
import { BoundedCache, resolveSarvamKey, SARVAM_BASE_URL, sarvamHeaders } from "@/lib/sarvam";
import { getLanguageByCode } from "@/lib/languages";

// Cache synthesized voice cues so repeated form corrections don't burn hackathon credits
const ttsCache = new BoundedCache<{ audioBase64: string; modelUsed: string }>(120);

// Product 5: Bulbul v4 Flash (Ultra-low-latency <250ms Text-to-Speech in 10 Indian languages)
// Endpoint: POST https://api.sarvam.ai/text-to-speech
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = await req.json();
    const { text, languageCode = "hi-IN" } = body;

    if (!text || typeof text !== "string") {
      return NextResponse.json({ error: "Missing text for TTS." }, { status: 400 });
    }

    const trimmed = text.trim().slice(0, 480);
    const lang = getLanguageByCode(languageCode);
    const cacheKey = `${lang.code}:${trimmed}`;

    const cached = ttsCache.get(cacheKey);
    if (cached) {
      return NextResponse.json({
        audioBase64: cached.audioBase64,
        cached: true,
        latencyMs: Date.now() - startedAt,
        model: cached.modelUsed,
        product: "Bulbul v4 Flash (Cached)",
      });
    }

    const apiKey = resolveSarvamKey(req);
    if (!apiKey) {
      return NextResponse.json({
        audioBase64: null,
        demoFallback: true,
        browserSpeechFallback: true,
        text: trimmed,
        languageCode: lang.code,
        latencyMs: Date.now() - startedAt,
        product: "Bulbul v4 Flash (Browser Fallback — Add API Key)",
      });
    }

    // Try bulbul:v4-flash first
    let modelUsed = "bulbul:v4-flash";
    let res = await fetch(`${SARVAM_BASE_URL}/text-to-speech`, {
      method: "POST",
      headers: sarvamHeaders(apiKey, "application/json"),
      body: JSON.stringify({
        text: trimmed,
        language_code: lang.code,
        model: "bulbul:v4-flash",
        speaker: lang.speakerV4,
      }),
    });

    // Graceful fallback to bulbul:v3 payload shape if v4 speaker/model rejects for a specific language
    if (!res.ok) {
      modelUsed = "bulbul:v3";
      res = await fetch(`${SARVAM_BASE_URL}/text-to-speech`, {
        method: "POST",
        headers: sarvamHeaders(apiKey, "application/json"),
        body: JSON.stringify({
          inputs: [trimmed],
          target_language_code: lang.code,
          model: "bulbul:v3",
          speaker: lang.speakerV3,
        }),
      });
    }

    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        {
          error: `Bulbul TTS error (${res.status}): ${errText.slice(0, 300)}`,
          browserSpeechFallback: true,
          latencyMs,
        },
        { status: res.status }
      );
    }

    const data = await res.json();
    const audioBase64: string | null = data?.audios?.[0] || data?.audio || null;

    if (audioBase64) {
      ttsCache.set(cacheKey, { audioBase64, modelUsed });
    }

    return NextResponse.json({
      audioBase64,
      cached: false,
      latencyMs,
      model: modelUsed,
      product: "Bulbul v4 Flash",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "TTS error", latencyMs: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
