"use client";

import React, { useRef } from "react";
import { AlertCircle, Camera, Check, FileText, Trash2, Upload } from "lucide-react";
import type { UseCoachResult } from "@/hooks/useCoach";
import * as api from "@/lib/api";
import type { IndianLanguage } from "@/lib/languages";
import type { ProfilePatch, UserProfile } from "@/lib/types";

interface ChartWorkspaceProps {
  language: IndianLanguage;
  coach: UseCoachResult;
  onSyncNoteToProfile: (patch: ProfilePatch) => Promise<{ ok: true; user: UserProfile } | { ok: false; error: string }>;
}

const SAMPLE_CARDS: { type: api.SampleDocType; title: string; subtitle: string; kind: string }[] = [
  {
    type: "physio_note",
    title: "Knee rehab physio note",
    subtitle: "Orthopedic guidance limiting squat depth and axial load",
    kind: "Physio",
  },
  {
    type: "blood_report",
    title: "Vitamin D and HbA1c lab report",
    subtitle: "Indian diagnostic report: Vit D 13.8, B12 low, HbA1c 6.1%",
    kind: "Lab",
  },
  {
    type: "food_label",
    title: "Indian packaged snack label",
    subtitle: "Nutrition panel checked for hidden sugar and palm oil",
    kind: "Label",
  },
];

export default function ChartWorkspace({ language, coach, onSyncNoteToProfile }: ChartWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const handleFilePicked = (file: File | undefined) => {
    if (!file) return;
    void coach.scanDocument({ file, docType: "physio_note", syncToProfile: true });
  };

  const handleDeleteScan = async (id: string) => {
    const res = await api.deleteScan(id);
    if (res.ok) {
      await coach.loadHistory();
    }
  };

  const doc = coach.document;
  const docState = !doc
    ? null
    : doc.source === "sample"
    ? { tone: "warn", label: "Sample preview" }
    : doc.parsed
    ? { tone: "ok", label: "Parsed with Document AI" }
    : { tone: undefined, label: "Not parsed yet" };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Physio notes, gym charts and lab reports</h1>
        <p className="page-sub">
          Snap or upload a doctor&apos;s note, workout chart or lab PDF so your live spotter knows which joints to
          protect
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Capture and samples */}
        <div className="space-y-6 lg:col-span-5">
          <section className="card space-y-3 p-5">
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/*"
              className="hidden"
              onChange={(e) => handleFilePicked(e.target.files?.[0])}
            />

            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={coach.busy.scanning}
              className="btn btn-primary btn-lg w-full"
            >
              <Camera />
              {coach.busy.scanning ? "Reading document" : "Take a photo"}
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={coach.busy.scanning}
              className="w-full cursor-pointer rounded-lg border border-dashed border-line-strong p-5 text-center transition-colors duration-150 ease-ui hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Upload className="mx-auto text-ink-3" />
              <div className="mt-2 text-sm font-medium text-ink">Upload a PDF or image, up to 4 MB</div>
              <div className="mt-1 text-[13px] text-ink-3">
                Parsed with Sarvam Document AI. Raw files are never stored.
              </div>
            </button>
          </section>

          <section className="space-y-2">
            <h2 className="label px-1">Try a labelled Indian sample</h2>
            <div className="card divide-y divide-line overflow-hidden">
              {SAMPLE_CARDS.map((card) => (
                <button
                  key={card.type}
                  type="button"
                  onClick={() => void coach.scanDocument({ sampleType: card.type })}
                  disabled={coach.busy.scanning}
                  className="flex w-full cursor-pointer items-start justify-between gap-4 px-4 py-3 text-left transition-colors duration-150 ease-ui hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>
                    <span className="block text-sm font-medium text-ink">{card.title}</span>
                    <span className="mt-0.5 block text-[13px] text-ink-2">{card.subtitle}</span>
                  </span>
                  <span className="meta mt-0.5 shrink-0">{card.kind}</span>
                </button>
              ))}
            </div>
          </section>
        </div>

        {/* Open document and saved scans */}
        <div className="space-y-6 lg:col-span-7">
          {doc && docState ? (
            <section className="card space-y-5 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-[13px] text-ink-2">
                    <span className="dot" data-tone={docState.tone} />
                    {docState.label}
                  </div>
                  <h2 className="mt-1 text-xl font-medium text-ink">{doc.title}</h2>
                </div>

                {doc.extractedText && (
                  <button
                    type="button"
                    onClick={() => void onSyncNoteToProfile({ activePhysioNote: doc.extractedText.slice(0, 600) })}
                    className="btn btn-secondary"
                  >
                    Sync to my profile
                  </button>
                )}
              </div>

              {!doc.extractedText && doc.reason ? (
                <p className="well px-4 py-3 text-[13px] text-ink-2">{doc.reason}</p>
              ) : (
                <>
                  {doc.redFlags.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="label">Flagged constraints</h3>
                      <ul className="divide-y divide-line border-y border-line">
                        {doc.redFlags.map((flag, idx) => (
                          <li key={idx} className="flex items-start gap-2 py-2 text-sm text-ink">
                            <AlertCircle className="mt-0.5 text-bad" />
                            <span>{flag}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {doc.guidance.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="label">Recommended adjustments · {language.name}</h3>
                      <ul className="divide-y divide-line border-y border-line">
                        {doc.guidance.map((g, idx) => (
                          <li key={idx} className="native flex items-start gap-2 py-2 text-sm text-ink">
                            <Check className="mt-1 text-ok" />
                            <span>{g}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {doc.extractedText && (
                    <div className="space-y-2">
                      <h3 className="label">Extracted text</h3>
                      <div className="well max-h-40 overflow-y-auto px-4 py-3 text-[13px] text-ink-2">
                        {doc.extractedText}
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          ) : (
            <section className="card px-6 py-12 text-center">
              <FileText className="mx-auto text-ink-3" />
              <h2 className="section-title mt-3">No document open</h2>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-ink-2">
                Snap a photo of your physio prescription or pick a sample to extract safe movement constraints
              </p>
            </section>
          )}

          <section className="card p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="section-title">Saved scans</h2>
              <span className="meta">{coach.scans.length}</span>
            </div>
            {coach.scans.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-3">Live-parsed uploads are saved here, private to your account</p>
            ) : (
              <div className="mt-2 divide-y divide-line">
                {coach.scans.map((scan) => (
                  <div key={scan.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink">{scan.title}</div>
                      <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-2">{scan.extractedText}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteScan(scan.id)}
                      className="btn btn-ghost btn-sm btn-square shrink-0"
                      title="Delete scan"
                      aria-label="Delete scan"
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
