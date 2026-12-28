import { askGroq } from "@/lib/groq";
import { askSarvam, translateLines } from "@/lib/translateLines";
import type { Services } from "./words";

/** The real services for one request. The caller must have passed `liveGate` first. */
export function liveServices(apiKey: string, userId: string): Services {
  return {
    sarvam: (prompt, name, schema, timeoutMs) => askSarvam(apiKey, [{ role: "user", content: prompt }], name, schema, { timeoutMs, temperature: 0.6 }),
    groq: (prompt, name, schema) => askGroq(prompt, name, schema, userId),
    translate: (lines, languageName) => translateLines(apiKey, lines, languageName),
  };
}
