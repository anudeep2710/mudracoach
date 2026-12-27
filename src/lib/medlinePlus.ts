// A trusted, plain-language explanation of a lab test, from MedlinePlus (US National Library of Medicine).
//
// What this is for: telling a user what a test measures, with a link to the official page. It never
// decides whether a result is low or high: that comes only from the range printed on the user's own report.
//
// How a test is found: a built-in list maps the many spellings labs use to one LOINC code (the standard
// id for a lab test). A test that is not on the list gets no explanation; nothing is guessed. A name
// search against the public LOINC service was tried and rejected: for "Hemoglobin A1c" it returned a
// panel and a deprecated code, not the test.
//
// Privacy: only the LOINC code is sent to MedlinePlus. No value, no name, no report text.

import { safeExternalFetch } from "./egress";
import { createSingleFlight } from "./singleFlight";

export interface TestReference {
  loinc: string;
  title: string;
  /** One or two plain sentences on what the test measures. English. */
  summary: string;
  /** Always on https://medlineplus.gov/. */
  url: string;
}

/**
 * Each test names the one MedlinePlus lab-test page that may be shown for it. MedlinePlus answers a code
 * with several pages (a general health topic, the test's own page, sometimes a different test), so the
 * page is pinned here, checked by hand, instead of taking whatever comes first.
 * Ordered: the first pattern that matches wins, so specific names come before general ones.
 */
const TESTS: [loinc: string, page: string, pattern: RegExp][] = [
  // Sugar
  ["4548-4", "hemoglobin-a1c-hba1c-test", /\b(hba1c|hb a1c|a1c|glycated h(a)?emoglobin|glycosylated h(a)?emoglobin)\b/],
  ["1558-6", "blood-glucose-test", /\b(fasting (blood |plasma )?(glucose|sugar)|glucose fasting|fbs|fbg)\b/],
  ["2345-7", "blood-glucose-test", /\b((random|post ?prandial|pp) (blood |plasma )?(glucose|sugar)|glucose|blood sugar|rbs|ppbs)\b/],
  // Lipids
  ["2085-9", "cholesterol-levels", /\bhdl\b/],
  ["2089-1", "cholesterol-levels", /\bldl\b/],
  ["13458-5", "cholesterol-levels", /\bvldl\b/],
  ["2571-8", "triglycerides-test", /\btriglycerides?\b/],
  ["10835-7", "lipoprotein-a-blood-test", /\b(lipoprotein a|lp a)\b/],
  ["2093-3", "cholesterol-levels", /\b(total cholesterol|cholesterol total|cholesterol)\b/],
  // Vitamins and minerals
  ["1989-3", "vitamin-d-test", /\b(vitamin d|vit d|25 oh|25 hydroxy)\b/],
  ["2132-9", "vitamin-b-test", /\b(vitamin b ?12|vit b ?12|b12|cobalamin)\b/],
  ["2284-8", "vitamin-b-test", /\b(folate|folic acid|vitamin b ?9)\b/],
  ["2276-4", "ferritin-blood-test", /\bferritin\b/],
  ["2500-7", "iron-tests", /\b(tibc|total iron binding capacity)\b/],
  ["2498-4", "iron-tests", /\b(serum iron|iron)\b/],
  ["17861-6", "calcium-blood-test", /\bcalcium\b/],
  ["19123-9", "magnesium-blood-test", /\bmagnesium\b/],
  ["2777-1", "phosphate-in-blood-test", /\b(phosphorus|phosphate)\b/],
  // Thyroid
  ["3016-3", "tsh-thyroid-stimulating-hormone-test", /\b(tsh|thyroid stimulating hormone|thyrotropin)\b/],
  ["3024-7", "thyroxine-t4-test", /\b(free t4|ft4|free thyroxine)\b/],
  ["3051-0", "triiodothyronine-t3-tests", /\b(free t3|ft3|free triiodothyronine)\b/],
  ["3026-2", "thyroxine-t4-test", /\b(t4|thyroxine)\b/],
  ["3053-6", "triiodothyronine-t3-tests", /\b(t3|triiodothyronine)\b/],
  // Kidney
  ["33914-3", "estimated-glomerular-filtration-rate-egfr-and-gfr-tests", /\b(egfr|gfr|glomerular filtration)\b/],
  ["2160-0", "creatinine-test", /\bcreatinine\b/],
  ["3094-0", "bun-blood-urea-nitrogen", /\b(bun|blood urea nitrogen|urea)\b/],
  ["3084-1", "uric-acid-test", /\buric acid\b/],
  // Liver
  ["1742-6", "alt-blood-test", /\b(sgpt|alt|alanine (amino)?transaminase|alanine aminotransferase)\b/],
  ["1920-8", "ast-test", /\b(sgot|ast|aspartate (amino)?transaminase|aspartate aminotransferase)\b/],
  ["6768-6", "alkaline-phosphatase", /\b(alkaline phosphatase|alp)\b/],
  ["2324-2", "gamma-glutamyl-transferase-ggt-test", /\b(ggt|ggtp|gamma glutamyl)\b/],
  ["1975-2", "bilirubin-blood-test", /\bbilirubin\b/],
  ["1751-7", "albumin-blood-test", /\balbumin\b/],
  // Electrolytes
  ["2951-2", "electrolyte-panel", /\bsodium\b/],
  ["2823-3", "electrolyte-panel", /\bpotassium\b/],
  ["2075-0", "chloride-blood-test", /\bchloride\b/],
  // Inflammation and heart
  ["30522-7", "c-reactive-protein-crp-test", /\b(hs ?crp|high sensitivity c reactive protein)\b/],
  ["1988-5", "c-reactive-protein-crp-test", /\b(crp|c reactive protein)\b/],
  ["13965-9", "homocysteine-test", /\bhomocysteine\b/],
  ["4537-7", "erythrocyte-sedimentation-rate-esr", /\b(esr|erythrocyte sedimentation)\b/],
  // Blood count
  ["4544-3", "hematocrit-test", /\b(h(a)?ematocrit|pcv|packed cell volume)\b/],
  ["787-2", "mcv-mean-corpuscular-volume", /\b(mcv|mean corpuscular volume)\b/],
  ["786-4", "red-blood-cell-rbc-indices", /\b(mchc|corpuscular h(a)?emoglobin concentration)\b/],
  ["785-6", "red-blood-cell-rbc-indices", /\b(mch|corpuscular h(a)?emoglobin)\b/],
  ["777-3", "platelet-tests", /\bplatelets?\b/],
  ["6690-2", "white-blood-count-wbc", /\b(wbc|white blood cell|total leu[ck]ocyte|tlc)\b/],
  ["789-8", "red-blood-cell-rbc-count", /\b(rbc|red blood cell)\b/],
  ["718-7", "hemoglobin-test", /\b(h(a)?emoglobin|hgb|hb)\b/],
];

