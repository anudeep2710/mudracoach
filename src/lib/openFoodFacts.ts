// Nutrition facts for a packaged food, from Open Food Facts (open data, no key).
//
// What this is for: after a food label scan, the user picks the product and sees its nutrition grade, how
// processed it is, and five nutrients per 100 g. Low, medium and high come from the fixed public limits in
// this file, never from the AI, and nothing is shown until the user has picked the product.
//
// Where the limits come from:
// - Sugars, saturated fat, salt: the UK guidelines for food per 100 g, as published by the NHS
//   (https://www.nhs.uk/live-well/eat-well/food-guidelines-and-food-labels/how-to-read-food-labels/).
//   Drinks use different limits, so a drink gets no low, medium or high at all.
// - Fibre and protein: the "source of" and "high" conditions in the Annex of Regulation (EC) No 1924/2006
//   (https://food.ec.europa.eu/food-safety/labelling-and-nutrition/nutrition-and-health-claims/nutrition-claims_en).
//   The rule names only those two levels. Showing "source of" as medium and anything under it as low is
//   this app's own reading of it.
//
// Privacy: only a short product name typed or confirmed by the user, or a barcode, is sent. No report
// text, no values, nothing about the user.
//
// Open Food Facts allows 15 product reads a minute from one address, and 10 searches a minute on its older
// search addresses; it states no figure for the search address used here. Every user of this app shares
// the server's address, so answers are cached and the calls are counted here. The count is kept per
// running copy of the server, so with several copies it is a brake, not a hard ceiling.

import { safeExternalFetch } from "./egress";
import { createSingleFlight } from "./singleFlight";

export type Band = "low" | "medium" | "high";
export type NutrientKey = "sugars" | "saturatedFat" | "salt" | "fibre" | "protein";

export interface FoodNutrient {
  key: NutrientKey;
  /** Grams per 100 g, rounded to one decimal. Null when the product page does not give it. */
  per100: number | null;
  /** Null when there is no value, the product is a drink or sold by volume, or (protein) the energy is not given. */
  band: Band | null;
}

export interface FoodProduct {
  /** Barcode, digits only. */
  code: string;
  name: string;
  brand: string | null;
  quantity: string | null;
  /** Nutri-Score, "a" (best) to "e". Null when Open Food Facts has not worked one out. */
  grade: "a" | "b" | "c" | "d" | "e" | null;
  /** NOVA group, 1 (unprocessed) to 4 (ultra-processed). */
  nova: 1 | 2 | 3 | 4 | null;
  /** A drink, or anything sold by volume (oil in litres, an ice cream tub). The food limits do not fit these. */
  isDrink: boolean;
  kcal: number | null;
  nutrients: FoodNutrient[];
  /** The product's page on Open Food Facts, for the credit the licence asks for. */
  url: string;
}

export interface FoodAnswer {
  /** "unavailable": no answer from the source. "busy": this app has used its share of calls for the minute. */
  status: "ok" | "unavailable" | "busy";
  products: FoodProduct[];
}

// --- fixed limits -----------------------------------------------------------------

/** Food per 100 g: at or under `low` is low, over `high` is high, anything between is medium. */
const LIMITS: Record<"sugars" | "saturatedFat" | "salt", { low: number; high: number }> = {
  sugars: { low: 5, high: 22.5 },
  saturatedFat: { low: 1.5, high: 5 },
  salt: { low: 0.3, high: 1.5 },
};
/** Fibre per 100 g: 3 g is a "source of fibre", 6 g is "high fibre". */
const FIBRE = { source: 3, high: 6 };
/** Share of the energy that comes from protein: 12% is a "source of protein", 20% is "high protein". */
const PROTEIN_ENERGY = { source: 12, high: 20 };
const KCAL_PER_G_PROTEIN = 4;

