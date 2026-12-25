import { NextRequest, NextResponse } from "next/server";
import { resolveSarvamKey, SARVAM_BASE_URL, sarvamHeaders } from "@/lib/sarvam";

// Product 6: Sarvam Dictate (Clean speech-to-formatted-log removing fillers, false starts & applying Indian fitness vocab)
// Endpoint: POST https://api.sarvam.ai/v2/dictate
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const formData = await req.formData();
    const audioFile = formData.get("file") as File | null;

    if (!audioFile) {
      return NextResponse.json({ error: "No audio clip uploaded for Dictate." }, { status: 400 });
    }

    const apiKey = resolveSarvamKey(req);
    if (!apiKey) {
      return NextResponse.json({
        cleanText:
          "Completed 3 sets of 12 bodyweight squats and 10 incline pushups. Slight tightness in right knee on set 3. Lunch: 2 jowar rotis, 1 bowl moong dal, 100g paneer bhurji, curd.",
        demoFallback: true,
        latencyMs: Date.now() - startedAt,
        product: "Sarvam Dictate (Demo Fallback)",
      });
    }

    const upstream = new FormData();
    upstream.append("file", audioFile, audioFile.name || "recovery-log.webm");

    let res = await fetch(`${SARVAM_BASE_URL}/v2/dictate`, {
      method: "POST",
      headers: sarvamHeaders(apiKey),
      body: upstream,
    });

    // If /v2/dictate rejects format, fallback cleanly to Saaras codemix so user's log never fails
    let productUsed = "Sarvam Dictate";
    if (!res.ok) {
      const fb = new FormData();
      fb.append("file", audioFile, audioFile.name || "recovery-log.webm");
      fb.append("model", "saaras:v4");
      fb.append("mode", "codemix");
      res = await fetch(`${SARVAM_BASE_URL}/speech-to-text`, {
        method: "POST",
        headers: sarvamHeaders(apiKey),
        body: fb,
      });
      productUsed = "Sarvam Dictate (Saaras Fallback)";
    }

    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Dictate error (${res.status}): ${errText.slice(0, 300)}`, latencyMs },
        { status: res.status }
      );
    }

    const data = await res.json();
    const cleanText = data?.text || data?.transcript || data?.dictated_text || "";

    return NextResponse.json({
      cleanText,
      latencyMs,
      product: productUsed,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Dictate error", latencyMs: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