/**
 * Names that must get no page, because a wrong page is worse than none:
 * derived figures and ratios, tests on urine or stool, and other tests that share a word with a listed one
 * (G6PD and glucose, haemoglobin variants and haemoglobin, antibodies, binding proteins).
 * Apolipoproteins and total protein are left out too: MedlinePlus has no page of their own for them.
 */
const NO_PAGE =
  /\b(ratio|non hdl|index|average|coronary|mean platelet|mpv|mean (blood |plasma )?glucose|eag|apolipoprotein|apo|globulin|urine|urinary|uri|stool|f(a)?ecal|spot|24 h(ou)?rs?|clearance|dehydrogenase|g6pd|antibod(y|ies)|anti|electrophoresis|variant|hba2|hb a2|hbf|hb f|f(o)?etal|reticulocyte|distribution width|rdw|pdw|uptake|reverse|binding globulin|receptor|score|tolerance|challenge)\b/;

interface Known {
  loinc: string;
  page: string;
}

function known(testName: string): Known | null {
  if (testName.includes("/")) return null;
  const name = testName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!name || NO_PAGE.test(name)) return null;
  for (const [loinc, page, pattern] of TESTS) if (pattern.test(name)) return { loinc, page };
  return null;
}

/** The LOINC code for a test name as a lab prints it, or null when the name is not on the list. */
export function loincFor(testName: string): string | null {
  return known(testName)?.loinc ?? null;
}