/** Low, medium or high for one nutrient of a food (not a drink). */
export function bandFor(key: NutrientKey, per100: number, kcal: number | null): Band | null {
  if (key === "fibre") return per100 >= FIBRE.high ? "high" : per100 >= FIBRE.source ? "medium" : "low";
  if (key === "protein") {
    if (kcal === null || kcal <= 0) return null;
    const share = (per100 * KCAL_PER_G_PROTEIN * 100) / kcal;
    return share >= PROTEIN_ENERGY.high ? "high" : share >= PROTEIN_ENERGY.source ? "medium" : "low";
  }
  const limit = LIMITS[key];
  return per100 <= limit.low ? "low" : per100 > limit.high ? "high" : "medium";
}

// --- reading what the user typed or the label says ------------------------------------

/** True for 8, 12, 13 or 14 digits whose last digit is the correct GS1 check digit. */
export function validBarcode(code: string): boolean {
  if (!/^(\d{8}|\d{12,14})$/.test(code)) return false;
  let sum = 0;
  for (let i = code.length - 2, weight = 3; i >= 0; i--, weight = 4 - weight) sum += Number(code[i]) * weight;
  return (10 - (sum % 10)) % 10 === Number(code[code.length - 1]);
}

/** The first 13-digit barcode with a correct check digit in a label's text, or null. */
export function barcodeIn(text: string): string | null {
  for (const match of text.matchAll(/(?<!\d)\d(?:[ ]?\d){12}(?!\d)/g)) {
    const code = match[0].replace(/ /g, "");
    if (validBarcode(code)) return code;
  }
  return null;
}

/**
 * A product name that is safe to send: letters, digits and spaces only, 2 to 60 characters.
 * Everything else (search operators, quotes, punctuation) is dropped. Null when nothing usable is left.
 */
export function cleanQuery(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value
    .normalize("NFKC")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
    .trim();
  // The search service reads these words as operators.
  const words = text.split(" ").filter((w) => !/^(and|or|not|to)$/i.test(w));
  const out = words.join(" ");
  return out.length >= 2 && /\p{L}/u.test(out) ? out : null;
}

const NOT_A_NAME =
  /\b(nutrition|nutritional|ingredients?|energy|kcal|kj|per 100|serving|servings|protein|carbohydrates?|sugars?|fat|sodium|salt|fibre|fiber|cholesterol|vitamin|calcium|iron|rda|approx|values?|information|facts|mfd|mrp|batch|best before|expiry|use by|net (wt|weight|quantity)|fssai|lic|manufactured|marketed|packed|customer|care|contains|allergen|store|www|http)\b/i;

/**
 * A first guess at the product name from a label's text: the first short line of words that is not part
 * of the nutrition table or the small print. It only fills the search box; the user sends it.
 */
export function guessName(text: string): string {
  for (const raw of text.split(/\r?\n/).slice(0, 25)) {
    const line = raw.replace(/[#*_|>`~]+/g, " ").replace(/\s+/g, " ").trim();
    if (line.length < 4 || line.length > 40 || NOT_A_NAME.test(line)) continue;
    const letters = line.replace(/[^\p{L}]/gu, "").length;
    if (letters < 4 || letters < line.length * 0.7) continue;
    const words = line.split(" ");
    if (words.length > 5) continue;
    return cleanQuery(line) ?? "";
  }
  return "";
}

// --- reading an Open Food Facts product ------------------------------------------------

function text(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  // eslint-disable-next-line no-control-regex
  const out = value.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, max).trim();
  return out || null;
}

/** Grams per 100 g: a real number from 0 to 100, to one decimal. */
function grams(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 100) return null;
  return Math.round(value * 10) / 10;
}

function brandOf(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : typeof value === "string" ? value.split(",")[0] : null;
  const name = text(first, 60);
  return name ? text(name.replace(/^[a-z]{2}:/i, ""), 40) : null;
}

const DRINK_QUANTITY = /\d\s*(ml|cl|l|ltr|litres?|liters?|fl\.? ?oz)\b/i;

