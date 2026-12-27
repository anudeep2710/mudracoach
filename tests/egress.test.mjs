import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { ALLOWED_HOSTS, checkExternalUrl, isPrivateHost, safeExternalFetch } from "../src/lib/egress.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("listed hosts pass over https", () => {
  for (const host of ALLOWED_HOSTS) assert.equal(checkExternalUrl(`https://${host}/x?y=1`).hostname, host);
});

test("everything else is refused", () => {
  for (const url of [
    "http://api.sarvam.ai/", "ftp://wger.de/", "file:///etc/passwd", "not a url", "",
    "https://evil.com/", "https://api.sarvam.ai.evil.com/", "https://evilwger.de/", "https://sub.wger.de/",
    "https://api.sarvam.ai@evil.com/", "https://user:pass@wger.de/", "https://wger.de:8443/", "https://wger.de./",
    "https://localhost/", "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/", "https://[::1]/",
    "https://[::ffff:127.0.0.1]/", "https://10.0.0.5/", "https://192.168.1.1/", "https://172.16.0.1/",
    "https://169.254.169.254/latest/meta-data", "https://metadata.google.internal/", "https://printer.local/",
  ])
    assert.throws(() => checkExternalUrl(url), { name: "EgressBlockedError" }, url);
});

test("private hosts are recognised without the list", () => {
  for (const h of ["localhost", "a.localhost", "10.1.1.1", "8.8.8.8", "[fe80::1]", "db.internal"]) assert.equal(isPrivateHost(h), true, h);
  assert.equal(isPrivateHost("wger.de"), false);
});

test("a blocked address never reaches fetch", async () => {
  let called = 0;
  globalThis.fetch = async () => (called++, new Response("x"));
  await assert.rejects(safeExternalFetch("https://evil.com/"), { name: "EgressBlockedError" });
  assert.equal(called, 0);
});

test("redirects are refused even if the caller asks for them", async () => {
  let seen;
  globalThis.fetch = async (_url, init) => ((seen = init), new Response("x"));
  await safeExternalFetch("https://wger.de/", { redirect: "follow", headers: { A: "1" } });
  assert.equal(seen.redirect, "error");
  assert.deepEqual(seen.headers, { A: "1" });
});

test("a slow service times out, and the caller's own signal still works", async () => {
  globalThis.fetch = (_url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(init.signal.reason)));
  // A plain timer keeps Node alive: the time limit itself does not.
  const alive = setInterval(() => {}, 10);
  await assert.rejects(safeExternalFetch("https://wger.de/", {}, 30), { name: "TimeoutError" });
  const own = new AbortController();
  const pending = safeExternalFetch("https://wger.de/", { signal: own.signal }, 5000);
  own.abort();
  await assert.rejects(pending, { name: "AbortError" });
  clearInterval(alive);
});
