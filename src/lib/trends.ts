// The same test across a user's saved reports, oldest first, so a result can be shown against earlier ones.
// Plain code over rows the account already has: no AI call and no outside request.
//
// Rules that keep a trend honest:
// - Two results are the same test only when their LOINC id matches (medlinePlus.ts) or, for a test that
//   is not on that list, their cleaned names match exactly.
// - Readings are joined only when the unit is the same. Units are never converted.
// - A file scanned more than once (same title) counts once, as its newest scan.

import { insightsFromRecord, isMisread, type LabResult, type LabStatus } from "./labInsights";
import { loincFor } from "./medlinePlus";
import type { DocumentScan } from "./types";

export interface Reading {
  scanId: string;
  /** When the report was scanned (the report's own date is not kept). */
  at: string;
  /** The test and unit as this report printed them. */
  test: string;
  unit: string;
  value: number;
  valueText: string;
  status: LabStatus;
}

/** The number in a printed value: "1,50,000" -> 150000, "<0.01" -> 0.01. Null when there is none. */
export function numericValue(text: string): number | null {
  const cleaned = text.replace(/,/g, "").replace(/^[<>≤≥]\s*/, "").trim();
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** What makes two results "the same test in the same unit", or null when the value is not a number. */
export function trendKey(result: Pick<LabResult, "test" | "unit" | "value">): string | null {
  if (numericValue(result.value) === null) return null;
  const name = result.test.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  if (!name) return null;
  const unit = result.unit.toLowerCase().replace(/\s+/g, "");
  return `${loincFor(result.test) ?? "name:" + name}|${unit}`;
}

/** Every test's readings across the saved scans, oldest first. `scans` may be in any order. */
export function buildTrends(scans: DocumentScan[]): Map<string, Reading[]> {
  const ordered = [...scans].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  // A file scanned again replaces its earlier scan.
  const newestByTitle = new Map<string, DocumentScan>();
  for (const scan of ordered) newestByTitle.set(scan.title.trim().toLowerCase(), scan);
  const kept = ordered.filter((scan) => newestByTitle.get(scan.title.trim().toLowerCase()) === scan);

  const trends = new Map<string, Reading[]>();
  for (const scan of kept) {
    const insights = scan.insights ?? insightsFromRecord(scan.redFlags, scan.guidance);
    if (!insights) continue;
    const seen = new Set<string>();
    for (const result of insights.results) {
      if (isMisread(result)) continue; // a value read wrongly must not bend the line
      const key = trendKey(result);
      const value = numericValue(result.value);
      if (!key || value === null || seen.has(key)) continue; // a test printed twice in one report counts once
      seen.add(key);
      const list = trends.get(key) ?? [];
      list.push({ scanId: scan.id, at: scan.createdAt, test: result.test, unit: result.unit, value, valueText: result.value, status: result.status });
      trends.set(key, list);
    }
  }
  return trends;
}

/** Readings of this test from reports scanned before the open one (which is left out, as are its re-scans). */
export function earlierReadings(
  trends: Map<string, Reading[]>,
  result: Pick<LabResult, "test" | "unit" | "value">,
  open: { scanId?: string; at?: string }
): Reading[] {
  const key = trendKey(result);
  if (!key) return [];
  const cutoff = open.at ? Date.parse(open.at) : Number.POSITIVE_INFINITY;
  return (trends.get(key) ?? []).filter((r) => r.scanId !== open.scanId && Date.parse(r.at) < cutoff);
}

/** "up", "down" or "same" against the reading before, with a small tolerance for rounding. */
export function direction(previous: number, current: number): "up" | "down" | "same" {
  const gap = Math.abs(current - previous);
  if (gap <= Math.max(Math.abs(previous), Math.abs(current)) * 0.005) return "same";
  return current > previous ? "up" : "down";
}
