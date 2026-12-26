"use client";

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { Search } from "lucide-react";
import * as api from "@/lib/api";
import { barcodeIn, cleanQuery, guessName, validBarcode, type Band, type FoodProduct, type NutrientKey } from "@/lib/openFoodFacts";

interface FoodDashboardProps {
  /** The saved scan's id, so the product the user picked is offered again when the scan is reopened. */
  scanId?: string;
  /** Text read from the label. Only a barcode found in it, or a name the user sends, leaves the browser. */
  text: string;
}

type View =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "pick"; products: FoodProduct[]; by: "barcode" | "name" }
  | { kind: "none"; message: string }
  | { kind: "shown"; product: FoodProduct };

const NUTRIENT_LABEL: Record<NutrientKey, string> = {
  sugars: "Sugars",
  saturatedFat: "Saturated fat",
  salt: "Salt",
  fibre: "Fibre",
  protein: "Protein",
};
const BAND_WORD: Record<Band, string> = { low: "Low", medium: "Medium", high: "High" };
const NOVA_WORD: Record<1 | 2 | 3 | 4, string> = {
  1: "Unprocessed or barely processed",
  2: "Cooking ingredient",
  3: "Processed",
  4: "Ultra-processed",
};

/** Less is better for sugars, saturated fat and salt; more is better for fibre and protein. */
function toneFor(key: NutrientKey, band: Band): "ok" | "warn" | "bad" | undefined {
  if (key === "fibre" || key === "protein") return band === "low" ? undefined : "ok";
  return band === "low" ? "ok" : band === "medium" ? "warn" : "bad";
}

const storeKey = (scanId: string) => `mudra.food.${scanId}`;

function storedCode(scanId?: string): string | null {
  if (!scanId) return null;
  try {
    const code = window.localStorage.getItem(storeKey(scanId));
    return code && validBarcode(code) ? code : null;
  } catch {
    return null;
  }
}

function storeCode(scanId: string | undefined, code: string | null): void {
  if (!scanId) return;
  try {
    if (code) window.localStorage.setItem(storeKey(scanId), code);
    else window.localStorage.removeItem(storeKey(scanId));
  } catch {
    // Private mode or a full store: the choice simply is not remembered.
  }
}

const describe = (p: FoodProduct) => [p.brand, p.quantity].filter(Boolean).join(" · ");

/**
 * Nutrition for the product on a scanned food label, from Open Food Facts. Nothing about a product is
 * shown until the user has picked it, and low, medium and high come from fixed public limits.
 */
