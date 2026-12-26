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

export interface TestReference {
  loinc: string;
  title: string;
  /** One or two plain sentences on what the test measures. English. */
  summary: string;
  /** Always on https://medlineplus.gov/. */
  url: string;
}

/** Ordered: the first pattern that matches wins, so specific names come before general ones. */
const TESTS: [loinc: string, pattern: RegExp][] = [
  // Sugar
  ["4548-4", /\b(hba1c|hb a1c|a1c|glycated h(a)?emoglobin|glycosylated h(a)?emoglobin)\b/],
  ["1558-6", /\b(fasting (blood |plasma )?(glucose|sugar)|glucose fasting|fbs|fbg)\b/],
  ["2345-7", /\b((random|post ?prandial|pp) (blood |plasma )?(glucose|sugar)|glucose|blood sugar|rbs|ppbs)\b/],
  // Lipids
  ["2085-9", /\bhdl\b/],
  ["2089-1", /\bldl\b/],
  ["13458-5", /\bvldl\b/],
  ["2571-8", /\btriglycerides?\b/],
  ["10835-7", /\b(lipoprotein a|lp a)\b/],
  ["2093-3", /\b(total cholesterol|cholesterol total|cholesterol)\b/],
  // Vitamins and minerals
  ["1989-3", /\b(vitamin d|vit d|25 oh|25 hydroxy)\b/],
  ["2132-9", /\b(vitamin b ?12|vit b ?12|b12|cobalamin)\b/],
  ["2284-8", /\b(folate|folic acid|vitamin b ?9)\b/],
  ["2276-4", /\bferritin\b/],
  ["2500-7", /\b(tibc|total iron binding capacity)\b/],
  ["2498-4", /\b(serum iron|iron)\b/],
  ["17861-6", /\bcalcium\b/],
  ["19123-9", /\bmagnesium\b/],
  ["2777-1", /\b(phosphorus|phosphate)\b/],
  // Thyroid
  ["3016-3", /\b(tsh|thyroid stimulating hormone|thyrotropin)\b/],
  ["3024-7", /\b(free t4|ft4|free thyroxine)\b/],
  ["3051-0", /\b(free t3|ft3|free triiodothyronine)\b/],
  ["3026-2", /\b(t4|thyroxine)\b/],
  ["3053-6", /\b(t3|triiodothyronine)\b/],
  // Kidney
  ["33914-3", /\b(egfr|glomerular filtration)\b/],
  ["2160-0", /\bcreatinine\b/],
  ["3094-0", /\b(bun|blood urea nitrogen|urea)\b/],
  ["3084-1", /\buric acid\b/],
  // Liver
  ["1742-6", /\b(sgpt|alt|alanine (amino)?transaminase|alanine aminotransferase)\b/],
  ["1920-8", /\b(sgot|ast|aspartate (amino)?transaminase|aspartate aminotransferase)\b/],
  ["6768-6", /\b(alkaline phosphatase|alp)\b/],
  ["2324-2", /\b(ggt|ggtp|gamma glutamyl)\b/],
  ["1975-2", /\bbilirubin\b/],
  ["1751-7", /\balbumin\b/],
  // Electrolytes
  ["2951-2", /\bsodium\b/],
  ["2823-3", /\bpotassium\b/],
  ["2075-0", /\bchloride\b/],
  // Inflammation and heart
  ["30522-7", /\b(hs ?crp|high sensitivity c reactive protein)\b/],
  ["1988-5", /\b(crp|c reactive protein)\b/],
  ["13965-9", /\bhomocysteine\b/],
  ["4537-7", /\b(esr|erythrocyte sedimentation)\b/],
  // Blood count
  ["4544-3", /\b(h(a)?ematocrit|pcv|packed cell volume)\b/],
  ["787-2", /\bmcv\b/],
  ["786-4", /\bmchc\b/],
  ["785-6", /\bmch\b/],
  ["777-3", /\bplatelets?\b/],
  ["6690-2", /\b(wbc|white blood cell|total leu[ck]ocyte|tlc)\b/],
  ["789-8", /\b(rbc|red blood cell)\b/],
  ["718-7", /\b(h(a)?emoglobin|hgb|hb)\b/],
];

