import { NextRequest } from "next/server";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import { getLanguageByCode } from "@/lib/languages";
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
import { createSingleFlight } from "@/lib/singleFlight";
import { voiceStyle } from "@/lib/voiceStyle";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Cache synthesized voice cues so repeated form corrections don't spend credits again.
const ttsCache = new BoundedCache<{ audioBase64: string; model: string }>(120);

/** Audio, or the reason there is none. A refusal belongs to the caller who was refused, not to anyone waiting. */
type Synthesis = { audioBase64: string; model: string } | { reason: string; refused: boolean };
const ttsFlight = createSingleFlight<Synthesis>();

interface TtsData {
  /** Base64 audio from Bulbul, or null when no audio was synthesized. */
  audioBase64: string | null;
  /** When true the client may read `text` aloud with the browser's own speech synthesis instead. */
  browserSpeechFallback: boolean;
  text: string;
  languageCode: string;
  /** Bulbul model that really produced the audio, or null. */
  model: string | null;
  cached: boolean;
}

function readAudio(data: unknown): string | null {
  if (typeof data !== "object" || data === null) return null;
  const record = data as { audios?: unknown; audio?: unknown };
  if (Array.isArray(record.audios) && typeof record.audios[0] === "string" && record.audios[0]) {
    return record.audios[0] as string;
  }
  return typeof record.audio === "string" && record.audio ? record.audio : null;
}

// Product 5: Bulbul text-to-speech (v4 flash first, bulbul:v3 fallback) in 10 Indian languages and English
// Endpoint: POST https://api.sarvam.ai/text-to-speech
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const body = await readJsonBody(req, 16 * 1024);

    const text = typeof body.text === "string" ? body.text.trim().slice(0, 480) : "";
    if (!text) return badRequest("Missing text for TTS.");

    const lang = getLanguageByCode(typeof body.languageCode === "string" ? body.languageCode : "hi-IN");
    // The coaching style chosen in Profile sets the speaking pace. Audio made at one pace is kept apart
    // from audio made at another, so a change of style is heard on the very next cue.
    const { pace } = voiceStyle(user.coachingTone);
    const cacheKey = `${lang.code}:${pace}:${text}`;

    // Cache hits are real Bulbul audio from an earlier call, and cost nothing, so they skip the rate limit.
    const cached = ttsCache.get(cacheKey);
    if (cached) {
      return sarvamResponse<TtsData>({
        mode: "live",
        data: {
          audioBase64: cached.audioBase64,
          browserSpeechFallback: false,
          text,
          languageCode: lang.code,
          model: cached.model,
          cached: true,
        },
        latencyMs: Date.now() - startedAt,
      });
    }

    const preview = (reason: string) =>
      sarvamResponse<TtsData>({
        mode: "preview",
        reason: `${reason} No Sarvam audio was generated; the browser's built-in voice can read the text instead.`,
        data: { audioBase64: null, browserSpeechFallback: true, text, languageCode: lang.code, model: null, cached: false },
        latencyMs: Date.now() - startedAt,
      });

    let led = false;
    const synthesize = async (): Promise<Synthesis> => {
      led = true;
      const gate = await liveGate(req, user);
      if (!gate.live) return { reason: gate.reason, refused: true };

      const post = (payload: Record<string, unknown>) =>
        sarvamFetch(
          "/text-to-speech",
          { method: "POST", headers: sarvamHeaders(gate.apiKey, "application/json"), body: JSON.stringify(payload) },
          15000
        );

      // The normal pace is left out, so the request is exactly what it was before styles existed.
      const paceField = pace === 1 ? {} : { pace };

      try {
        let model = "bulbul:v4-flash";
        let res = await post({
          text,
          target_language_code: lang.code,
          model,
          speaker: lang.speakerV4,
          ...paceField,
        });

        // Fall back to bulbul:v3 when the v4 model or speaker is rejected (not for auth or quota errors).
        if (!res.ok && res.status !== 401 && res.status !== 403 && res.status !== 429) {
          model = "bulbul:v3";
          res = await post({
            text,
            target_language_code: lang.code,
            model,
            speaker: lang.speakerV3,
            ...paceField,
          });
        }

        if (!res.ok) return { reason: await upstreamFailureReason("Bulbul text-to-speech", res), refused: false };

        const audioBase64 = readAudio(await res.json());
        if (!audioBase64) return { reason: "Bulbul text-to-speech returned no audio.", refused: false };

        ttsCache.set(cacheKey, { audioBase64, model });
        return { audioBase64, model };
      } catch (err) {
        return { reason: thrownFailureReason("Bulbul text-to-speech", err), refused: false };
      }
    };

    // The same words asked for twice at once are spoken once: later callers wait for the first caller's audio
    // and spend nothing. If the first caller was refused (their own limit), the next one tries with theirs.
    let result = await ttsFlight.run(cacheKey, synthesize);
    while (!led && "reason" in result && result.refused) result = await ttsFlight.run(cacheKey, synthesize);

    if ("reason" in result) return preview(result.reason);
    return sarvamResponse<TtsData>({
      mode: "live",
      data: {
        audioBase64: result.audioBase64,
        browserSpeechFallback: false,
        text,
        languageCode: lang.code,
        model: result.model,
        cached: !led,
      },
      latencyMs: Date.now() - startedAt,
    });
  });
}
