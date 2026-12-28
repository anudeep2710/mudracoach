import { sarvamFetch, sarvamHeaders, thrownFailureReason, upstreamFailureReason } from "@/lib/sarvam";

export type Translation = { ok: true; text: string } | { ok: false; reason: string };

/**
 * Mayura (Sarvam Translate). The caller must have passed `liveGate` first. Never throws.
 * `nativeScript` also writes everyday English words ("hips") in the target script, so a voice can read them.
 */
export async function mayuraTranslate(
  apiKey: string,
  text: string,
  source: string,
  target: string,
  opts: { timeoutMs?: number; nativeScript?: boolean } = {}
): Promise<Translation> {
  try {
    const res = await sarvamFetch(
      "/translate",
      {
        method: "POST",
        headers: sarvamHeaders(apiKey, "application/json"),
        body: JSON.stringify({
          input: text,
          source_language_code: source,
          target_language_code: target,
          model: "mayura:v1",
          mode: "modern-colloquial",
          enable_preprocessing: true,
          ...(opts.nativeScript ? { output_script: "spoken-form-in-native" } : {}),
        }),
      },
      opts.timeoutMs ?? 10000
    );
    if (!res.ok) return { ok: false, reason: await upstreamFailureReason("Mayura translate", res) };
    const data = (await res.json()) as { translated_text?: unknown } | null;
    const translated = typeof data?.translated_text === "string" ? data.translated_text.trim() : "";
    return translated ? { ok: true, text: translated } : { ok: false, reason: "Mayura translate returned no text." };
  } catch (err) {
    return { ok: false, reason: thrownFailureReason("Mayura translate", err) };
  }
}