/** Derived figures and mixed names are not a single test: no explanation is better than a wrong one. */
// Apolipoproteins and total protein are left out too: MedlinePlus has no page of their own for them.
const NOT_A_SINGLE_TEST = /\b(ratio|non hdl|index|estimated average|mean|apolipoprotein|apo|globulin)\b|\//;

/** The LOINC code for a test name as a lab prints it, or null when the name is not on the list. */
export function loincFor(testName: string): string | null {
  if (NOT_A_SINGLE_TEST.test(testName.toLowerCase().replace(/[-_]+/g, " "))) return null;
  const name = testName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!name) return null;
  for (const [loinc, pattern] of TESTS) if (pattern.test(name)) return loinc;
  return null;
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
  const text = decode(firstParagraph.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").replace(/ ([,.;:)])/g, "$1").trim();
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?]+[.!?]+/g) ?? [];
  let out = "";
  for (const sentence of sentences) {
    if ((out + sentence).length > max) break;
    out += sentence;
  }
  return (out || text.slice(0, max - 1).replace(/\s+\S*$/, "") + "…").trim();
}

const ALLOWED_URL = /^https:\/\/medlineplus\.gov\//;

/** Reads a MedlinePlus Connect answer. Only the first entry is used: later ones can be about other tests. */
export function parseConnect(body: unknown, loinc: string): TestReference | null {
  const feed = (body as { feed?: { entry?: unknown } } | null)?.feed;
  const first = Array.isArray(feed?.entry) ? (feed.entry[0] as Record<string, unknown> | undefined) : undefined;
  if (!first) return null;
  const title = (first.title as { _value?: unknown } | undefined)?._value;
  const links = Array.isArray(first.link) ? (first.link as { href?: unknown }[]) : [];
  const href = typeof links[0]?.href === "string" ? links[0].href.split("?")[0] : "";
  const html = (first.summary as { _value?: unknown } | undefined)?._value;
  if (typeof title !== "string" || !title.trim() || !ALLOWED_URL.test(href) || typeof html !== "string") return null;
  const summary = plainSummary(html);
  if (!summary) return null;
  return { loinc, title: title.trim().slice(0, 120), summary, url: href };
}

// --- lookup, with a small cache --------------------------------------------------

const SERVICE = "https://connect.medlineplus.gov/service";
const TIMEOUT_MS = 4000;
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const FAILED_TTL_MS = 5 * 60 * 1000; // a slow or failing service is not retried on every scan
const MAX_CACHED = 200;

const cache = new Map<string, { value: TestReference | null; expires: number }>();

function remember(loinc: string, value: TestReference | null, ttl: number): void {
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(loinc, { value, expires: Date.now() + ttl });
}

/**
 * The MedlinePlus explanation for a test name, or null (unknown test, no answer, or the service is slow).
 * Never throws and never takes longer than four seconds.
 */
export async function lookupTest(testName: string, serviceUrl: string = SERVICE): Promise<TestReference | null> {
  const loinc = loincFor(testName);
  if (!loinc) return null;
  const hit = cache.get(loinc);
  if (hit && hit.expires > Date.now()) return hit.value;
  try {
    const url = `${serviceUrl}?mainSearchCriteria.v.c=${loinc}&mainSearchCriteria.v.cs=2.16.840.1.113883.6.1&knowledgeResponseType=application/json`;
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Accept: "application/json" } });
    if (!res.ok) {
      remember(loinc, null, FAILED_TTL_MS);
      return null;
    }
    const reference = parseConnect(await res.json(), loinc);
    remember(loinc, reference, reference ? FOUND_TTL_MS : FAILED_TTL_MS);
    return reference;
  } catch {
    remember(loinc, null, FAILED_TTL_MS);
    return null;
  }
}
