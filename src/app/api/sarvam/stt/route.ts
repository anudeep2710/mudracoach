import { NextRequest, NextResponse } from "next/server";
import { resolveSarvamKey, SARVAM_BASE_URL, sarvamHeaders } from "@/lib/sarvam";

// Product 4: Saaras v4 (Speech-to-Text with Indian codemix support)
// Endpoint: POST https://api.sarvam.ai/speech-to-text
export async function POST(req: NextRequest) {
  const startedAt = Date.now();
  try {
    const formData = await req.formData();
    const audioFile = formData.get("file") as File | null;
    const languageCode = (formData.get("language_code") as string | null) || "unknown";

    if (!audioFile) {
      return NextResponse.json({ error: "No audio clip uploaded." }, { status: 400 });
    }

    const apiKey = resolveSarvamKey(req);
    if (!apiKey) {
      return NextResponse.json({
        transcript: "Right knee mein thoda dard ho raha hai, easy workout option batao",
        languageCode: "hi-IN",
        demoFallback: true,
        latencyMs: Date.now() - startedAt,
        product: "Saaras v4 (Demo Fallback)",
      });
    }

    const upstream = new FormData();
    upstream.append("file", audioFile, audioFile.name || "command.webm");
    upstream.append("model", "saaras:v4");
    upstream.append("mode", "codemix");
    if (languageCode && languageCode !== "unknown") {
      upstream.append("language_code", languageCode);
    }

    let res = await fetch(`${SARVAM_BASE_URL}/speech-to-text`, {
      method: "POST",
      headers: sarvamHeaders(apiKey),
      body: upstream,
    });

    // Fallback to saaras:v3 if account hasn't enabled v4
    if (!res.ok && (res.status === 400 || res.status === 422)) {
      const fallbackForm = new FormData();
      fallbackForm.append("file", audioFile, audioFile.name || "command.webm");
      fallbackForm.append("model", "saaras:v3");
      fallbackForm.append("mode", "codemix");
      res = await fetch(`${SARVAM_BASE_URL}/speech-to-text`, {
        method: "POST",
        headers: sarvamHeaders(apiKey),
        body: fallbackForm,
      });
    }

    const latencyMs = Date.now() - startedAt;

    if (!res.ok) {
      const errText = await res.text();
      return NextResponse.json(
        { error: `Saaras STT error (${res.status}): ${errText.slice(0, 300)}`, latencyMs },
        { status: res.status }
      );
    }

    const data = await res.json();
    return NextResponse.json({
      transcript: data?.transcript || "",
      languageCode: data?.language_code || languageCode,
      latencyMs,
      product: "Saaras v4 (Codemix STT)",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "STT error", latencyMs: Date.now() - startedAt },
      { status: 500 }
    );
  }
}
