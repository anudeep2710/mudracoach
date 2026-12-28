import { NextRequest } from "next/server";
import { cleanDocumentText } from "@/lib/docCondense";
import { handle, readJsonBody, requireUser } from "@/lib/http";
import {
  extractionMessages,
  outOfRange,
  parseJsonObject,
  parseSuggestions,
  suggestionMessages,
  unreadSentence,
  verifyRows,
  type ReportInsights,
} from "@/lib/labInsights";
import { getLanguageByCode } from "@/lib/languages";
import { lookupTest } from "@/lib/medlinePlus";
import {
  liveGate,
  sarvamFetch,
  sarvamHeaders,
  sarvamResponse,
  thrownFailureReason,
  upstreamFailureReason,
} from "@/lib/sarvam";
import type { UserProfile } from "@/lib/types";

export const dynamic = "force-dynamic";
// Two model calls in a row: reading the rows (about 10 s on a 17-page report) and writing suggestions (about 3 s).
export const maxDuration = 60;

const MAX_TEXT_CHARS = 20000;

const DIET_LABELS: Record<string, string> = {
  veg: "vegetarian (no meat, fish or eggs)",
  non_veg: "non-vegetarian",
  eggetarian: "vegetarian plus eggs",
  vegan: "vegan (no dairy, eggs, meat or honey)",
  jain: "Jain (vegetarian, no onion, garlic or root vegetables)",
};

function profileFacts(user: UserProfile): string {
  const body = [
    user.age !== null ? `age ${user.age}` : "",
    user.heightCm !== null ? `${user.heightCm} cm` : "",
    user.weightKg !== null ? `${user.weightKg} kg` : "",
  ]
    .filter(Boolean)
    .join(", ");
  const physio = user.activePhysioNote
    ? user.activePhysioNote.slice(0, 1200)
    : user.physioNoteUnreadable
    ? "a note is saved but could not be read just now, so assume there are restrictions and keep advice gentle"
    : "none";
  return [
    `- Body: ${body || "not provided"}`,
    `- Goal: ${user.fitnessGoal}`,
    `- Experience: ${user.experienceLevel}`,
    `- Where they train (use only equipment available there): ${user.workoutSetting}`,
    `- Diet: ${DIET_LABELS[user.dietPreference] ?? user.dietPreference}`,
    `- Injury flags (never load these areas): ${user.injuryFlags.length ? user.injuryFlags.join(", ") : "none reported"}`,
    `- Active physio note (follow it over everything else): ${physio}`,
  ].join("\n");
}

const MAX_REFERENCES = 8;
const EMPTY: ReportInsights = { results: [], droppedRows: 0, summary: "", improve: [], exercises: [], tips: [], askDoctor: [] };

/** One JSON-mode completion with reasoning off: this is copying and short writing, and reasoning tokens eat the output budget. */
async function complete(apiKey: string, messages: { system: string; user: string }, maxTokens: number, timeoutMs: number, temperature: number) {
  const init: RequestInit = {
    method: "POST",
    headers: sarvamHeaders(apiKey, "application/json"),
    body: JSON.stringify({
      model: "sarvam-105b",
      reasoning_effort: null,
      response_format: { type: "json_object" },
      temperature,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: messages.system },
        { role: "user", content: messages.user },
      ],
    }),
  };
  const res = await sarvamFetch("/v1/chat/completions", init, timeoutMs);
  if (!res.ok) return { ok: false as const, reason: await upstreamFailureReason("Sarvam 105B", res) };
  const root = ((await res.json()) ?? {}) as { choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] };
  const first = root.choices?.[0];
  const content = typeof first?.message?.content === "string" ? first.message.content : "";
  if (!content || first?.finish_reason === "length") {
    return { ok: false as const, reason: "Sarvam 105B did not finish its answer." };
  }
  return { ok: true as const, parsed: parseJsonObject(content) };
}

