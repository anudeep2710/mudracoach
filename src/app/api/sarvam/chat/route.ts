import { NextRequest } from "next/server";
import { getOptionalUser } from "@/lib/auth";
import { getLanguageByCode, type IndianLanguage } from "@/lib/languages";
import {
  badRequest,
  liveGate,
  sarvamFetch,
  sarvamHeaders,
  sarvamResponse,
  thrownFailureReason,
  upstreamFailureReason,
} from "@/lib/sarvam";
import type { UserProfile } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

interface ChatData {
  reply: string;
  voiceCue: string;
  swappedExercise: string;
  indianNutritionSwap: string;
  /** Model id reported by Sarvam, or null in preview mode. */
  model: string | null;
  personalized: boolean;
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

const DIET_LABELS: Record<string, string> = {
  veg: "vegetarian (no meat, fish or eggs)",
  non_veg: "non-vegetarian",
  eggetarian: "vegetarian plus eggs",
  vegan: "vegan (no dairy, eggs, meat or honey)",
  jain: "Jain (vegetarian, no onion, garlic or root vegetables)",
};

// Canned, clearly generic preview food ideas that at least respect the saved diet.
const PREVIEW_MEALS: Record<string, string> = {
  veg: "Paneer bhurji with a moong dal chilla and a bowl of curd",
  non_veg: "Grilled chicken or egg bhurji with dal and roti",
  eggetarian: "Egg bhurji with a moong dal chilla and curd",
  vegan: "Sattu drink with sprouted moong chaat and peanuts",
  jain: "Paneer with moong dal and curd (no onion or garlic)",
};

function profileBlock(user: UserProfile | null): string {
  if (!user) {
    return "Athlete profile: not signed in. No injuries, physio note or diet are known, so ask before assuming and keep advice conservative.";
  }
  const injuries = user.injuryFlags.length ? user.injuryFlags.join(", ") : "none reported";
  const physio = user.activePhysioNote ? user.activePhysioNote.slice(0, 1200) : "none";
  const body = [
    user.age !== null ? `age ${user.age}` : "",
    user.heightCm !== null ? `${user.heightCm} cm` : "",
    user.weightKg !== null ? `${user.weightKg} kg` : "",
  ]
    .filter(Boolean)
    .join(", ");

  return `Athlete profile (personalize every answer to this person):
- Name: ${user.fullName}
- Coaching tone they asked for: ${user.coachingTone}
- Where they train: ${user.workoutSetting}
- Goal: ${user.fitnessGoal}
- Experience: ${user.experienceLevel}
- Diet: ${DIET_LABELS[user.dietPreference] ?? user.dietPreference}
- Body: ${body || "not provided"}
- Injury flags: ${injuries}
- Active physio note: ${physio}

Hard safety rules:
- Never suggest an exercise that loads a flagged injury area; offer a joint-safe alternative instead.
- If the physio note restricts something, follow the physio note over everything else.
- Only recommend food that fits their diet exactly.
- Only suggest equipment available where they train.
- You are a coach, not a doctor. For sharp, severe or worsening pain, tell them to stop and see a doctor or physiotherapist.`;
}

function previewData(user: UserProfile | null, lang: IndianLanguage, exercise: string, parents: boolean): ChatData {
  const meal = PREVIEW_MEALS[user?.dietPreference ?? "veg"] ?? PREVIEW_MEALS.veg;
  return {
    reply: parents
      ? "Preview tip: a relaxed 15-minute walk, regular sips of water, and no strain on the knees."
      : `Preview tip for ${exercise}: move slowly and with control, stop if anything hurts, and choose an easier variation when a joint feels strained. Connect Sarvam for coaching based on your own profile.`,
    voiceCue: lang.sampleSquatCue,
    swappedExercise: exercise,
    indianNutritionSwap: `${meal} (generic preview suggestion)`,
    model: null,
    personalized: false,
  };
}

// Product 1: Sarvam 105B (reasoning, workout swaps, Indian home-food nutrition), personalized to the signed-in user.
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

