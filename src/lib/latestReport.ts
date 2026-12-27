import { insightsFromRecord, outOfRange, type LabResult } from "./labInsights";
import type { DocumentScan } from "./types";

/** The newest saved lab report and its out-of-range results. Null when there is no lab report. */
export function latestReport(scans: DocumentScan[]): { scan: DocumentScan; flagged: LabResult[] } | null {
  for (const scan of scans) {
    const insights = scan.insights ?? insightsFromRecord(scan.redFlags, scan.guidance);
    if (insights) return { scan, flagged: outOfRange(insights.results) };
  }
  return null;
}
