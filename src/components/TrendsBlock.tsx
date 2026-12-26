"use client";

import React from "react";
import { TrendingUp } from "lucide-react";
import Sparkline from "@/components/Sparkline";
import { direction, type Reading } from "@/lib/trends";

const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });

/**
 * Every test that appears in two or more saved reports, with its readings oldest to newest.
 * Shows nothing until there is at least one such test.
 */
export default function TrendsBlock({ trends }: { trends: Map<string, Reading[]> }) {
  const rows = [...trends.values()]
    .filter((readings) => readings.length >= 2)
    .sort((a, b) => b.length - a.length || a[a.length - 1].test.localeCompare(b[b.length - 1].test));
  if (rows.length === 0) return null;

  return (
    <section className="card space-y-4 p-4 sm:p-5">
      <div>
        <h2 className="section-title flex items-center gap-2">
          <TrendingUp className="text-ink-3" />
          Trends across your reports
        </h2>
        <p className="mt-1 text-[13px] text-ink-2">
          Tests found in two or more saved reports, in the order the reports were scanned. Only the same unit is
          compared.
        </p>
      </div>
      <ul className="divide-y divide-line">
        {rows.map((readings) => {
          const shown = readings.slice(-6);
          const last = shown[shown.length - 1];
          const before = shown[shown.length - 2];
          const dir = direction(before.value, last.value);
          const label = `${last.test}: ${shown.map((r) => `${r.valueText} scanned ${shortDate(r.at)}`).join(", ")}`;
          return (
            <li key={`${last.test}|${last.unit}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
              <div className="min-w-0 flex-1 basis-40">
                <p className="break-words text-sm font-medium text-ink">{last.test}</p>
                <p className="text-[13px] tabular-nums text-ink-2">
                  {shown.map((r) => r.valueText).join(" → ")}
                  {last.unit && ` ${last.unit}`}
                </p>
              </div>
              <Sparkline values={shown.map((r) => r.value)} label={label} />
              <p className="w-full text-[13px] text-ink-2 sm:w-44 sm:text-right">
                <span className="font-medium text-ink">{dir === "same" ? "No change" : dir === "up" ? "Up" : "Down"}</span>
                {" · "}
                {readings.length} readings
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
