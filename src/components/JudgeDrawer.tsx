"use client";

import React, { useEffect } from "react";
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
  canCheckForm?: boolean;
  samplePose?: boolean;
  onRunPrismCheck: () => void;
}

const ACTION_COPY: Record<string, string> = {
  continue_rep: "Keep this pace",
  correct_form: "Adjust your form",
  modify_easier: "Try an easier version",
  stop_and_rest: "Stop and rest",
};

const STATE_LABEL: Record<string, string> = {
  idle: "Not run",
  live: "Live result",
  preview: "Preview",
};

function Meter({ label, pct, tone }: { label: string; pct: number | null; tone: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-[13px]">
        <span className="text-ink-2">{label}</span>
        <span className="figure text-sm text-ink">{pct === null ? "Unavailable" : `${pct}%`}</span>
      </div>
      <div className="mt-2 h-1 overflow-hidden rounded-full bg-raised">
        <div
          className={`h-full rounded-full ${tone}`}
          style={{ width: `${pct === null ? 0 : Math.min(100, Math.max(0, pct))}%` }}
        />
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
  canCheckForm = true,
  samplePose = false,
  onRunPrismCheck,
}: JudgeDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const riskPct = prism && Number.isFinite(prism.injuryRiskProb) ? Math.round(prism.injuryRiskProb * 100) : null;
  const formPct = prism && Number.isFinite(prism.formQualityScore) ? Math.round(prism.formQualityScore * 100) : null;
  const riskTone = riskPct !== null && riskPct >= 60 ? "bg-bad" : riskPct !== null && riskPct >= 35 ? "bg-warn-fill" : "bg-ok";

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
              Diagnostics
            </h2>
            <p className="text-[13px] text-ink-2">Sarvam Prism, 7-product checks and storage health</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="btn btn-ghost btn-sm btn-square -mr-2"
            aria-label="Close diagnostics"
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
                disabled={isEvaluating || !canCheckForm}
                className="btn btn-primary btn-sm"
              >
                {isEvaluating ? "Scoring" : samplePose ? "Check sample form" : "Check current pose"}
              </button>
            </div>

            {!prism ? (
              <p className="text-[13px] text-ink-2">
                No evaluation yet. Run a form check here or on Spotter to inspect model probabilities and measured
                server latency.
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between text-[13px] text-ink-2">
                  <span className="flex items-center gap-2">
                    <span className="dot" data-tone={prism.mode === "live" ? "ok" : "warn"} />
                    {prism.mode === "live" ? "Live Sarvam result" : "Rule-based preview"}
                  </span>
                  {prism.latencyMs !== null && <span className="meta text-ink">{prism.latencyMs} ms</span>}
                </div>

                <Meter label="Model risk score" pct={riskPct} tone={riskTone} />
                <Meter label="Form quality" pct={formPct} tone="bg-ink" />

                <dl className="divide-y divide-line border-t border-line text-[13px]">
                  <div className="flex items-baseline justify-between gap-4 py-2">
                    <dt className="text-ink-2">Suggested next step</dt>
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
            <h3 className="text-sm font-medium text-ink">Sarvam checks this visit</h3>
            <div className="mt-2 divide-y divide-line">
              {SARVAM_PRODUCTS.map((p) => {
                const st = products[p.id];
                return (
                  <div key={p.id} className="py-2 text-[13px]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="dot shrink-0"
                          data-tone={st.state === "live" ? "ok" : st.state === "preview" ? "warn" : undefined}
                        />
                        <span className="truncate text-ink">{p.label}</span>
                      </div>
                      <div className="meta flex shrink-0 items-center gap-3">
                        {st.latencyMs !== null && <span>{st.latencyMs} ms</span>}
                        <span className="text-right">{STATE_LABEL[st.state] ?? st.state}</span>
                      </div>
                    </div>
                    {st.reason && (
                      <p className="mt-1 pl-4 text-xs text-ink-3">{st.reason}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="card p-4">
            <h3 className="text-sm font-medium text-ink">Storage and server health</h3>
            <dl className="mt-2 divide-y divide-line text-[13px]">
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-ink-2">Storage</dt>
                <dd className="text-right text-ink">
                  {health ? (health.storage === "neon" ? "Saved to account (Neon)" : "Temporary storage") : "Status unavailable"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-4 py-2">
                <dt className="text-ink-2">Sarvam server key</dt>
                <dd className="text-right text-ink">
                  {health ? (health.sarvamConfigured ? "Configured" : "Not configured") : "Status unavailable"}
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
