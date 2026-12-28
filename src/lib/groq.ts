import { safeExternalFetch } from "@/lib/egress";
import { rateLimit, type RateLimitOptions } from "@/lib/rateLimit";

// Groq is the backup writer of the warnings before a set and the summary after it, for when Sarvam 105B gives
// nothing usable (app/api/spotter/words.ts). It is not a Sarvam product and is never shown as one.

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
/** The 20b model left mistakes out or returned nothing in about one call in three; this one did not. */
export const GROQ_MODEL = "openai/gpt-oss-120b";
/** Measured at about one second for a whole exercise. */
const TIMEOUT_MS = 6000;
/** Measured at 200 to 500 tokens. The key allows 8,000 a minute, and this ceiling is what counts towards it. */
const MAX_TOKENS = 1500;

// Each key allows 10 requests a minute and 100 a day for the whole app (measured 28 Dec 2026), so these stay
// a little below that. They are counted per server instance; Groq's own 429 is the final limit.
const MINUTE_LIMIT: RateLimitOptions = { limit: 8, windowMs: 60 * 1000 };
const DAY_LIMIT: RateLimitOptions = { limit: 90, windowMs: 24 * 60 * 60 * 1000 };
const USER_LIMIT: RateLimitOptions = { limit: 10, windowMs: 10 * 60 * 1000 };
/** A key Groq refuses (revoked, blocked) is left alone for this long. */
const REFUSED_MS = 10 * 60 * 1000;
/** No further key is tried after this long, so a slow Groq cannot hold the request up once per key. */
const GIVE_UP_MS = 7000;

/** Until when each key is left alone, by its place in the list. */
const pausedUntil = new Map<number, number>();

/** The main key first, then the backups in order. */
function groqKeys(): string[] {
  const all = [process.env.GROQ_API_KEY ?? "", ...(process.env.GROQ_API_KEY_BACKUPS ?? "").split(",")];
  return [...new Set(all.map((key) => key.trim()).filter(Boolean))];
}

export const isGroqConfigured = () => groqKeys().length > 0;

export type GroqAnswer = { ok: true; content: string } | { ok: false; reason: string };

const fail = (reason: string): GroqAnswer => ({ ok: false, reason });

/**
 * One answer in the shape of `schema`, still to be checked by the caller, or why there is none. Never throws.
 * When a key fails, the next one is tried. Keys are named by number in the log, never shown.
 */
export async function askGroq(prompt: string, name: string, schema: object, userId: string): Promise<GroqAnswer> {
  const keys = groqKeys();
  if (keys.length === 0) return fail("Groq is not connected on this server (GROQ_API_KEY is not set).");
  let last = fail("The Groq coach has reached its limit for now.");
  if (!rateLimit(`groq:u:${userId}`, USER_LIMIT).allowed) return last;

  const body = JSON.stringify({
    model: GROQ_MODEL,
    messages: [{ role: "user", content: prompt }],
    reasoning_effort: "low",
    include_reasoning: false,
    temperature: 0.6,
    max_completion_tokens: MAX_TOKENS,
    response_format: { type: "json_schema", json_schema: { name, strict: true, schema } },
  });
  const startedAt = Date.now();

  for (const [i, apiKey] of keys.entries()) {
    if (Date.now() - startedAt > GIVE_UP_MS) break;
    if (Date.now() < (pausedUntil.get(i) ?? 0)) continue;
    if (!rateLimit(`groq:minute:${i}`, MINUTE_LIMIT).allowed || !rateLimit(`groq:day:${i}`, DAY_LIMIT).allowed) continue;
    const log = (what: string) => console.warn(`[groq] key ${i + 1} of ${keys.length}: ${what}`);
    try {
      const res = await safeExternalFetch(
        GROQ_URL,
        { method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" }, body },
        TIMEOUT_MS
      );
      if (res.ok) {
        const data = (await res.json()) as { choices?: { message?: { content?: unknown } }[] } | null;
        const content = data?.choices?.[0]?.message?.content;
        return typeof content === "string" && content ? { ok: true, content } : fail("Groq returned no answer.");
      }
      if (res.status === 429) {
        const wait = Number(res.headers.get("retry-after"));
        pausedUntil.set(i, Date.now() + (Number.isFinite(wait) && wait > 0 ? Math.min(wait, 86_400) : 60) * 1000);
        log("rate limit reached");
        last = fail("The Groq coach has reached its limit for now.");
        continue;
      }
      const text = (await res.text().catch(() => "")).slice(0, 300);
      log(`HTTP ${res.status}: ${text}`);
      last = fail(`Groq is unavailable right now (HTTP ${res.status}).`);
      if (text.includes("json_validate_failed")) return last; // the answer was bad, not the key
      if (res.status < 500) pausedUntil.set(i, Date.now() + REFUSED_MS);
    } catch (err) {
      log(`call failed: ${err instanceof Error ? err.message : err}`);
      last = fail(err instanceof Error && err.name === "TimeoutError" ? "Groq timed out." : "Groq could not be reached.");
    }
  }
  return last;
}
