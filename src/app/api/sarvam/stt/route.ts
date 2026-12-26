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

interface SttData {
  /** What Sarvam heard. Empty string whenever nothing was actually transcribed. */
  transcript: string;
  languageCode: string | null;
  /** Model that produced the transcript, or null in preview mode. */
  model: string | null;
}

// Product 4: Saaras (speech-to-text with Indian code-mix support)
// Endpoint: POST https://api.sarvam.ai/speech-to-text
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
    if (!audio) return badRequest("No audio clip uploaded.");
    if (audio.size > MAX_AUDIO_BYTES) return badRequest("Audio clip is too large. Please keep it under 4 MB.", 413);
    const magic = new Uint8Array(await audio.slice(0, 16).arrayBuffer());
    if (!hasValidAudioMagic(magic)) {
      return badRequest("Unsupported audio format. Record a WebM, WAV, OGG, MP3, MP4, or FLAC clip.");
    }

    const langEntry = formData.get("language_code");
    const languageCode = typeof langEntry === "string" && isSupportedLanguage(langEntry) ? langEntry : null;

    // Preview never contains a made-up transcript: an invented sentence here would be treated
    // as something the user said (e.g. a pain report) and would steer their coaching.
    const preview = (reason: string) =>
      sarvamResponse<SttData>({
        mode: "preview",
        reason: `${reason} Your audio was not transcribed.`,
        data: { transcript: "", languageCode, model: null },
        latencyMs: Date.now() - startedAt,
      });

    const gate = await liveGate(req, user);
    if (!gate.live) return preview(gate.reason);

    const buildForm = (model: string): FormData => {
      const form = new FormData();
      form.append("file", audio, audio.name || "command.webm");
      form.append("model", model);
      form.append("mode", "codemix");
      if (languageCode) form.append("language_code", languageCode);
      return form;
    };

    try {
      let model = "saaras:v4";
      let res = await sarvamFetch(
        "/speech-to-text",
        { method: "POST", headers: sarvamHeaders(gate.apiKey), body: buildForm(model) },
        20000
      );

      // Retry on saaras:v3 if this account or request shape does not accept v4.
      if (res.status === 400 || res.status === 422) {
        model = "saaras:v3";
        res = await sarvamFetch(
          "/speech-to-text",
          { method: "POST", headers: sarvamHeaders(gate.apiKey), body: buildForm(model) },
          20000
        );
      }

      if (!res.ok) return preview(await upstreamFailureReason("Saaras speech-to-text", res));

      const data = (await res.json()) as { transcript?: unknown; language_code?: unknown } | null;
      const transcript = typeof data?.transcript === "string" ? data.transcript.trim() : "";

      return sarvamResponse<SttData>({
        mode: "live",
        // An empty transcript from a real call is a real result (silence / unclear audio), so it stays "live".
        ...(transcript ? {} : { reason: "Saaras heard no clear speech in this clip." }),
        data: {
          transcript,
          languageCode: typeof data?.language_code === "string" ? data.language_code : languageCode,
          model,
        },
        latencyMs: Date.now() - startedAt,
      });
    } catch (err) {
      return preview(thrownFailureReason("Saaras speech-to-text", err));
    }
  });
}
