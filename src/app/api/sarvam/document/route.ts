import { NextRequest, NextResponse } from "next/server";
import { resolveSarvamKey, SARVAM_BASE_URL, sarvamHeaders } from "@/lib/sarvam";

// Product 3: Sarvam Document AI (Sarvam Vision)
// Endpoint: POST https://api.sarvam.ai/doc-ai/v1/job/parse -> poll /status -> fetch /results
function extractReadableText(resultsJson: unknown): string {
  if (!resultsJson) return "";
  if (typeof resultsJson === "string") return resultsJson;
  const obj = resultsJson as Record<string, unknown>;
  if (typeof obj.markdown === "string") return obj.markdown;
  if (typeof obj.text === "string") return obj.text;
  if (Array.isArray(obj.pages)) {
    return obj.pages
      .map((p: Record<string, unknown>) => {
        if (typeof p.markdown === "string") return p.markdown;
        if (typeof p.text === "string") return p.text;
        if (Array.isArray(p.blocks)) {
          return p.blocks
            .map((b: Record<string, unknown>) => b.text || b.content || "")
            .filter(Boolean)
            .join("\n");
        }
        return "";
      })
      .filter(Boolean)
      .join("\n\n");
  }
  if (Array.isArray(obj.blocks)) {
    return obj.blocks
      .map((b: Record<string, unknown>) => b.text || b.content || "")
      .filter(Boolean)
      .join("\n");
  }
  return JSON.stringify(resultsJson).slice(0, 3500);
}

export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const sampleType = (formData.get("sampleType") as string | null) || "";

    const apiKey = resolveSarvamKey(req);

    // Sample Indian lab/food presets so judges can test immediately even without uploading a personal PDF
    if (!file && sampleType) {
      const sampleDocs: Record<string, { title: string; extractedText: string; summary: string[] }> = {
        blood_report: {
          title: "Indian Diagnostic Lab Report (Sample)",
          extractedText:
            "25-OH Vitamin D: 13.8 ng/mL (Deficient <20) | Vitamin B12: 185 pg/mL (Low) | HbA1c: 6.1% (Prediabetic range) | Fasting Glucose: 108 mg/dL | Uric Acid: 6.4 mg/dL.",
          summary: [
            "Vitamin D deficient (13.8 ng/mL): prioritize low-impact strength + 15 min morning sunlight; avoid maximal axial spine loading initially.",
            "HbA1c 6.1% (borderline): add a 15-min post-dinner walk & swap white rice/biscuits for dal + paneer/curd.",
            "Low B12 (185 pg/mL): expect faster muscle fatigue — keep rest intervals at 75–90s.",
          ],
        },
        food_label: {
          title: "Indian 'Healthy' Masala Oats / Biscuit Label (Sample)",
          extractedText:
            "Per 100g: Energy 462 kcal | Carbohydrates 68g (Added Sugar 19.5g) | Protein 6.4g | Total Fat 18.2g (Palm Oil / Saturated Fat 8.9g) | Sodium 740mg.",
          summary: [
            "Hidden Sugar & Palm Oil Alert: 19.5g sugar + 8.9g saturated fat per 100g with only 6.4g protein.",
            "Ghar-ka-Khana Swap: 2 Moong Dal Chillas + 50g Paneer (~22g protein, <2g sugar, zero palm oil).",
          ],
        },
      };

      const picked = sampleDocs[sampleType] || sampleDocs.blood_report;
      return NextResponse.json({
        ...picked,
        latencyMs: Date.now() - startedAt,
        product: "Document AI (Sample Preset)",
      });
    }

    if (!file) {
      return NextResponse.json({ error: "Please attach a PDF or image file." }, { status: 400 });
    }

    if (!apiKey) {
      return NextResponse.json({
        title: file.name,
        extractedText: `[Demo Preview — Add SARVAM_API_KEY to run live Sarvam Vision OCR on ${file.name}] Sample parsed metrics: Vitamin D 14 ng/mL (Low), HbA1c 6.0%, Protein 7g/serving.`,
        summary: [
          "Add your Sarvam Indus API key to parse any real Indian blood report, physio Rx, or food packet with Document AI (Sarvam Vision).",
        ],
        demoFallback: true,
        latencyMs: Date.now() - startedAt,
        product: "Document AI (Demo Fallback)",
      });
    }

    const upstreamForm = new FormData();
    upstreamForm.append("file", file, file.name);
    upstreamForm.append("output_format", "md");

    const createRes = await fetch(`${SARVAM_BASE_URL}/doc-ai/v1/job/parse`, {
      method: "POST",
      headers: sarvamHeaders(apiKey),
      body: upstreamForm,
    });

    if (!createRes.ok) {
      const errText = await createRes.text();
      return NextResponse.json(
        { error: `Document AI submit error (${createRes.status}): ${errText.slice(0, 300)}` },
        { status: createRes.status }
      );
    }

    const jobData = await createRes.json();
    const jobId: string | undefined = jobData?.job_id;

    if (!jobId) {
      const immediateText = extractReadableText(jobData);
      return NextResponse.json({
        title: file.name,
        extractedText: immediateText,
        latencyMs: Date.now() - startedAt,
        product: "Document AI (Sarvam Vision)",
      });
    }

    // Poll job status up to ~25 seconds
    let status = jobData?.status || "pending";
    for (let attempt = 0; attempt < 20; attempt++) {
      if (["completed", "partially_completed", "failed", "rejected"].includes(status)) {
        break;
      }
      await new Promise((r) => setTimeout(r, 1250));
      const statusRes = await fetch(`${SARVAM_BASE_URL}/doc-ai/v1/job/${jobId}/status`, {
        headers: sarvamHeaders(apiKey),
      });
      if (statusRes.ok) {
        const sData = await statusRes.json();
        status = sData?.status || status;
      }
    }

    if (status === "failed" || status === "rejected") {
      return NextResponse.json(
        { error: `Document AI job ${jobId} ended with status: ${status}` },
        { status: 422 }
      );
    }

    const resultsRes = await fetch(`${SARVAM_BASE_URL}/doc-ai/v1/job/${jobId}/results`, {
      headers: sarvamHeaders(apiKey),
    });

    const resultsJson = resultsRes.ok ? await resultsRes.json() : { job_id: jobId, status };
    const extractedText = extractReadableText(resultsJson).slice(0, 4000);

    return NextResponse.json({
      title: file.name,
      jobId,
      status,
      extractedText: extractedText || "Document parsed successfully (no text blocks found).",
      latencyMs: Date.now() - startedAt,
      product: "Document AI (Sarvam Vision)",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Document AI error", latencyMs: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
