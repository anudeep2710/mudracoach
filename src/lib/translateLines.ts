import { LIST_SCHEMA, readList, translatePrompt } from "@/lib/coachLines";
import { sarvamFetch, sarvamHeaders, thrownFailureReason, upstreamFailureReason } from "@/lib/sarvam";

export type TranslatedLines = { ok: true; lines: string[] } | { ok: false; reason: string };

/**
 * Sarvam 105B translates a whole list in one call (about 1.6 s for 18 sentences). Mayura takes one text at a time
 * and runs a list together. The caller must have passed `liveGate` first. Never throws.
 */
export async function translateLines(apiKey: string, lines: readonly string[], languageName: string): Promise<TranslatedLines> {
  try {
    const res = await sarvamFetch(
      "/v1/chat/completions",
      {
        method: "POST",
        headers: sarvamHeaders(apiKey, "application/json"),
        body: JSON.stringify({
          model: "sarvam-105b",
          reasoning_effort: null, // thinking used up the whole answer and is not needed here
          temperature: 0.2,
          max_tokens: 3000,
          messages: [
            { role: "system", content: translatePrompt(languageName) },
            { role: "user", content: JSON.stringify({ lines }) },
          ],
          response_format: { type: "json_schema", json_schema: { name: "lines", strict: true, schema: LIST_SCHEMA } },
        }),
      },
      15000
    );
    if (!res.ok) return { ok: false, reason: await upstreamFailureReason("Sarvam 105B", res) };
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] } | null;
    const translated = readList(data?.choices?.[0]?.message?.content, lines.length);
    return translated ? { ok: true, lines: translated } : { ok: false, reason: "Sarvam 105B did not return every translation." };
  } catch (err) {
    return { ok: false, reason: thrownFailureReason("Sarvam 105B", err) };
  }
}