/** One product from an Open Food Facts answer, or null when it has no name, no barcode or no nutrient at all. */
export function parseProduct(raw: unknown): FoodProduct | null {
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const code = typeof p.code === "string" && /^\d{8,14}$/.test(p.code) ? p.code : null;
  const name = text(p.product_name, 80);
  if (!code || !name) return null;

  const n = (typeof p.nutriments === "object" && p.nutriments !== null ? p.nutriments : {}) as Record<string, unknown>;
  const kcalRaw = n["energy-kcal_100g"];
  const kcal = typeof kcalRaw === "number" && Number.isFinite(kcalRaw) && kcalRaw >= 0 && kcalRaw <= 900 ? Math.round(kcalRaw) : null;
  const sodium = grams(n.sodium_100g);
  const values: Record<NutrientKey, number | null> = {
    sugars: grams(n.sugars_100g),
    saturatedFat: grams(n["saturated-fat_100g"]),
    salt: grams(n.salt_100g) ?? (sodium !== null && sodium <= 40 ? Math.round(sodium * 25) / 10 : null),
    fibre: grams(n.fiber_100g),
    protein: grams(n.proteins_100g),
  };
  if (Object.values(values).every((v) => v === null)) return null;

  const quantity = text(p.quantity, 30);
  const categories = Array.isArray(p.categories_tags) ? p.categories_tags : [];
  // The name search gives no categories, so the pack size, the serving size and the unit are read as well.
  const serving = text(p.serving_size, 40);
  const isDrink =
    categories.includes("en:beverages") ||
    p.product_quantity_unit === "ml" ||
    (quantity !== null && DRINK_QUANTITY.test(quantity)) ||
    (serving !== null && DRINK_QUANTITY.test(serving));
  const grade = typeof p.nutriscore_grade === "string" && /^[a-e]$/.test(p.nutriscore_grade) ? (p.nutriscore_grade as FoodProduct["grade"]) : null;
  const nova = p.nova_group === 1 || p.nova_group === 2 || p.nova_group === 3 || p.nova_group === 4 ? p.nova_group : null;

  const order: NutrientKey[] = ["sugars", "saturatedFat", "salt", "fibre", "protein"];
  return {
    code,
    name,
    brand: brandOf(p.brands),
    quantity,
    grade,
    nova,
    isDrink,
    kcal,
    nutrients: order.map((key) => {
      const per100 = values[key];
      return { key, per100, band: per100 === null || isDrink ? null : bandFor(key, per100, kcal) };
    }),
    url: `https://world.openfoodfacts.org/product/${code}`,
  };
}

/** How many of the five nutrients a product gives. */
function filled(product: FoodProduct): number {
  return product.nutrients.filter((n) => n.per100 !== null).length;
}

/**
 * Up to three products from a search answer. The search cannot be limited to one country, so products
 * with an Indian barcode (prefix 890) are put first; within each group the service's own order is kept,
 * except that a product with fewer than three of the five nutrients goes last.
 */
export function parseSearch(body: unknown, max = 3): FoodProduct[] {
  const hits = (body as { hits?: unknown } | null)?.hits;
  if (!Array.isArray(hits)) return [];
  const seen = new Set<string>();
  const products: FoodProduct[] = [];
  for (const hit of hits.slice(0, 20)) {
    const product = parseProduct(hit);
    if (!product || seen.has(product.code)) continue;
    seen.add(product.code);
    products.push(product);
  }
  const rank = (p: FoodProduct) => (filled(p) >= 3 ? 0 : 2) + (p.code.startsWith("890") ? 0 : 1);
  return products
    .map((product, index) => ({ product, index }))
    .sort((a, b) => rank(a.product) - rank(b.product) || a.index - b.index)
    .slice(0, max)
    .map((entry) => entry.product);
}

// --- lookup, with a small cache and a count of calls -------------------------------------

const SEARCH_URL = "https://search.openfoodfacts.org/search";
const PRODUCT_URL = "https://world.openfoodfacts.org/api/v2/product";
const FIELDS = "code,product_name,brands,quantity,nutriscore_grade,nova_group,nutriments,categories_tags,serving_size,product_quantity_unit";
// The search answers in under a second on a good day and in five on a bad one, so it gets longer than the
// two seconds other lookups get. The screen never waits on it: the label's text is already shown.
const SEARCH_TIMEOUT_MS = 6000;
const PRODUCT_TIMEOUT_MS = 3000;
const FOUND_TTL_MS = 24 * 60 * 60 * 1000;
const EMPTY_TTL_MS = 60 * 60 * 1000;
const FAILED_TTL_MS = 2 * 60 * 1000;
const MAX_CACHED = 300;
/** Calls one running copy of this server may make in one minute. */
const PER_MINUTE = { search: 8, product: 12 };