  const user = await getOptionalUser(req);
  const lang = getLanguageByCode(clip(body.languageCode, 10) || user?.preferredLanguage || "hi-IN");
  const exercise = clip(body.exercise, 80) || "Squat";
  const message = clip(body.message, 2000);
  const poseContext = clip(body.poseContext, 600);
  const documentContext = clip(body.documentContext, 3000);
  // The request's `mode` picks the persona; it is unrelated to the envelope's live/preview `mode`.
  const parents = body.mode === "parents";

  const preview = (reason: string) =>
    sarvamResponse<ChatData>({
      mode: "preview",
      reason,
      data: previewData(user, lang, exercise, parents),
      latencyMs: Date.now() - startedAt,
    });

  const gate = liveGate(req);
  if (!gate.live) return preview(gate.reason);

  const systemPrompt = parents
    ? `You are MudraCoach's warm, deeply respectful Indian family wellness caller speaking to an older Indian parent in ${lang.name} (${lang.code}). Keep replies under 35 words, warm and culturally respectful, focused on gentle walking, hydration and joint safety.

${profileBlock(user)}

Respond strictly in valid JSON with keys "reply", "voiceCue" (6-12 words in ${lang.name} script), "swappedExercise", "indianNutritionSwap".`
    : `You are MudraCoach, an India-first biomechanics, rehab and home-food fitness coach.
Reply language: ${lang.name} (${lang.code}).
Current exercise: ${exercise}.
Live pose telemetry: ${poseContext || "None provided"}.
Medical/food document context: ${documentContext || "None uploaded yet"}.

${profileBlock(user)}

Respond strictly in valid JSON with these keys:
- "reply": concise 2-3 sentence actionable coaching response in natural ${lang.name} (or code-mix matching the user), in the coaching tone they asked for, addressing them by first name when known
- "voiceCue": ultra-short 6-12 word spoken cue in ${lang.name} script for instant TTS playback
- "swappedExercise": a specific joint-safe exercise swap if pain, fatigue or an injury flag applies, else the current exercise
- "indianNutritionSwap": one specific Indian home-food protein/recovery recommendation that fits their diet`;

  const payload = {
    model: "sarvam-105b",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: message || `Give me a quick coaching tip and Indian recovery meal for ${exercise}.` },
    ],
    temperature: 0.4,
    max_tokens: 450,
  };
  const init: RequestInit = {
    method: "POST",
    headers: sarvamHeaders(gate.apiKey, "application/json"),
    body: JSON.stringify(payload),
  };

  try {
    let res = await sarvamFetch("/v1/chat/completions", init, 20000);
    if (res.status === 404) {
      res = await sarvamFetch("/v2/chat/completions", init, 20000);
    }
    if (!res.ok) return preview(await upstreamFailureReason("Sarvam 105B", res));

    const raw: unknown = await res.json();
    const root = (raw ?? {}) as { model?: unknown; choices?: { message?: { content?: unknown } }[] };
    const content = root.choices?.[0]?.message?.content;
    const rawContent = typeof content === "string" ? content.trim() : "";
    if (!rawContent) return preview("Sarvam 105B returned an empty answer. Showing a preview instead.");

    let parsed: Record<string, unknown> = {};
    try {
      const cleaned = rawContent.replace(/```json\s*/gi, "").replace(/```/g, "").trim();
      const start = cleaned.indexOf("{");
      const end = cleaned.lastIndexOf("}");
      if (start !== -1 && end > start) {
        const candidate: unknown = JSON.parse(cleaned.slice(start, end + 1));
        if (candidate && typeof candidate === "object" && !Array.isArray(candidate)) {
          parsed = candidate as Record<string, unknown>;
        }
      }
    } catch {
      parsed = {};
    }

    const field = (key: string): string => (typeof parsed[key] === "string" ? (parsed[key] as string).trim() : "");
    const reply = field("reply") || rawContent;

    return sarvamResponse<ChatData>({
      mode: "live",
      data: {
        reply,
        voiceCue: field("voiceCue") || reply.slice(0, 140),
        // Empty string means the model gave no value; nothing is invented to fill the gap.
        swappedExercise: field("swappedExercise") || exercise,
        indianNutritionSwap: field("indianNutritionSwap"),
        model: typeof root.model === "string" ? root.model : "sarvam-105b",
        personalized: user !== null,
      },
      latencyMs: Date.now() - startedAt,
    });
  } catch (err) {
    return preview(thrownFailureReason("Sarvam 105B", err));
  }
}
