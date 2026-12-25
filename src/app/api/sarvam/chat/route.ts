import { NextRequest, NextResponse } from "next/server";
import { resolveSarvamKey, SARVAM_BASE_URL, sarvamHeaders } from "@/lib/sarvam";
import { getLanguageByCode } from "@/lib/languages";

// Product 1: Sarvam 105B (System-2 reasoning, workout mutation, and Indian ghar-ka-khana nutrition swaps)
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const body = await req.json();
    const {
      message,
      languageCode = "hi-IN",
      exercise = "Squat",
      poseContext = "",
      documentContext = "",
      mode = "coach",
    } = body;

    const lang = getLanguageByCode(languageCode);
    const apiKey = resolveSarvamKey(req);

    if (!apiKey) {
      return NextResponse.json(
        {
          error: "SARVAM_API_KEY not configured. Add it in .env.local or paste your Indus key in the top-right BYOK drawer.",
          demoFallback: true,
          reply:
            mode === "parents"
              ? `Namaste! Aaj 15 minute aaram se walk karte hain — ghutnon par zyada zor mat daliye, aur paani peete rahiye.`
              : `Got it! Let's protect your joints on ${exercise}: switch to Wall-Supported Half Squats (3x8, controlled tempo) and post-workout have 100g sautéed paneer + 1 bowl moong dal (~26g protein).`,
          voiceCue: lang.sampleSquatCue,
          swappedExercise: "Wall-Supported Half Squat (Joint-Safe)",
          indianNutritionSwap: "100g Paneer Bhurji + 1 Moong Dal Chilla (~26g protein, low GI)",
          latencyMs: Date.now() - startedAt,
          product: "Sarvam 105B (Demo Fallback)",
        },
        { status: 200 }
      );
    }

    const systemPrompt =
      mode === "parents"
        ? `You are MudraCoach's warm, deeply respectful Indian family wellness caller speaking to an older Indian parent in ${lang.name} (${lang.code}). Keep replies under 35 words, warm, culturally respectful (use Ji / Aunty / Uncle tone naturally), focused on gentle walking, hydration, and joint safety.`
        : `You are MudraCoach, an India-first biomechanics, rehab, and ghar-ka-khana fitness coach powered by Sarvam 105B.
User's preferred language: ${lang.name} (${lang.code}).
Current exercise: ${exercise}.
Live pose telemetry: ${poseContext || "None provided"}.
Medical/food document context: ${documentContext || "None uploaded yet"}.

Respond strictly in valid JSON with these keys:
- "reply": concise 2-3 sentence actionable coaching response (in natural ${lang.name} or Hinglish/code-mix matching the user)
- "voiceCue": ultra-short 6-12 word spoken cue in ${lang.name} script for instant TTS playback
- "swappedExercise": specific joint-safe exercise swap if pain/fatigue mentioned, else keep current exercise with cue
- "indianNutritionSwap": specific Indian home-food (ghar-ka-khana) protein/recovery recommendation (e.g., paneer, moong dal, curd, sprouts, eggs, sattu, ragi)`;

    const payload = {
      model: "sarvam-105b",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: message || `Give me a quick coaching tip and Indian recovery meal for ${exercise}.` },
      ],
      temperature: 0.4,
      max_tokens: 450,
    };

    // Prefer /v1/chat/completions; gracefully fall back to /v2/chat/completions if needed
    let res = await fetch(`${SARVAM_BASE_URL}/v1/chat/completions`, {
      method: "POST",
      headers: sarvamHeaders(apiKey, "application/json"),
      body: JSON.stringify(payload),
    });

    if (!res.ok && res.status === 404) {
      res = await fetch(`${SARVAM_BASE_URL}/v2/chat/completions`, {
        method: "POST",
        headers: sarvamHeaders(apiKey, "application/json"),
        body: JSON.stringify(payload),
      });
    }

    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Sarvam 105B error (${res.status}): ${errText.slice(0, 300)}`, latencyMs },
        { status: res.status }
      );
    }

    const data = await res.json();
    const rawContent: string = data?.choices?.[0]?.message?.content ?? "";

    let parsed: Record<string, string> = {};
    try {
      const cleaned = rawContent.replace(/```json\s*/gi, "").replace(/```/g, "").trim();
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start !== -1 && end !== -1) {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      }
    } catch {
      parsed = {};
    }

    return NextResponse.json({
      reply: parsed.reply || rawContent,
      voiceCue: parsed.voiceCue || (parsed.reply || rawContent).slice(0, 140),
      swappedExercise: parsed.swappedExercise || exercise,
      indianNutritionSwap:
        parsed.indianNutritionSwap || "100g Paneer + 1 katori Moong Dal + Dahi (~26g protein)",
      latencyMs,
      model: data?.model || "sarvam-105b",
      product: "Sarvam 105B",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown chat error", latencyMs: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