const cache = new Map<string, { value: FoodAnswer; expires: number }>();
// Joined before the call is counted, so people asking for the same food together use one call of the minute.
const flight = createSingleFlight<FoodAnswer>();
const calls: Record<"search" | "product", number[]> = { search: [], product: [] };

function mayCall(kind: "search" | "product"): boolean {
  const cutoff = Date.now() - 60_000;
  calls[kind] = calls[kind].filter((t) => t > cutoff);
  if (calls[kind].length >= PER_MINUTE[kind]) return false;
  calls[kind].push(Date.now());
  return true;
}

function remember(key: string, value: FoodAnswer): FoodAnswer {
  if (cache.size >= MAX_CACHED) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  const ttl = value.status !== "ok" ? FAILED_TTL_MS : value.products.length ? FOUND_TTL_MS : EMPTY_TTL_MS;
  cache.set(key, { value, expires: Date.now() + ttl });
  return value;
}

async function getJson(url: string, timeoutMs: number): Promise<{ status: number; body: unknown }> {
  const res = await safeExternalFetch(
    url,
    {
      // Open Food Facts asks every app to name itself. No contact address is sent unless one is set.
      headers: { Accept: "application/json", "User-Agent": `MudraCoach/0.1${process.env.OFF_CONTACT ? ` (${process.env.OFF_CONTACT})` : ""}` },
    },
    timeoutMs
  );
  if (res.status === 404) return { status: 404, body: null };
  if (!res.ok) throw new Error(`status ${res.status}`);
  return { status: res.status, body: await res.json() };
}

export interface FoodUrls {
  search: string;
  product: string;
}

/**
 * Up to three products for a name already passed through cleanQuery. Never throws.
 * "busy" answers are not cached, so the next minute's call goes through.
 */
export async function searchFood(query: string, urls: FoodUrls = { search: SEARCH_URL, product: PRODUCT_URL }): Promise<FoodAnswer> {
  const key = `q:${query.toLowerCase()}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  return flight.run(`${urls.search}|${key}`, () => fetchSearch(key, query, urls));
}

async function fetchSearch(key: string, query: string, urls: FoodUrls): Promise<FoodAnswer> {
  if (!mayCall("search")) return { status: "busy", products: [] };
  try {
    const { body } = await getJson(`${urls.search}?q=${encodeURIComponent(query)}&page_size=20&fields=${FIELDS}`, SEARCH_TIMEOUT_MS);
    if (!Array.isArray((body as { hits?: unknown } | null)?.hits)) return remember(key, { status: "unavailable", products: [] });
    return remember(key, { status: "ok", products: parseSearch(body) });
  } catch {
    return remember(key, { status: "unavailable", products: [] });
  }
}

/** The product for a barcode already checked by validBarcode, as a list of none or one. Never throws. */
export async function foodByBarcode(code: string, urls: FoodUrls = { search: SEARCH_URL, product: PRODUCT_URL }): Promise<FoodAnswer> {
  const key = `c:${code}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  return flight.run(`${urls.product}|${key}`, () => fetchBarcode(key, code, urls));
}

async function fetchBarcode(key: string, code: string, urls: FoodUrls): Promise<FoodAnswer> {
  if (!mayCall("product")) return { status: "busy", products: [] };
  try {
    const { status, body } = await getJson(`${urls.product}/${code}?fields=${FIELDS}`, PRODUCT_TIMEOUT_MS);
    if (status === 404) return remember(key, { status: "ok", products: [] });
    const product = parseProduct((body as { product?: unknown } | null)?.product);
    // The answer must be for the barcode that was asked for (the source may add or drop leading zeros).
    const same = product && product.code.replace(/^0+/, "") === code.replace(/^0+/, "");
    return remember(key, { status: "ok", products: product && same ? [product] : [] });
  } catch {
    return remember(key, { status: "unavailable", products: [] });
  }
}