export default function FoodDashboard({ scanId, text }: FoodDashboardProps) {
  const [view, setView] = useState<View>({ kind: "idle" });
  const [query, setQuery] = useState(() => guessName(text));
  const seq = useRef(0);
  const inputId = useId();
  const headingId = useId();

  const lookUp = useCallback(async (by: { query: string } | { code: string }, onFound: (products: FoodProduct[]) => View) => {
    const mine = ++seq.current;
    setView({ kind: "loading" });
    const res = await api.findFood(by);
    if (seq.current !== mine) return;
    if (!res.ok) return setView({ kind: "none", message: res.error });
    if (res.data.status === "busy") return setView({ kind: "none", message: "Too many product lookups right now. Try again in a minute." });
    if (res.data.status === "unavailable") return setView({ kind: "none", message: "Open Food Facts did not answer. Try again in a few minutes." });
    if (res.data.products.length === 0) {
      return setView({ kind: "none", message: "No matching product was found. Try the brand and product name as printed on the pack." });
    }
    setView(onFound(res.data.products));
  }, []);

  // On opening: show the product the user picked before for this scan. Nothing else is sent without a
  // tap: a barcode printed on the label gets a button, and a name is sent only by "Find product".
  // It runs once per label: a new scan gets its id a moment after it is shown, and that must not restart it.
  const scanIdRef = useRef(scanId);
  scanIdRef.current = scanId;
  useEffect(() => {
    const picked = storedCode(scanIdRef.current);
    if (picked) void lookUp({ code: picked }, (products) => ({ kind: "shown", product: products[0] }));
    return () => {
      seq.current++;
    };
  }, [text, lookUp]);

  // A product picked before the scan finished saving is remembered once the scan has its id.
  const shownCode = view.kind === "shown" ? view.product.code : null;
  useEffect(() => {
    if (shownCode) storeCode(scanId, shownCode);
  }, [scanId, shownCode]);

  const printed = useMemo(() => barcodeIn(text), [text]);
  const cleaned = cleanQuery(query);
  const asBarcode = query.replace(/\s+/g, "");
  const find = (event: React.FormEvent) => {
    event.preventDefault();
    if (validBarcode(asBarcode)) void lookUp({ code: asBarcode }, (products) => ({ kind: "pick", products, by: "barcode" }));
    else if (cleaned) void lookUp({ query: cleaned }, (products) => ({ kind: "pick", products, by: "name" }));
  };
  // A product picked from a name search is read again by its barcode: only that full record says whether
  // it is a drink. If the second read fails, the search record is shown as it is.
  const choose = async (product: FoodProduct, by: "barcode" | "name") => {
    if (by === "barcode") return setView({ kind: "shown", product });
    const mine = ++seq.current;
    setView({ kind: "loading" });
    const res = await api.findFood({ code: product.code });
    if (seq.current !== mine) return;
    const full = res.ok && res.data.status === "ok" ? res.data.products[0] : undefined;
    setView({ kind: "shown", product: full ?? product });
  };
  const change = () => {
    seq.current++;
    storeCode(scanId, null);
    setView({ kind: "idle" });
  };

  const product = view.kind === "shown" ? view.product : null;

  return (
    <section aria-labelledby={headingId} className="space-y-4">
      <div>
        <h3 id={headingId} className="label">Nutrition for this product</h3>
        {!product && (
          <p className="mt-1 text-[13px] text-ink-2">
            Find the product to see its nutrition grade and how its sugars, salt and fat compare with public limits.
            Only the name or barcode you send goes to Open Food Facts.
          </p>
        )}
      </div>

      {!product && (
        <form onSubmit={find} className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor={inputId} className="text-[13px] font-medium text-ink">Product name or barcode</label>
            <input
              id={inputId}
              className="field mt-1"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              maxLength={60}
              placeholder="For example: Saffola masala oats"
              autoComplete="off"
              enterKeyHint="search"
            />
          </div>
          <button type="submit" className="btn btn-secondary" disabled={view.kind === "loading" || (!cleaned && !validBarcode(asBarcode))}>
            <Search />
            {view.kind === "loading" ? "Looking" : "Find product"}
          </button>
        </form>
      )}

      {printed && (view.kind === "idle" || view.kind === "none") && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <p className="text-[13px] text-ink-2">
            A barcode was read from the label: <span className="tabular-nums text-ink">{printed}</span>
          </p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void lookUp({ code: printed }, (products) => ({ kind: "pick", products, by: "barcode" }))}
          >
            Look up this barcode
          </button>
        </div>
      )}

      <div role="status" aria-live="polite">
        {view.kind === "loading" && <p className="text-[13px] text-ink-2">Looking up the product…</p>}
        {view.kind === "none" && <p className="well px-4 py-3 text-[13px] text-ink-2">{view.message}</p>}
      </div>

      {view.kind === "pick" && (
        <div className="space-y-2">
          <p className="text-sm text-ink">
            {view.by === "barcode" ? "Found by the barcode. Is this your product?" : "Which one is your product?"}
          </p>
          <ul className="divide-y divide-line border-y border-line">
            {view.products.map((p) => (
              <li key={p.code} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="break-words text-sm font-medium text-ink">{p.name}</p>
                  <p className="break-words text-[13px] text-ink-2">{describe(p) || `Barcode ${p.code}`}</p>
                </div>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void choose(p, view.by)}>
                  This one<span className="sr-only">: {p.name}{describe(p) ? `, ${describe(p)}` : ""}</span>
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setView({ kind: "idle" })}>
            None of these
          </button>
        </div>
      )}

      {product && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="break-words text-base font-medium text-ink">{product.name}</p>
              {describe(product) && <p className="break-words text-[13px] text-ink-2">{describe(product)}</p>}
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={change}>
              Change product
            </button>
          </div>

          <dl className="grid gap-3 sm:grid-cols-2">
            <div className="well px-4 py-3">
              <dt className="text-[13px] text-ink-2">Nutrition grade (Nutri-Score)</dt>
              <dd className="mt-1 text-sm text-ink">
                {product.grade ? (
                  <>
                    <span className="text-xl font-medium">{product.grade.toUpperCase()}</span> on a scale from A (best) to E
                  </>
                ) : (
                  "Not worked out for this product"
                )}
              </dd>
            </div>
            <div className="well px-4 py-3">
              <dt className="text-[13px] text-ink-2">How processed (NOVA group)</dt>
              <dd className="mt-1 text-sm text-ink">
                {product.nova ? (
                  <>
                    <span className="text-xl font-medium">{product.nova}</span> of 4 · {NOVA_WORD[product.nova]}
                  </>
                ) : (
                  "Not worked out for this product"
                )}
              </dd>
            </div>
          </dl>

          <div>
            <p className="text-[13px] text-ink-2">
              Per 100 {product.isDrink ? "g or ml" : "g"}
              {product.kcal !== null && ` · ${product.kcal} kcal`}
            </p>
            <ul className="mt-1 divide-y divide-line border-y border-line">
              {product.nutrients.map((n) => (
                <li key={n.key} className="flex items-center justify-between gap-4 py-2 text-sm">
                  <span className="text-ink">{NUTRIENT_LABEL[n.key]}</span>
                  <span className="flex items-center gap-3 text-right">
                    <span className="tabular-nums text-ink">{n.per100 === null ? "Not given" : `${n.per100} g`}</span>
                    {n.band && (
                      <span className="flex w-20 items-center gap-2 text-[13px] text-ink-2">
                        <span className="dot" data-tone={toneFor(n.key, n.band)} />
                        {BAND_WORD[n.band]}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[13px] text-ink-2">
              {product.isDrink
                ? "This is a drink or is sold by volume. The public limits used here are for food per 100 g, so no low, medium or high is shown."
                : "Low, medium and high use fixed public limits for food per 100 g: UK guidelines for sugars, saturated fat and salt; EU label rules for fibre and protein."}
            </p>
          </div>

          <p className="text-[13px] text-ink-2">
            Product data from{" "}
            <a className="underline" href={product.url} target="_blank" rel="noopener noreferrer">
              Open Food Facts
            </a>
            , under the Open Database License. It is entered by volunteers and can be wrong or out of date. Check it
            against your pack; it is not medical advice.
          </p>
        </div>
      )}
    </section>
  );
}
