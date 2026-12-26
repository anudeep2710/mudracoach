import { NextRequest } from "next/server";
import { assertSameOrigin, handle, requireUser } from "@/lib/http";
import {
  badRequest,
  getSarvamKey,
  liveGate,
  sarvamFetch,
  sarvamHeaders,
  sarvamResponse,
  thrownFailureReason,
  upstreamFailureReason,
} from "@/lib/sarvam";

const ALLOWED_DOC_MIMES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);
const JOB_ID_RE = /^[a-zA-Z0-9_-]{4,128}$/;

function hasValidDocMagic(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === "application/pdf") {
    return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d; // %PDF-
  }
  if (mime === "image/png") {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
    );
  }
  return false;
}

export const dynamic = "force-dynamic";
// Document AI is an async job (submit -> poll -> fetch results), so this route needs a longer budget.
export const maxDuration = 60;

const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB (Vercel rejects request bodies above ~4.5 MB)
const POLL_DEADLINE_MS = 40000; // stop polling well before maxDuration
const TOTAL_BUDGET_MS = 56000; // everything, including the final results fetch, must end before 60 s
const POLL_INTERVAL_MS = 1500;
const MAX_TEXT_CHARS = 8000;

interface DocumentData {
  title: string;
  /** Text read from the document. Empty string whenever nothing was actually read. */
  extractedText: string;
  redFlags: string[];
  guidance: string[];
  /** True only when Sarvam Document AI really parsed the uploaded file. */
  parsed: boolean;
  source: "upload" | "sample";
  jobId?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Text of one page's blocks, in reading order when the blocks carry one. */
function blockText(blocks: unknown[]): string {
  const order = (b: unknown) => (isRecord(b) && typeof b.reading_order === "number" ? b.reading_order : Number.MAX_SAFE_INTEGER);
  return [...blocks]
    .sort((x, y) => order(x) - order(y))
    .map((b) => {
      if (!isRecord(b)) return "";
      if (typeof b.text === "string") return b.text;
      if (typeof b.content === "string") return b.content;
      if (typeof b.markdown === "string") return b.markdown;
      return "";
    })
    .map((t) => t.trim())
    .filter(Boolean)
    .join("\n");
}

function pagesText(pages: unknown[]): string {
  return pages
    .map((p) => {
      if (!isRecord(p)) return "";
      if (typeof p.markdown === "string") return p.markdown;
      if (typeof p.text === "string") return p.text;
      return Array.isArray(p.blocks) ? blockText(p.blocks as unknown[]) : "";
    })
    .map((t) => t.trim())
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Pulls human-readable text out of a Document AI result. Returns "" when no text is found (never raw JSON).
 * The live API answers `{ documents: [{ pages: [{ blocks: [{ text, reading_order }] }] }] }`; the flatter
 * shapes (top-level markdown / text / pages / blocks) are still accepted.
 */
function extractReadableText(result: unknown): string {
  if (typeof result === "string") return result;
  if (!isRecord(result)) return "";
  if (typeof result.markdown === "string") return result.markdown;
  if (typeof result.text === "string") return result.text;
  if (Array.isArray(result.documents)) {
    const fromDocuments = (result.documents as unknown[])
      .map((d) => extractReadableText(d).trim())
      .filter(Boolean)
      .join("\n\n");
    if (fromDocuments) return fromDocuments;
  }
  if (Array.isArray(result.pages)) return pagesText(result.pages as unknown[]);
  if (Array.isArray(result.blocks)) return blockText(result.blocks as unknown[]);
  return "";
}

// Built-in sample documents so the scanner can be tried without uploading anything.
// These are fixed demo texts. They are always returned as mode "preview" and never describe the user's own health.
const SAMPLE_DOCS: Record<string, { title: string; extractedText: string; redFlags: string[]; guidance: string[] }> = {
  blood_report: {
    title: "Indian Diagnostic Lab Report (Sample)",
    extractedText:
      "25-OH Vitamin D: 13.8 ng/mL (Deficient <20) | Vitamin B12: 185 pg/mL (Low) | HbA1c: 6.1% (Prediabetic range) | Fasting Glucose: 108 mg/dL | Uric Acid: 6.4 mg/dL.",
    redFlags: ["Vitamin D deficient (13.8 ng/mL)", "Vitamin B12 low (185 pg/mL)", "HbA1c 6.1% (prediabetic range)"],
    guidance: [
      "Low Vitamin D: favour low-impact strength work and morning sunlight; build up spine loading gradually.",
      "Borderline HbA1c: add a 15-minute walk after dinner and prefer dal, paneer or curd over refined snacks.",
      "Low B12: muscles may tire sooner, so keep rest intervals around 75-90 seconds.",
    ],
  },
  food_label: {
    title: "Indian 'Healthy' Masala Oats / Biscuit Label (Sample)",
    extractedText:
      "Per 100g: Energy 462 kcal | Carbohydrates 68g (Added Sugar 19.5g) | Protein 6.4g | Total Fat 18.2g (Palm Oil / Saturated Fat 8.9g) | Sodium 740mg.",
    redFlags: ["Added sugar 19.5 g per 100 g", "Saturated fat 8.9 g per 100 g (palm oil)", "Only 6.4 g protein per 100 g"],
    guidance: [
      "High sugar and palm oil with little protein: treat as an occasional snack, not a health food.",
      "Home-food swap: 2 moong dal chillas with 50 g paneer (about 22 g protein, very little sugar).",
    ],
  },
  physio_note: {
    title: "Physiotherapist Note (Sample)",
    extractedText:
      "Dx: Right knee patellofemoral pain. Avoid deep squats beyond 90 degrees and jumping for 4 weeks. Allowed: wall sits, straight-leg raises, glute bridges. Ice 10 min after exercise. Review in 4 weeks.",
    redFlags: ["Right knee patellofemoral pain", "No deep squats beyond 90 degrees for 4 weeks", "No jumping for 4 weeks"],
    guidance: [
      "Use wall sits, straight-leg raises and glute bridges in place of deep squats.",
      "Stop and rest if knee pain increases during a set.",
    ],
  },
};

// Product 3: Sarvam Document AI (Sarvam Vision)
// Endpoint: POST https://api.sarvam.ai/doc-ai/v1/job/parse -> poll /status -> fetch /results
export async function POST(req: NextRequest) {
  return handle(async () => {
    const startedAt = Date.now();
    assertSameOrigin(req);
    const user = await requireUser(req);

    // Cheap early rejection using the declared size, before the body is read into memory.
    const declared = Number(req.headers.get("content-length") ?? "0");
    if (Number.isFinite(declared) && declared > MAX_FILE_BYTES + 64 * 1024) {
      return badRequest("File is too large. Please upload a PDF or image under 4 MB.", 413);
    }

    let formData: FormData;
    try {
      formData = await req.formData();
    } catch {
      return badRequest("Send the document as multipart form data with a 'file' field.");
    }

    const fileEntry = formData.get("file");
    // A non-string form entry is a File; checked this way so it does not depend on a global `File`.
    const file = fileEntry !== null && typeof fileEntry !== "string" && fileEntry.size > 0 ? fileEntry : null;
    const sampleEntry = formData.get("sampleType");
    const sampleType = typeof sampleEntry === "string" ? sampleEntry : "";

    if (!file && sampleType) {
      const picked = SAMPLE_DOCS[sampleType];
      if (!picked) return badRequest(`Unknown sampleType. Use one of: ${Object.keys(SAMPLE_DOCS).join(", ")}.`);
      return sarvamResponse<DocumentData>({
        mode: "preview",
        reason: "This is a built-in sample document, not a scan of your own file and not your health data.",
        data: { ...picked, parsed: false, source: "sample" },
        latencyMs: Date.now() - startedAt,
      });
    }

    if (!file) return badRequest("Please attach a PDF or image file.");
    if (file.size > MAX_FILE_BYTES) return badRequest("File is too large. Please upload a PDF or image under 4 MB.", 413);
    const mime = (file.type || "").trim().toLowerCase();
    if (!ALLOWED_DOC_MIMES.has(mime)) {
      return badRequest("Unsupported file type. Upload a PDF, PNG, JPEG, or WebP file.");
    }
    const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (!hasValidDocMagic(headerBytes, mime)) {
      return badRequest("File contents do not match its file type. Upload a valid PDF, PNG, JPEG, or WebP file.");
    }

    const title = (file.name || "Uploaded document").slice(0, 200);

    // Preview for a real upload never contains extracted values: nothing was read, so nothing is shown.
    const preview = (reason: string, jobId?: string) =>
      sarvamResponse<DocumentData>({
        mode: "preview",
        reason,
        data: {
          title,
          extractedText: "",
          redFlags: [],
          guidance: [],
          parsed: false,
          source: "upload",
          ...(jobId ? { jobId } : {}),
        },
        latencyMs: Date.now() - startedAt,
      });

    if (getSarvamKey() === null) {
      return preview(
        "Connect Sarvam to parse real documents (set SARVAM_API_KEY on the server). Your file was not read and no values were extracted from it."
      );
    }
    const gate = await liveGate(req, user);
    if (!gate.live) {
      // Rate limited: still nothing was read, and nothing is invented.
      return preview(`${gate.reason} Your file was not read and no values were extracted from it.`);
    }
    const apiKey = gate.apiKey;

    try {
      const upstreamForm = new FormData();
      upstreamForm.append("file", file, file.name || "document");
      upstreamForm.append("output_format", "md");

      const createRes = await sarvamFetch(
        "/doc-ai/v1/job/parse",
        { method: "POST", headers: sarvamHeaders(apiKey), body: upstreamForm },
        20000
      );
      if (!createRes.ok) {
        return preview(`${await upstreamFailureReason("Sarvam Document AI", createRes)} Your file was not parsed.`);
      }

      const jobData: unknown = await createRes.json();
      const job = isRecord(jobData) ? jobData : {};
      const rawJobId = typeof job.job_id === "string" ? job.job_id.trim() : "";
      const jobId = JOB_ID_RE.test(rawJobId) ? rawJobId : "";

      const live = (text: string, id?: string) =>
        sarvamResponse<DocumentData>({
          mode: "live",
          data: {
            title,
            extractedText: text.slice(0, MAX_TEXT_CHARS),
            // This route only reads the document. Interpretation (red flags, guidance) is a separate step.
            redFlags: [],
            guidance: [],
            parsed: true,
            source: "upload",
            ...(id ? { jobId: id } : {}),
          },
          latencyMs: Date.now() - startedAt,
        });

      if (!jobId) {
        // Some responses carry the parsed text directly instead of a job id.
        const immediate = extractReadableText(jobData).trim();
        if (!immediate) return preview("Sarvam Document AI did not return a valid job id or readable text for this file.");
        return live(immediate);
      }

      let status = typeof job.status === "string" ? job.status.toLowerCase() : "pending";
      const finished = ["completed", "partially_completed", "failed", "rejected"];
      const safeId = encodeURIComponent(jobId);

      while (!finished.includes(status) && Date.now() - startedAt < POLL_DEADLINE_MS) {
        await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
        try {
          const statusRes = await sarvamFetch(`/doc-ai/v1/job/${safeId}/status`, { headers: sarvamHeaders(apiKey) }, 8000);
          if (statusRes.ok) {
            const statusData: unknown = await statusRes.json();
            if (isRecord(statusData) && typeof statusData.status === "string") status = statusData.status.toLowerCase();
          }
        } catch {
          // A single failed poll is not fatal; keep polling until the deadline.
        }
      }

      if (status === "failed" || status === "rejected") {
        return preview(`Sarvam Document AI could not parse this file (job ${status}). Try a clearer scan or a PDF.`, jobId);
      }
      if (!finished.includes(status)) {
        return preview("Sarvam Document AI is still processing this file. Please try again in a moment.", jobId);
      }

      // Worst case so far is ~49.5 s (last poll starts just before 40 s: 1.5 s wait + 8 s timeout).
      const remaining = TOTAL_BUDGET_MS - (Date.now() - startedAt);
      const resultsTimeout = Math.max(3000, Math.min(15000, remaining));
      const resultsRes = await sarvamFetch(
        `/doc-ai/v1/job/${safeId}/results`,
        { headers: sarvamHeaders(apiKey) },
        resultsTimeout
      );
      if (!resultsRes.ok) {
        return preview(`${await upstreamFailureReason("Sarvam Document AI", resultsRes)} The parsed text could not be fetched.`, jobId);
      }

      const contentType = resultsRes.headers.get("content-type") ?? "";
      const results: unknown = contentType.includes("json") ? await resultsRes.json() : await resultsRes.text();
      const extractedText = extractReadableText(results).trim();
      if (!extractedText) {
        return preview("Sarvam Document AI finished, but no readable text was found in this file.", jobId);
      }

      return live(extractedText, jobId);
    } catch (err) {
      return preview(`${thrownFailureReason("Sarvam Document AI", err)} Your file was not parsed.`);
    }
  });
}
