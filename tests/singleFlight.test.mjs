import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { exerciseGuide } from "../src/lib/wger.ts";
import { lookupTest } from "../src/lib/medlinePlus.ts";
import { foodByBarcode, searchFood } from "../src/lib/openFoodFacts.ts";
import { outdoorNow } from "../src/lib/outdoor.ts";
import { createSingleFlight } from "../src/lib/singleFlight.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("callers at the same moment share one run", async () => {
  const f = createSingleFlight();
  let runs = 0;
  const work = async () => (runs++, await wait(10), { n: runs });
  const [a, b, c] = await Promise.all([f.run("k", work), f.run("k", work), f.run("other", work)]);
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.equal(runs, 2);
  assert.equal(f.size(), 0);
  await f.run("k", work);
  assert.equal(runs, 3);
});

test("a failure reaches everyone and does not stick", async () => {
  const f = createSingleFlight();
  const bad = async () => { await wait(5); throw new Error("down"); };
  const both = await Promise.allSettled([f.run("k", bad), f.run("k", bad)]);
  assert.deepEqual(both.map((r) => r.status), ["rejected", "rejected"]);
  await assert.rejects(f.run("k", () => { throw new Error("sync"); }), /sync/);
  assert.equal(await f.run("k", async () => "ok"), "ok");
});

test("each outside lookup is asked once for five callers", async () => {
  const five = (fn) => Promise.all(Array.from({ length: 5 }, fn));
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(new URL(url).hostname);
    await wait(10);
    return Response.json({ hits: [] });
  };
  await five(() => exerciseGuide("Plank"));
  await five(() => lookupTest("HbA1c"));
  await five(() => searchFood("oats"));
  await five(() => foodByBarcode("8901058851298"));
  await five(() => outdoorNow({ lat: 28.6, lon: 77.2 }));
  assert.deepEqual(calls.sort(), [
    "air-quality-api.open-meteo.com", "api.open-meteo.com", "connect.medlineplus.gov",
    "search.openfoodfacts.org", "wger.de", "world.openfoodfacts.org",
  ]);
});
