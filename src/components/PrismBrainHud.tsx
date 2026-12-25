"use client";

import React from "react";
import { Brain, ShieldAlert, Utensils, Languages, Volume2, Zap } from "lucide-react";
import { IndianLanguage } from "@/lib/languages";

export interface PrismResult {
  injuryRiskProb: number;
  formQualityScore: number;
  recommendedAction: string;
  actionProbabilities: Record<string, number>;
  latencyMs: number;
  product: string;
  demoFallback?: boolean;
  warning?: string;
}

export interface CoachPlan {
  reply: string;
  voiceCue: string;
  swappedExercise: string;
  indianNutritionSwap: string;
  latencyMs: number;
  product: string;
}

interface PrismBrainHudProps {
  prism: PrismResult | null;
  coach: CoachPlan | null;
  language: IndianLanguage;
  translatedReply: string | null;
  isLoadingPrism: boolean;
  isLoadingTranslate: boolean;
  onRunPrism: () => void;
  onTranslateAndSpeak: () => void;
}

const ACTION_LABELS: Record<string, { label: string; color: string }> = {
  continue_rep: { label: "Continue Rep (Optimal)", color: "bg-emerald-500" },
  correct_form: { label: "Cue Form Correction", color: "bg-orange-500" },
  modify_easier: { label: "Swap to Joint-Safe Option", color: "bg-amber-500" },
  stop_and_rest: { label: "Stop & Rest Immediately", color: "bg-red-500" },
};

export default function PrismBrainHud({
  prism,
  coach,
  language,
  translatedReply,
  isLoadingPrism,
  isLoadingTranslate,
  onRunPrism,
  onTranslateAndSpeak,
}: PrismBrainHudProps) {
  const riskPct = Math.round((prism?.injuryRiskProb ?? 0.14) * 100);
  const formPct = Math.round((prism?.formQualityScore ?? 0.88) * 100);
  const riskColor = riskPct >= 60 ? "bg-red-500" : riskPct >= 35 ? "bg-amber-500" : "bg-emerald-500";
  const riskBadge =
    riskPct >= 60 ? "HIGH RISK" : riskPct >= 35 ? "CAUTION" : "SAFE";

  return (
    <div className="flex flex-col gap-4">
      {/* Live Sarvam Prism System-1 Telemetry Card */}
      <div className="rounded-2xl border border-indigo-500/40 bg-slate-950/90 overflow-hidden shadow-xl">
        <div className="px-4 py-3 bg-indigo-950/60 border-b border-indigo-500/30 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Brain className="w-4 h-4 text-indigo-300" />
            <span className="text-sm font-bold text-white">Live Sarvam Prism Brain</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-mono px-2 py-0.5 rounded-full bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
              {prism ? `${prism.latencyMs}ms` : "~44ms System-1"}
            </span>
            <button
              onClick={onRunPrism}
              disabled={isLoadingPrism}
              className="px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1 transition"
            >
              <Zap className="w-3 h-3" />
              {isLoadingPrism ? "Scoring..." : "Evaluate"}
            </button>
          </div>
        </div>

        <div className="p-4 space-y-3.5">
          {/* Gauge 1: Injury Risk (noul) */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-300 font-medium flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-orange-400" />
                Injury Risk Gate <code className="text-[10px] text-slate-400">(noul)</code>
              </span>
              <span className="font-mono font-bold text-white">
                {riskPct}% · <span className={riskPct >= 60 ? "text-red-400" : riskPct >= 35 ? "text-amber-400" : "text-emerald-400"}>{riskBadge}</span>
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${riskColor}`}
                style={{ width: `${Math.max(4, riskPct)}%` }}
              />
            </div>
          </div>

          {/* Gauge 2: Biomech Form Score (score) */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-300 font-medium">
                Biomech Form Quality <code className="text-[10px] text-slate-400">(score)</code>
              </span>
              <span className="font-mono font-bold text-sky-300">{formPct}%</span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-sky-500 transition-all duration-500"
                style={{ width: `${Math.max(5, formPct)}%` }}
              />
            </div>
          </div>

          {/* Gauge 3: Recommended Action (choice) */}
          <div className="pt-1 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="text-slate-300 font-medium">
                Decision Gate <code className="text-[10px] text-slate-400">(choice)</code>
              </span>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-200">
                {ACTION_LABELS[prism?.recommendedAction || "continue_rep"]?.label ||
                  prism?.recommendedAction ||
                  "Continue Rep"}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {Object.entries(
                prism?.actionProbabilities ?? {
                  continue_rep: 0.78,
                  correct_form: 0.14,
                  modify_easier: 0.06,
                  stop_and_rest: 0.02,
                }
              ).map(([key, prob]) => {
                const pct = Math.round(prob * 100);
                return (
                  <div key={key} className="bg-slate-900/90 border border-slate-800 rounded-lg px-2 py-1.5">
                    <div className="flex justify-between text-[10px] text-slate-300 mb-1">
                      <span className="truncate">{key.replace(/_/g, " ")}</span>
                      <span className="font-mono font-bold">{pct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full ${ACTION_LABELS[key]?.color || "bg-indigo-400"} transition-all duration-500`}
                        style={{ width: `${Math.max(3, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {prism?.warning && (
            <p className="text-[11px] text-amber-300/90 bg-amber-950/40 border border-amber-500/30 rounded-lg px-2.5 py-1.5">
              {prism.warning}
            </p>
          )}
        </div>
      </div>

      {/* Sarvam 105B Adaptive Coaching + Mayura 10-Language Indian Nutrition Card */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-400">
            <Utensils className="w-3.5 h-3.5" />
            Sarvam 105B • Adaptation &amp; Ghar-ka-Khana
          </div>
          <button
            onClick={onTranslateAndSpeak}
            disabled={isLoadingTranslate}
            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-200 text-[11px] font-semibold transition"
          >
            <Languages className="w-3 h-3" />
            <Volume2 className="w-3 h-3" />
            {isLoadingTranslate ? "Translating..." : `Mayura → ${language.nativeName}`}
          </button>
        </div>

        <p className="text-xs text-slate-200 leading-relaxed">
          {translatedReply ||
            coach?.reply ||
            "Trigger a Form Drift or speak a voice command to get live Sarvam 105B exercise swaps and Indian home-food protein recommendations."}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Active Exercise Plan
            </div>
            <div className="text-xs font-semibold text-orange-300 mt-0.5">
              {coach?.swappedExercise || "Bodyweight Squat (3×12, Controlled)"}
            </div>
          </div>
          <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">
              Indian Protein Swap
            </div>
            <div className="text-xs font-semibold text-emerald-300 mt-0.5">
              {coach?.indianNutritionSwap || "100g Paneer + 1 katori Moong Dal (~26g protein)"}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
