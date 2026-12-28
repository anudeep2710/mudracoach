import { LIST_SCHEMA, readList, translatePrompt } from "@/lib/coachLines";
import { sarvamFetch, sarvamHeaders, thrownFailureReason, upstreamFailureReason } from "@/lib/sarvam";

export type SarvamAnswer = { ok: true; content: string } | { ok: false; reason: string };
export type TranslatedLines = { ok: true; lines: string[] } | { ok: false; reason: string };

/**
 * One answer from Sarvam 105B in the shape of `schema`, still to be checked by the caller, or why there is none.
 * The caller must have passed `liveGate` first. Never throws.
 */
export async function askSarvam(
  apiKey: string,
  messages: { role: "system" | "user"; content: string }[],
  name: string,
  schema: object,
  { timeoutMs, temperature }: { timeoutMs: number; temperature: number }
): Promise<SarvamAnswer> {
  try {
    const res = await sarvamFetch(
      "/v1/chat/completions",
      {
        method: "POST",
        headers: sarvamHeaders(apiKey, "application/json"),
        body: JSON.stringify({
          model: "sarvam-105b",
          reasoning_effort: null, // thinking used up the whole answer and is not needed here
          temperature,
          max_tokens: 3000,
          messages,
          response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
        }),
      },
      timeoutMs
    );
    if (!res.ok) return { ok: false, reason: await upstreamFailureReason("Sarvam 105B", res) };
    const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] } | null;
    const content = data?.choices?.[0]?.message?.content;
    return typeof content === "string" && content ? { ok: true, content } : { ok: false, reason: "Sarvam 105B returned no answer." };
  } catch (err) {
    return { ok: false, reason: thrownFailureReason("Sarvam 105B", err) };
  }
}

/**
 * Sarvam 105B translates a whole list in one call (about 1.6 s for 18 sentences). Mayura takes one text at a time
 * and runs a list together. The caller must have passed `liveGate` first. Never throws.
 */
export async function translateLines(apiKey: string, lines: readonly string[], languageName: string): Promise<TranslatedLines> {
  const answer = await askSarvam(
    apiKey,
    [
      { role: "system", content: translatePrompt(languageName) },
      { role: "user", content: JSON.stringify({ lines }) },
    ],
    "lines",
    LIST_SCHEMA,
    { timeoutMs: 15000, temperature: 0.2 }
  );
  if (!answer.ok) return answer;
  const translated = readList(answer.content, lines.length);
  return translated ? { ok: true, lines: translated } : { ok: false, reason: "Sarvam 105B did not return every translation." };
}