/** The MedlinePlus lab-test page pinned for a test name, or null. */
export function pageFor(testName: string): string | null {
  return known(testName)?.page ?? null;
}

function decode(text: string): string {
  return text
    .replace(/&nbsp;|\u00a0/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'");
}

/** The opening one or two sentences of a MedlinePlus summary, as plain text of at most `max` characters. */
export function plainSummary(html: string, max = 300): string {
  // The page opens with a heading ("What is a ... test?") and then the paragraph that answers it.
  const firstParagraph = html.match(/<p[^>]*>([\s\S]*?)<\/p>/i)?.[1] ?? html;
  const text = decode(firstParagraph.replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").replace(/ ([,.;:)])/g, "$1").trim();
  // A paragraph that leads into a list ("...because:") is cut back to its last whole sentence.
  if (text.length <= max && /[.!?]["”’')]*$/.test(text)) return text;
  const sentences = text.match(/[^.!?]+[.!?]+["”’')]*/g) ?? [];
  let out = "";
  for (const sentence of sentences) {
    if ((out + sentence).length > max) break;
    out += sentence;
  }
  return out.trim();
}

const PAGE_BASE = "https://medlineplus.gov/lab-tests/";

/** Reads a MedlinePlus Connect answer and keeps only the entry for the pinned page, wherever it stands. */
export function parseConnect(body: unknown, loinc: string, page: string): TestReference | null {
  const feed = (body as { feed?: { entry?: unknown } } | null)?.feed;
  const entries = Array.isArray(feed?.entry) ? (feed.entry as Record<string, unknown>[]) : [];
  const url = PAGE_BASE + page;
  for (const entry of entries) {
    const links = Array.isArray(entry?.link) ? (entry.link as { href?: unknown }[]) : [];
    const href = typeof links[0]?.href === "string" ? links[0].href.split("?")[0].replace(/\/$/, "") : "";
    if (href !== url) continue;
    const title = (entry.title as { _value?: unknown } | undefined)?._value;
    const html = (entry.summary as { _value?: unknown } | undefined)?._value;
    if (typeof title !== "string" || !title.trim() || typeof html !== "string") return null;
    const summary = plainSummary(html);
    return summary ? { loinc, title: title.trim().slice(0, 120), summary, url } : null;
  }
  return null;
}

// --- lookup, with a small cache --------------------------------------------------

const SERVICE = "https://connect.medlineplus.gov/service";
const TIMEOUT_MS = 2000;
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const FAILED_TTL_MS = 5 * 60 * 1000; // a slow or failing service is not retried on every scan
const MAX_CACHED = 200;

const cache = new Map<string, { value: TestReference | null; expires: number }>();
const flight = createSingleFlight<TestReference | null>();

function remember(loinc: string, value: TestReference | null, ttl: number): void {
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(loinc, { value, expires: Date.now() + ttl });
}

/**
 * The MedlinePlus explanation for a test name, or null (unknown test, no answer, or the service is slow).
 * Never throws and never takes longer than two seconds.
 */
export async function lookupTest(testName: string, serviceUrl: string = SERVICE): Promise<TestReference | null> {
  const test = known(testName);
  if (!test) return null;
  const { loinc, page } = test;
  const hit = cache.get(loinc);
  if (hit && hit.expires > Date.now()) return hit.value;
  return flight.run(`${serviceUrl}|${loinc}`, () => fetchTest(loinc, page, serviceUrl));
}

async function fetchTest(loinc: string, page: string, serviceUrl: string): Promise<TestReference | null> {
  try {
    const url = `${serviceUrl}?mainSearchCriteria.v.c=${loinc}&mainSearchCriteria.v.cs=2.16.840.1.113883.6.1&knowledgeResponseType=application/json`;
    const res = await safeExternalFetch(url, { headers: { Accept: "application/json" } }, TIMEOUT_MS);
    if (!res.ok) {
      remember(loinc, null, FAILED_TTL_MS);
      return null;
    }
    const reference = parseConnect(await res.json(), loinc, page);
    remember(loinc, reference, reference ? FOUND_TTL_MS : FAILED_TTL_MS);
    return reference;
  } catch {
    remember(loinc, null, FAILED_TTL_MS);
    return null;
  }
}