// POST /api/sarvam/insights  { text, languageCode? }
// Reads the test results out of a scanned report's text, checks them against that text, and writes
// suggestions from the checked out-of-range results only. Nothing is invented in preview mode.
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    const user = await requireUser(req);
    const body = await readJsonBody(req, 64 * 1024);
    // Name, ID, address, phone and date lines are dropped before anything is sent to the model, and the
    // model's rows are checked against this same cleaned text.
    const text = typeof body.text === "string" ? cleanDocumentText(body.text.slice(0, MAX_TEXT_CHARS)).trim() : "";
    const lang = getLanguageByCode((typeof body.languageCode === "string" ? body.languageCode.slice(0, 10) : "") || user.preferredLanguage || "hi-IN");

    const respond = (mode: "live" | "preview", data: ReportInsights, reason?: string) =>
      sarvamResponse<ReportInsights>({ mode, data, reason, latencyMs: Date.now() - startedAt });

    if (!text) return respond("preview", EMPTY, "There is no document text to check.");

    const gate = await liveGate(req, user);
    if (!gate.live) return respond("preview", EMPTY, gate.reason);

    try {
      // 1. The model copies the rows; 2. code keeps only those that are really in the text.
      const extraction = await complete(gate.apiKey, extractionMessages(text), 6000, 35000, 0);
      if (!extraction.ok) return respond("preview", EMPTY, extraction.reason);
      const { results, droppedRows, unreadTests } = verifyRows(extraction.parsed, text);
      if (results.length === 0) {
        return respond(
          "live",
          { ...EMPTY, droppedRows, unreadTests },
          unreadSentence({ droppedRows, unreadTests }) || "No test results with numbers were found in this document."
        );
      }

      // 3. What each out-of-range test measures, from MedlinePlus. Only a test code leaves the server.
      //    lookupTest never throws and gives up after two seconds, so a slow service cannot hold a scan.
      const flaggedResults = outOfRange(results).slice(0, MAX_REFERENCES);
      const references = await Promise.all(flaggedResults.map((r) => lookupTest(r.test)));
      flaggedResults.forEach((r, i) => {
        const reference = references[i];
        if (reference) r.reference = reference;
      });

      // 4. Suggestions rest only on the checked results and the saved profile, and consume their own quota call.
      const checked: ReportInsights = { ...EMPTY, results, droppedRows, unreadTests };
      const suggestionGate = await liveGate(req, user);
      if (!suggestionGate.live) {
        return respond(
          "live",
          checked,
          `Results were checked against your report, but AI suggestions were skipped: ${suggestionGate.reason}`
        );
      }
      try {
        const written = await complete(
          suggestionGate.apiKey,
          suggestionMessages({ results, profile: profileFacts(user), languageName: `${lang.name} (${lang.code})`, unread: droppedRows }),
          2048,
          18000,
          0.3
        );
        const suggestions = written.ok ? parseSuggestions(written.parsed) : null;
        if (!suggestions) {
          return respond("live", checked, "The results were read, but suggestions could not be written this time.");
        }
        // A suggestion may only point at a result that code flagged; anything else loses its "based on".
        // The model may shorten a name ("HS-CRP high" for "High Sensitivity C-Reactive Protein (HS-CRP)").
        const flagged = outOfRange(results).map((r) => r.test.toLowerCase());
        const names = (basedOn: string) => basedOn.toLowerCase().replace(/\b(low|high)\b/g, "").trim();
        const anchor = <T extends { basedOn: string }>(items: T[]): T[] =>
          items.map((s) => {
            const said = names(s.basedOn);
            return said.length >= 3 && flagged.some((name) => said.includes(name) || name.includes(said)) ? s : { ...s, basedOn: "" };
          });
        return respond("live", {
          ...checked,
          ...suggestions,
          improve: anchor(suggestions.improve),
          exercises: anchor(suggestions.exercises),
          tips: anchor(suggestions.tips),
        });
      } catch (err) {
        thrownFailureReason("Sarvam 105B", err);
        return respond("live", checked, "The results were read, but suggestions could not be written this time.");
      }
    } catch (err) {
      return respond("preview", EMPTY, thrownFailureReason("Sarvam 105B", err));
    }
  });
}
