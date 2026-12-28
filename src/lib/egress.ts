// The one door out of this server. Every call to an outside service goes through safeExternalFetch, so a
// bug or a hostile value can never make the server fetch an address that is not on the list below.

/** The only hosts this server may call. An exact match is needed: no subdomains, no wildcards. */
export const ALLOWED_HOSTS: ReadonlySet<string> = new Set([
  "api.sarvam.ai",
  "api.groq.com",
  "connect.medlineplus.gov",
  "api.open-meteo.com",
  "air-quality-api.open-meteo.com",
  "wger.de",
  "world.openfoodfacts.org",
  // Food search by name lives on its own host; barcode lookups use the one above.
  "search.openfoodfacts.org",
]);

export class EgressBlockedError extends Error {
  constructor(reason: string) {
    super(`Outside request blocked: ${reason}`);
    this.name = "EgressBlockedError";
  }
}

/**
 * True for any address inside this machine or a private network, and for every bare IP address (no allowed
 * service is reached by IP). The allowlist alone would refuse these too; this check stays as a second lock
 * in case someone adds a wrong entry to the list.
 */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".")) return true; // "localhost", "metadata", and every IPv6 literal
  if (host.startsWith("[") || host.includes(":")) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return /(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example|arpa)$/.test(host);
}

/** The parsed address when it may be called; throws EgressBlockedError otherwise. */
export function checkExternalUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = new URL(String(raw));
  } catch {
    throw new EgressBlockedError("not a valid address");
  }
  if (url.protocol !== "https:") throw new EgressBlockedError("only https is allowed");
  if (url.username || url.password) throw new EgressBlockedError("credentials in the address");
  if (url.port) throw new EgressBlockedError("only the standard port is allowed");
  if (isPrivateHost(url.hostname)) throw new EgressBlockedError("private or local host");
  if (!ALLOWED_HOSTS.has(url.hostname)) throw new EgressBlockedError(`host ${url.hostname.slice(0, 80)} is not on the list`);
  return url;
}

/**
 * fetch for outside services: https and listed hosts only, never follows a redirect, always has a time limit.
 * Rejects on a blocked address, a redirect, a timeout or a network error.
 */
export async function safeExternalFetch(url: string | URL, init: RequestInit = {}, timeoutMs = 5000): Promise<Response> {
  const target = checkExternalUrl(url);
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  return fetch(target, { ...init, redirect: "error", signal });
}
