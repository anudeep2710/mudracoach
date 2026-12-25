"use client";

import React, { useRef, useState } from "react";
import { AlertCircle, Camera, Check, FileText, Trash2, Upload } from "lucide-react";
import type { UseCoachResult } from "@/hooks/useCoach";
import * as api from "@/lib/api";
import type { IndianLanguage } from "@/lib/languages";
import type { ProfilePatch, UserProfile } from "@/lib/types";

interface ChartWorkspaceProps {
  language: IndianLanguage;
  coach: UseCoachResult;
  activePhysioNote: string;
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

export default function ChartWorkspace({ language, coach, activePhysioNote, onSyncNoteToProfile }: ChartWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [docType, setDocType] = useState("physio_note");
  const [confirmation, setConfirmation] = useState<{ doc: UseCoachResult["document"]; originalNote: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setConfirmation(null);
    setSaveError(null);
    void coach.scanDocument({ file, docType, syncToProfile: false });
  };

  const handleDeleteScan = async (id: string) => {
    const res = await api.deleteScan(id);
    if (res.ok) {
      await coach.loadHistory();
    }
  };

  const doc = coach.document;
  const note = doc?.mode === "live" && doc.source === "upload" && doc.docType === "physio_note"
    ? doc.extractedText.slice(0, 2000)
    : "";
  const noteIsActive = Boolean(note && activePhysioNote === note);
  const confirming = Boolean(confirmation && confirmation.doc === doc && confirmation.originalNote === activePhysioNote);

  const applyNote = async () => {
    if (!note || !confirming || saving || coach.busy.scanning) return;
    setSaving(true);
    setSaveError(null);
    try {
      const result = await onSyncNoteToProfile({ activePhysioNote: note });
      if (result.ok) setConfirmation(null);
      else setSaveError(result.error);
    } finally {
      setSaving(false);
    }
  };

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
        <h1 className="page-title">Scan a training document</h1>
        <p className="page-sub">
          Upload a PDF or photo to read the text. You can review a physio note before saving it to your profile.
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Capture and samples */}
        <div className="space-y-6 lg:col-span-5">
          <section className="card space-y-3 p-5">
            <div className="space-y-1">
              <label htmlFor="scan-doc-type" className="label">Document type</label>
              <select
                id="scan-doc-type"
                className="field"
                value={docType}
                onChange={(e) => setDocType(e.target.value)}
                disabled={coach.busy.scanning || saving}
              >
                <option value="physio_note">Physio note</option>
                <option value="blood_report">Blood report</option>
                <option value="food_label">Food label</option>
              </select>
            </div>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={handleFilePicked}
            />
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,image/*"
              className="hidden"
              onChange={handleFilePicked}
            />

            <button
              type="button"
              onClick={() => cameraInputRef.current?.click()}
              disabled={coach.busy.scanning || saving}
              className="btn btn-primary btn-lg w-full"
            >
              <Camera />
              {coach.busy.scanning ? "Reading document" : "Take a photo"}
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={coach.busy.scanning || saving}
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
                  onClick={() => {
                    setConfirmation(null);
                    setSaveError(null);
                    void coach.scanDocument({ sampleType: card.type });
                  }}
                  disabled={coach.busy.scanning || saving}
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

                {noteIsActive && <p role="status" className="text-[13px] text-ok">Active in Spotter</p>}
                {note && !noteIsActive && !confirming && (
                  <button
                    type="button"
                    onClick={() => {
                      setSaveError(null);
                      setConfirmation({ doc, originalNote: activePhysioNote });
                    }}
                    disabled={coach.busy.scanning || saving}
                    className="btn btn-secondary"
                  >
                    Use in Spotter
                  </button>
                )}
              </div>

              {note && confirming && !noteIsActive && (
                <section aria-labelledby="spotter-note-confirmation" className="well space-y-3 p-4">
                  <h3 id="spotter-note-confirmation" className="label">
                    {activePhysioNote ? "Replace your active physio note?" : "Save as your active physio note?"}
                  </h3>
                  <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm text-ink-2">{note}</p>
                  {saveError && <p role="alert" className="text-sm text-bad">Could not save the note. {saveError}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setConfirmation(null)} disabled={saving} className="btn btn-secondary">
                      Cancel
                    </button>
                    <button type="button" onClick={() => void applyNote()} disabled={saving} className="btn btn-primary">
                      {saving ? "Saving..." : activePhysioNote ? "Replace note" : "Save note"}
                    </button>
                  </div>
                </section>
              )}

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
                Take a photo, upload a file or try a sample
              </p>
            </section>
          )}

          <section className="card p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="section-title">Saved scans</h2>
              <span className="meta">{coach.scans.length}</span>
            </div>
            {coach.scans.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-3">No saved scans yet</p>
            ) : (
              <div className="mt-2 divide-y divide-line">
                {coach.scans.map((scan) => (
                  <div key={scan.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-ink">{scan.title}</div>
                      <p className="meta mt-0.5">{scan.mode === "live" ? "Your upload" : "Sample"}</p>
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
