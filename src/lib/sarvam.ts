import { NextRequest } from "next/server";

export const SARVAM_BASE_URL = "https://api.sarvam.ai";

export function resolveSarvamKey(req: NextRequest): string | null {
  const byok = req.headers.get("x-sarvam-key")?.trim();
  if (byok && byok.length > 8) return byok;
  const envKey = process.env.SARVAM_API_KEY?.trim();
  if (envKey && envKey !== "your_sarvam_indus_api_key_here") return envKey;
  return null;
}

export function sarvamHeaders(apiKey: string, contentType?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "api-subscription-key": apiKey,
  };
  if (contentType) {
    headers["Content-Type"] = contentType;
  }
  return headers;
}

// Simple bounded in-memory cache to protect hackathon API credits on repeated TTS/Translate calls
export class BoundedCache<V> {
  private map = new Map<string, V>();
  constructor(private maxSize = 120) {}

  get(key: string): V | undefined {
    const val = this.map.get(key);
    if (val !== undefined) {
      this.map.delete(key);
      this.map.set(key, val);
    }
    return val;
  }

  set(key: string, value: V): void {
    if (this.map.has(key)) this.map.delete(key);
    if (this.map.size >= this.maxSize) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, value);
  }
}
