"use client";

import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, Camera, Check, FileText, Trash2, Upload, X } from "lucide-react";
import ReportDashboard from "@/components/ReportDashboard";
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

const DOC_TYPES = [
  { value: "blood_report", label: "Blood report", hint: "Results are checked against their ranges, with food, exercise and health suggestions." },
  { value: "physio_note", label: "Physio note", hint: "You can review the note and use it to guide your Spotter cues." },
  { value: "food_label", label: "Food label", hint: "The text is read and saved so your coach can refer to it." },
] as const;

const ACCEPTED_TYPES = new Set(["application/pdf", "image/png", "image/jpeg", "image/webp"]);

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Why a picked file cannot be read, or null when it can. Mirrors the checks on the document route. */
function fileProblem(file: File): string | null {
  if (!ACCEPTED_TYPES.has(file.type)) return "This file type cannot be read. Choose a PDF, PNG, JPEG or WebP file.";
  if (file.size > api.MAX_UPLOAD_BYTES) return "This file is larger than 4 MB. Choose a smaller file.";
  if (file.size === 0) return "This file is empty.";
  return null;
}

export default function ChartWorkspace({ language, coach, activePhysioNote, onSyncNoteToProfile }: ChartWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [docType, setDocType] = useState<string>("blood_report");
  const [confirmation, setConfirmation] = useState<{ doc: UseCoachResult["document"]; originalNote: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // A picked file waits here until the user has checked it and pressed Submit. Nothing is sent before that.
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const pickedProblem = picked ? fileProblem(picked.file) : null;

  useEffect(() => {
    if (!picked) return;
    return () => URL.revokeObjectURL(picked.url);
  }, [picked]);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPicked({ file, url: URL.createObjectURL(file) });
  };

  const submitPicked = () => {
    if (!picked || pickedProblem || coach.busy.scanning || saving) return;
    const { file } = picked;
    setPicked(null);
    setConfirmation(null);
    setSaveError(null);
    void coach.scanDocument({ file, docType, syncToProfile: false });
  };

  const handleDeleteScan = async (id: string) => {
    const res = await api.deleteScan(id);
    if (res.ok) {
      coach.closeScan(id);
      await coach.loadHistory();
    }
  };

  const doc = coach.document;
  const hasDoc = Boolean(doc);
  // A document whose lab results were read is a report, not a physio note, whatever type was chosen.
  const note = doc?.mode === "live" && doc.source === "upload" && doc.docType === "physio_note" && doc.insightsState !== "ready"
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

  const savedOn = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const reportTop = useRef<HTMLDivElement>(null);
  const openSaved = (scan: (typeof coach.scans)[number]) => {
    setConfirmation(null);
    setSaveError(null);
    coach.openScan(scan);
    // The list sits below the report, so bring the opened report into view.
    requestAnimationFrame(() => reportTop.current?.scrollIntoView({ block: "start", behavior: "smooth" }));
  };

  const docState = !doc
    ? null
    : doc.savedAt
    ? { tone: "ok", label: `Saved scan · ${savedOn(doc.savedAt)}` }
    : doc.parsed
    ? { tone: "ok", label: "Parsed with Document AI" }
    : { tone: undefined, label: "Not parsed yet" };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Scan a health document</h1>
        <p className="page-sub">
Upload a PDF or photo. A blood report gets its results checked, with exercise and health suggestions. A physio
          note can be reviewed before it is saved to your profile.
        </p>
      </div>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Capture. With no document open it is the left column; once a report is open it becomes a slim
            bar on top, so the report gets the full width. */}
        <div className={hasDoc ? "space-y-6 lg:col-span-12" : "space-y-6 lg:col-span-5"}>
          <section className={hasDoc ? "card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center" : "card space-y-3 p-5"}>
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
              className={hasDoc ? "btn btn-primary" : "btn btn-primary btn-lg w-full"}
            >
              <Camera />
              {coach.busy.scanning ? "Reading document" : picked ? "Take a different photo" : "Take a photo"}
            </button>

            {hasDoc ? (
              <>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={coach.busy.scanning || saving}
                  className="btn btn-secondary"
                >
                  <Upload />
                  {picked ? "Choose a different file" : "Upload a PDF or image"}
                </button>
                <p className="text-[13px] text-ink-3 sm:ml-auto">
                  Scan another document. Up to 4 MB. Nothing is read until you press Submit.
                </p>
              </>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={coach.busy.scanning || saving}
                className="w-full cursor-pointer rounded-lg border border-dashed border-line-strong p-5 text-center transition-colors duration-150 ease-ui hover:bg-raised disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Upload className="mx-auto text-ink-3" />
                <div className="mt-2 text-sm font-medium text-ink">
                  {picked ? "Choose a different file" : "Upload a PDF or image, up to 4 MB"}
                </div>
                <div className="mt-1 text-[13px] text-ink-3">
                  Nothing is read until you press Submit. Raw files are never stored.
                </div>
              </button>
            )}
          </section>

          {picked && (
            <section className={`card space-y-4 p-5 ${hasDoc ? "lg:max-w-xl" : ""}`} aria-label="File to submit">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="label">Check your file</h2>
                  <p className="mt-1 break-words text-sm font-medium text-ink">{picked.file.name || "Photo"}</p>
                  <p className="meta mt-0.5">
                    {picked.file.type === "application/pdf" ? "PDF" : picked.file.type.startsWith("image/") ? "Image" : "File"} · {formatSize(picked.file.size)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPicked(null)}
                  disabled={coach.busy.scanning}
                  className="btn btn-ghost btn-sm shrink-0"
                  aria-label="Remove this file"
                >
                  <X />
                  Remove
                </button>
              </div>

              {picked.file.type.startsWith("image/") ? (
                // eslint-disable-next-line @next/next/no-img-element -- a local preview of the user's own file
                <img
                  src={picked.url}
                  alt="Preview of the file you chose"
                  className="max-h-72 w-full rounded-lg border border-line bg-raised object-contain"
                />
              ) : picked.file.type === "application/pdf" ? (
                <a href={picked.url} target="_blank" rel="noopener noreferrer" className="btn btn-secondary btn-sm">
                  <FileText />
                  Open the PDF to check it
                </a>
              ) : null}

              {pickedProblem ? (
                <p role="alert" className="flex items-start gap-2 text-[13px] text-bad">
                  <AlertCircle className="mt-0.5 shrink-0" />
                  {pickedProblem}
                </p>
              ) : (
                <div className="space-y-1.5">
                  <span id="scan-doc-type-label" className="label">What is this document?</span>
                  <div className="seg w-full" role="group" aria-labelledby="scan-doc-type-label">
                    {DOC_TYPES.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        aria-pressed={docType === t.value}
                        onClick={() => setDocType(t.value)}
                        disabled={coach.busy.scanning || saving}
                        className="flex-1"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[13px] text-ink-2">{DOC_TYPES.find((t) => t.value === docType)?.hint}</p>
                </div>
              )}

              <button
                type="button"
                onClick={submitPicked}
                disabled={Boolean(pickedProblem) || coach.busy.scanning || saving}
                className="btn btn-primary btn-lg w-full"
              >
                <Check />
                Submit
              </button>
            </section>
          )}

        </div>

        {/* Open document and saved scans */}
        <div ref={reportTop} className={`scroll-mt-6 ${hasDoc ? "space-y-6 lg:col-span-12" : "space-y-6 lg:col-span-7"}`}>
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

                  {doc.insightsState !== "none" && (
                    <ReportDashboard
                      state={doc.insightsState}
                      insights={doc.insights}
                      note={doc.insightsNote}
                      languageName={language.name}
                      partial={Boolean(doc.savedAt && doc.insightsNote)}
                    />
                  )}

                  {doc.extractedText &&
                    (doc.insightsState === "ready" ? (
                      <details>
                        <summary className="cursor-pointer text-sm font-medium text-ink">Text read from the document</summary>
                        <div className="well mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap px-4 py-3 text-[13px] text-ink-2">
                          {doc.extractedText}
                        </div>
                      </details>
                    ) : (
                      <div className="space-y-2">
                        <h3 className="label">Extracted text</h3>
                        <div className="well max-h-40 overflow-y-auto px-4 py-3 text-[13px] text-ink-2">
                          {doc.extractedText}
                        </div>
                      </div>
                    ))}
                </>
              )}
            </section>
          ) : (
            <section className="card px-6 py-12 text-center">
              <FileText className="mx-auto text-ink-3" />
              <h2 className="section-title mt-3">No document open</h2>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-ink-2">
                Take a photo or upload a file
              </p>
            </section>
          )}

          <section className="card p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="section-title">Saved scans</h2>
              <span className="meta">{coach.scans.length}</span>
            </div>
            {coach.scans.length > 0 && (
              <p className="mt-1 text-[13px] text-ink-2">Open a scan to see its results again. Nothing is uploaded or read again.</p>
            )}
            {coach.scans.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-3">No saved scans yet</p>
            ) : (
              <div className="mt-2 divide-y divide-line">
                {coach.scans.map((scan) => {
                  const isOpen = doc?.scanId === scan.id;
                  return (
                  <div key={scan.id} className="flex items-center justify-between gap-3 py-3">
                    <button
                      type="button"
                      onClick={() => openSaved(scan)}
                      aria-current={isOpen ? "true" : undefined}
                      title="Open this scan"
                      className="group -mx-2 flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-ink">{scan.title}</span>
                        <span className="mt-0.5 block text-[13px] text-ink-2">
                          {DOC_TYPES.find((t) => t.value === scan.docType)?.label ?? "Document"}
                          {scan.mode !== "live" && " · Sample"}
                          {" · "}
                          {savedOn(scan.createdAt)}
                          {scan.redFlags.length > 0 &&
                            ` · ${scan.redFlags.length} ${scan.insights || scan.docType === "blood_report" ? "outside range" : "flagged"}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] font-medium text-ink-2 group-hover:text-ink">
                        {isOpen ? "Open now" : "Open"}
                      </span>
                    </button>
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
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
