"use client";

import React from "react";
import { X } from "lucide-react";
import { SARVAM_PRODUCTS, type PrismView, type ProductStatusMap } from "@/hooks/useCoach";
import type { DbHealthStatus } from "@/lib/api";
import { sentenceCase } from "@/lib/format";

interface JudgeDrawerProps {
  open: boolean;
  onClose: () => void;
  prism: PrismView | null;
  products: ProductStatusMap;
  health: DbHealthStatus | null;
  isEvaluating: boolean;
  onRunPrismCheck: () => void;
}

const ACTION_COPY: Record<string, string> = {
  continue_rep: "Continue rep",
  correct_form: "Cue form correction",
  modify_easier: "Swap to joint-safe option",
  stop_and_rest: "Stop and rest",
};

function Meter({ label, pct, tone }: { label: string; pct: number; tone: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="text-ink-2">{label}</span>
        <span className="figure text-sm text-ink">{pct}%</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-raised">
        <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.max(4, pct)}%` }} />
      </div>
    </div>
  );
}

export default function JudgeDrawer({
  open,
  onClose,
  prism,
  products,
  health,
  isEvaluating,
  onRunPrismCheck,
}: JudgeDrawerProps) {
  if (!open) return null;

  const riskPct = prism ? Math.round(prism.injuryRiskProb * 100) : 0;
  const formPct = prism ? Math.round(prism.formQualityScore * 100) : 0;
  const riskTone = riskPct >= 60 ? "bg-bad" : riskPct >= 35 ? "bg-warn-fill" : "bg-ok";

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-end bg-ink/40 sm:items-stretch" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="hood-title"
        className="enter flex max-h-[85dvh] w-full flex-col overflow-hidden rounded-t-2xl border-line bg-page shadow-float sm:max-h-full sm:w-[420px] sm:rounded-none sm:border-l"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id="hood-title" className="section-title">
              Under the hood
            </h2>
            <p className="text-[13px] text-ink-2">Sarvam Prism, 7-API status and storage health</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost btn-sm btn-square -mr-2"
            aria-label="Close drawer"
          >
            <X />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          <section className="card space-y-4 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-ink">Sarvam Prism, System-1</h3>
              <button
                type="button"
                onClick={onRunPrismCheck}
                disabled={isEvaluating}
                className="btn btn-primary btn-sm"
              >
                {isEvaluating ? "Scoring" : "Evaluate"}
              </button>
            </div>

            {!prism ? (
              <p className="text-[13px] text-ink-2">
                No evaluation yet. Choose Evaluate, or run a form check on the Spotter tab, to see calibrated Prism
                probabilities and the measured server latency.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-[13px] text-ink-2">
                  <span className="flex items-center gap-2">
                    <span className="dot" data-tone={prism.mode === "live" ? "ok" : "warn"} />
                    {prism.mode === "live" ? "Live Sarvam Prism" : "Local preview"}
                  </span>
                  {prism.latencyMs !== null && <span className="meta text-ink">{prism.latencyMs} ms</span>}
                </div>

                <Meter label="Injury risk" pct={riskPct} tone={riskTone} />
                <Meter label="Form quality" pct={formPct} tone="bg-ink" />

                <dl className="divide-y divide-line border-t border-line text-[13px]">
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="text-ink-2">Recommended action</dt>
                    <dd className="text-right font-medium text-accent-ink">
                      {ACTION_COPY[prism.recommendedAction] || sentenceCase(prism.recommendedAction.replace(/_/g, " "))}
                    </dd>
                  </div>
                  {Object.entries(prism.actionProbabilities).map(([k, v]) => (
                    <div key={k} className="flex items-baseline justify-between gap-4 py-2">
                      <dt className="truncate text-ink-2">{ACTION_COPY[k] || sentenceCase(k.replace(/_/g, " "))}</dt>
                      <dd className="figure font-normal text-ink">{Math.round(v * 100)}%</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </section>

          <section className="card p-4">
            <h3 className="text-sm font-medium text-ink">7 Sarvam AI products, this session</h3>
            <div className="mt-2 divide-y divide-line">
              {SARVAM_PRODUCTS.map((p) => {
                const st = products[p.id];
                return (
                  <div key={p.id} className="flex h-9 items-center justify-between gap-2 text-[13px]">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="dot"
                        data-tone={st.state === "live" ? "ok" : st.state === "preview" ? "warn" : undefined}
                      />
                      <span className="truncate text-ink">{p.label}</span>
                    </div>
                    <div className="meta flex shrink-0 items-center gap-3">
                      {st.latencyMs !== null && <span>{st.latencyMs} ms</span>}
                      <span className="w-14 text-right">{st.state}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card p-4">
            <h3 className="text-sm font-medium text-ink">Storage and server health</h3>
            <dl className="mt-2 divide-y divide-line text-[13px]">
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-ink-2">Database driver</dt>
                <dd className="text-right text-ink">
                  {health ? (health.storage === "neon" ? "Neon PostgreSQL" : "In-memory, dev") : "Checking"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-ink-2">Sarvam server key</dt>
                <dd className="text-right text-ink">
                  {health ? (health.sarvamConfigured ? "Configured, live" : "Preview mode") : "Checking"}
                </dd>
              </div>
            </dl>
            {health && health.storage === "neon" && !health.tablesReady && (
              <p className="mt-2 flex items-start gap-2 text-[13px] text-ink-2">
                <span className="dot mt-1.5" data-tone="warn" />
                <span>
                  Neon is connected and waiting for the schema migration in <code className="meta">db/schema.sql</code>
                </span>
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
