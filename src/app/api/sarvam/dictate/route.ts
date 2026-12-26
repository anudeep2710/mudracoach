import { NextRequest } from "next/server";
import { assertSameOrigin, handle, requireUser } from "@/lib/http";
import { isSupportedLanguage } from "@/lib/languages";
import {
  badRequest,
  hasValidAudioMagic,
  liveGate,
  sarvamFetch,
  sarvamHeaders,
  sarvamResponse,
  thrownFailureReason,
  upstreamFailureReason,
} from "@/lib/sarvam";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MAX_AUDIO_BYTES = 4 * 1024 * 1024;

interface DictateData {
  /** Cleaned-up log text. Empty string whenever nothing was actually transcribed. */
  cleanText: string;
  /** Which Sarvam product really produced the text ("dictate" or the "saaras" fallback), or null in preview. */
  engine: "dictate" | "saaras" | null;
}

// Product 6: Sarvam Dictate (speech to clean, formatted log text)
// Endpoint: POST https://api.sarvam.ai/v2/dictate, falling back to Saaras speech-to-text.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    assertSameOrigin(req);
    const user = await requireUser(req);

    const declared = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_AUDIO_BYTES + 128 * 1024) {
      return badRequest("Audio clip is too large. Please keep it under 4 MB.", 413);
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return badRequest("Send the audio as multipart form data with a 'file' field.");
    }

    const fileEntry = formData.get("file");
    const audio = fileEntry !== null && typeof fileEntry !== "string" && fileEntry.size > 0 ? fileEntry : null;
    if (!audio) return badRequest("No audio clip uploaded for Dictate.");
    if (audio.size > MAX_AUDIO_BYTES) return badRequest("Audio clip is too large. Please keep it under 4 MB.", 413);
    const magic = new Uint8Array(await audio.slice(0, 16).arrayBuffer());
    if (!hasValidAudioMagic(magic)) {
      return badRequest("Unsupported audio format. Record a WebM, WAV, OGG, MP3, MP4, or FLAC clip.");
    }

    const langEntry = formData.get("language_code");
    const languageCode = typeof langEntry === "string" && isSupportedLanguage(langEntry) ? langEntry : null;

    // Preview never contains an invented workout or meal log: it would be saved as the user's own record.
    const preview = (reason: string) =>
      sarvamResponse<DictateData>({
        mode: "preview",
        reason: `${reason} Your audio was not transcribed.`,
        data: { cleanText: "", engine: null },
        latencyMs: Date.now() - startedAt,
      });

    const gate = await liveGate(req, user);
    if (!gate.live) return preview(gate.reason);

    const fileName = audio.name || "recovery-log.webm";

    try {
      const dictateForm = new FormData();
      dictateForm.append("file", audio, fileName);

      let engine: "dictate" | "saaras" = "dictate";
      let res = await sarvamFetch(
        "/v2/dictate",
        { method: "POST", headers: sarvamHeaders(gate.apiKey), body: dictateForm },
        20000
      );

      // If Dictate rejects the request, fall back to Saaras so the log still gets transcribed.
      // The response says which engine was really used.
      if (!res.ok && res.status !== 401 && res.status !== 403 && res.status !== 429) {
        const saarasForm = new FormData();
        saarasForm.append("file", audio, fileName);
        saarasForm.append("model", "saaras:v4");
        saarasForm.append("mode", "codemix");
        if (languageCode) saarasForm.append("language_code", languageCode);
        engine = "saaras";
        res = await sarvamFetch(
          "/speech-to-text",
          { method: "POST", headers: sarvamHeaders(gate.apiKey), body: saarasForm },
          20000
        );
      }

      if (!res.ok) return preview(await upstreamFailureReason("Sarvam Dictate", res));

      const data = (await res.json()) as Record<string, unknown> | null;
      const candidate = [data?.text, data?.transcript, data?.dictated_text].find(
        (v): v is string => typeof v === "string" && v.trim().length > 0
      );
      const cleanText = candidate ? candidate.trim() : "";

      const reasons: string[] = [];
      if (engine === "saaras") {
        reasons.push("Sarvam Dictate was unavailable, so this is a plain Saaras transcript without Dictate's clean-up.");
      }
      if (!cleanText) reasons.push("No clear speech was heard in this clip.");

      return sarvamResponse<DictateData>({
        mode: "live",
        ...(reasons.length ? { reason: reasons.join(" ") } : {}),
        data: { cleanText, engine },
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      return preview(thrownFailureReason("Sarvam Dictate", err));
    }
  });
}
