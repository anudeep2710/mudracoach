"use client";

import React, { useRef, useState } from "react";
import { FileText, Upload, HeartHandshake, Volume2, Sparkles, CheckCircle2 } from "lucide-react";
import { IndianLanguage } from "@/lib/languages";

interface DocumentScannerCardProps {
  language: IndianLanguage;
  docContext: string;
  docTitle: string;
  isScanning: boolean;
  onUploadFile: (file: File) => void;
  onLoadSample: (sampleType: "blood_report" | "food_label") => void;
  onTriggerParentsCheckIn: () => void;
  parentsMessage: string | null;
  isLoadingParents: boolean;
}

export default function DocumentScannerCard({
  language,
  docContext,
  docTitle,
  isScanning,
  onUploadFile,
  onLoadSample,
  onTriggerParentsCheckIn,
  parentsMessage,
  isLoadingParents,
}: DocumentScannerCardProps) {
  const [activeTab, setActiveTab] = useState<"scanner" | "parents">("scanner");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="rounded-2xl border border-amber-500/35 bg-slate-950/90 overflow-hidden shadow-xl">
      {/* Tabs */}
      <div className="flex border-b border-slate-800 bg-slate-900/70">
        <button
          onClick={() => setActiveTab("scanner")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition ${
            activeTab === "scanner"
              ? "bg-amber-500/15 text-amber-300 border-b-2 border-amber-400"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <FileText className="w-3.5 h-3.5" />
          Indian Lab &amp; Food Scanner (Doc AI)
        </button>
        <button
          onClick={() => setActiveTab("parents")}
          className={`flex-1 flex items-center justify-center gap-1.5 py-2.5 text-xs font-semibold transition ${
            activeTab === "parents"
              ? "bg-rose-500/15 text-rose-300 border-b-2 border-rose-400"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <HeartHandshake className="w-3.5 h-3.5" />
          Parents&apos; Walk Check-In
        </button>
      </div>

      {activeTab === "scanner" ? (
        <div className="p-4 space-y-3">
          {/* Upload Dropzone */}
          <div
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer rounded-xl border border-dashed border-amber-500/40 bg-amber-950/15 hover:bg-amber-950/25 p-3.5 text-center transition"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) onUploadFile(file);
              }}
            />
            <Upload className="w-5 h-5 text-amber-400 mx-auto mb-1" />
            <div className="text-xs font-semibold text-amber-200">
              {isScanning
                ? "Parsing with Sarvam Document AI (Sarvam Vision)..."
                : "Upload Blood Report, Physio Rx, or Indian Snack Label (PDF/Image)"}
            </div>
            <div className="text-[11px] text-slate-400 mt-0.5">
              Extracted medical &amp; macro constraints feed directly into Prism + 105B
            </div>
          </div>

          {/* 1-Click Indian Samples */}
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onLoadSample("blood_report")}
              disabled={isScanning}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 transition"
            >
              <Sparkles className="w-3 h-3 text-amber-400" />
              Test Vit D / HbA1c Lab Report
            </button>
            <button
              onClick={() => onLoadSample("food_label")}
              disabled={isScanning}
              className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 transition"
            >
              <Sparkles className="w-3 h-3 text-amber-400" />
              Test Indian Snack Label
            </button>
          </div>

          {/* Parsed Output */}
          {docContext && (
            <div className="rounded-xl bg-slate-900/90 border border-amber-500/30 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Active Constraint: {docTitle}
              </div>
              <p className="text-xs text-slate-300 leading-relaxed max-h-24 overflow-y-auto">
                {docContext}
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="p-4 space-y-3">
          <p className="text-xs text-slate-300 leading-relaxed">
            Zero-jargon daily walking, hydration &amp; joint-safety audio check-in designed for Indian parents in{" "}
            <strong className="text-rose-300">{language.name} ({language.nativeName})</strong> — powered by{" "}
            <strong>Sarvam 105B + Bulbul v4 Flash</strong>.
          </p>
          <button
            onClick={onTriggerParentsCheckIn}
            disabled={isLoadingParents}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow transition"
          >
            <Volume2 className="w-4 h-4" />
            {isLoadingParents
              ? "Generating Warm Regional Check-In..."
              : `Play Warm Check-In in ${language.nativeName}`}
          </button>
          {parentsMessage && (
            <div className="rounded-xl bg-rose-950/30 border border-rose-500/30 p-3 text-xs text-rose-100 leading-relaxed">
              &ldquo;{parentsMessage}&rdquo;
            </div>
          )}
        </div>
      )}
    </div>
  );
}
