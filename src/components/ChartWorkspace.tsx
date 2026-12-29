"use client";

import React, { useEffect, useRef, useState, useMemo } from "react";
import { AlertCircle, Camera, Check, FileText, Trash2, Upload, X } from "lucide-react";
import FoodDashboard from "@/components/FoodDashboard";
import ReportDashboard from "@/components/ReportDashboard";
import TrendsBlock from "@/components/TrendsBlock";
import { buildTrends, earlierReadings } from "@/lib/trends";
import type { UseCoachResult } from "@/hooks/useCoach";
import * as api from "@/lib/api";
import { formatDate } from "@/lib/format";
import { getLanguageByCode, type IndianLanguage } from "@/lib/languages";
import type { ProfilePatch, UserProfile, UserQuota } from "@/lib/types";

interface ChartWorkspaceProps {
  language: IndianLanguage;
  quota: UserQuota | null;
  coach: UseCoachResult;
  /** The profile's injury flags, for holding back exercise steps that load a flagged joint. */
  injuryFlags?: readonly string[];
  activePhysioNote: string;
  /** A note is saved but cannot be read just now, so replacing it needs a clear warning. */
  noteUnreadable: boolean;
  onSyncNoteToProfile: (patch: ProfilePatch) => Promise<{ ok: true; user: UserProfile } | { ok: false; error: string }>;
}

const DOC_TYPES = [
  { value: "blood_report", label: "Blood report", hint: "Results are checked against their ranges, with food, exercise and health suggestions." },
  { value: "physio_note", label: "Physio note", hint: "You can review the note and use it to guide your Spotter cues." },
  { value: "food_label", label: "Food label", hint: "The text is read and saved. You can then look up the product to see its nutrition grade, sugars, salt and fat." },
] as const;

// Made-up documents for someone with nothing to upload. They go through the same steps as a file of the user's own.
const SAMPLE_DOCUMENTS = [
  { docType: "blood_report", label: "Try a sample blood report", path: "/samples/sample-blood-report.png" },
  { docType: "physio_note", label: "Try a sample physio note", path: "/samples/sample-physio-note.png" },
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

export default function ChartWorkspace({
  language,
  quota,
  coach,
  activePhysioNote,
  noteUnreadable,
  onSyncNoteToProfile,
  injuryFlags,
}: ChartWorkspaceProps) {
  const aiCallsLeft = quota
    ? Math.max(
        0,
        quota.limitLifetime !== null
          ? Math.min(quota.limitToday - quota.usedToday, quota.limitLifetime - quota.usedLifetime)
          : quota.limitToday - quota.usedToday
      )
    : null;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const [docType, setDocType] = useState<string>("blood_report");
  const [confirmation, setConfirmation] = useState<{ doc: UseCoachResult["document"]; originalNote: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<string>("all");

  // A picked file waits here until the user has checked it and pressed Submit. Nothing is sent before that.
  const [picked, setPicked] = useState<{ file: File; url: string } | null>(null);
  const pickedProblem = picked ? fileProblem(picked.file) : null;

  useEffect(() => {
    if (!picked) return;
    return () => URL.revokeObjectURL(picked.url);
  }, [picked]);

  // A sample that is still loading is dropped when the user chooses or submits a file meanwhile.
  const sampleRequest = useRef(0);
  const [loadingSample, setLoadingSample] = useState(false);
  const [sampleError, setSampleError] = useState(false);
  const cancelSample = () => {
    sampleRequest.current++;
    setLoadingSample(false);
    setSampleError(false);
  };
  useEffect(
    () => () => {
      sampleRequest.current++;
    },
    []
  );

  const pickFile = (file: File) => {
    cancelSample();
    setPicked({ file, url: URL.createObjectURL(file) });
  };

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    pickFile(file);
  };

  const pickSample = async (sample: (typeof SAMPLE_DOCUMENTS)[number]) => {
    const request = ++sampleRequest.current;
    setLoadingSample(true);
    setSampleError(false);
    try {
      const res = await fetch(sample.path);
      if (!res.ok) throw new Error("sample not found");
      const blob = await res.blob();
      if (request !== sampleRequest.current) return;
      setDocType(sample.docType);
      pickFile(new File([blob], sample.path.split("/").pop() ?? "sample.png", { type: "image/png" }));
    } catch {
      if (request !== sampleRequest.current) return;
      setLoadingSample(false);
      setSampleError(true);
    }
  };

  // The file's card stays while it is being read. It goes once the document opens, and stays if the read
  // failed, so the same file can be tried again.
  const reading = coach.busy.scanning;
  const sentFrom = useRef<{ doc: UseCoachResult["document"] } | null>(null);
  useEffect(() => {
    if (reading || !sentFrom.current) return;
    if (coach.document && coach.document !== sentFrom.current.doc) setPicked(null);
    sentFrom.current = null;
  }, [reading, coach.document]);
  const readingLine = `Reading your ${docType === "physio_note" ? "note" : docType === "food_label" ? "label" : "report"}. About 20 seconds.`;

  const submitPicked = () => {
    if (!picked || pickedProblem || coach.busy.scanning || saving) return;
    const { file } = picked;
    cancelSample();
    sentFrom.current = { doc: coach.document };
    setConfirmation(null);
    setSaveError(null);
    void coach.scanDocument({ file, docType, syncToProfile: false });
  };

  const handleDeleteScan = async (id: string) => {
    setDeletingId(id);
    setDeleteError(null);
    try {
      const res = await api.deleteScan(id);
      if (res.ok) {
        setConfirmDeleteId(null);
        coach.closeScan(id);
        await coach.loadHistory();
      } else {
        setDeleteError("Could not delete this scan. Try again.");
      }
    } finally {
      setDeletingId(null);
    }
  };

  const shownScans = useMemo(() => {
    const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return coach.scans.filter((scan) => {
      if (typeFilter !== "all" && scan.docType !== typeFilter) return false;
      const text = `${scan.title} ${scan.redFlags.join(" ")} ${scan.extractedText}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [coach.scans, search, typeFilter]);

  const doc = coach.document;
  // The same test across the saved reports, so an open result can be shown against earlier ones.
  const trends = useMemo(() => buildTrends(coach.scans), [coach.scans]);
  const hasDoc = Boolean(doc);
  // Block applying detected lab reports (even if insights failed or are still loading) as a physio note.
  const note =
    doc?.mode === "live" &&
    doc.source === "upload" &&
    doc.docType === "physio_note" &&
    !doc.detectedLabReport &&
    doc.insightsState === "none"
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

  const reportTop = useRef<HTMLDivElement>(null);
  const openSaved = (scan: (typeof coach.scans)[number]) => {
    setConfirmation(null);
    setSaveError(null);
    coach.openScan(scan);
    // The list sits below the report, so bring the opened report into view while honoring reduced motion.
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() => reportTop.current?.scrollIntoView({ block: "start", behavior: reduced ? "auto" : "smooth" }));
  };

  const docState = !doc
    ? null
    : doc.savedAt
    ? { tone: "ok", label: `Saved scan · ${formatDate(doc.savedAt)}` }
    : doc.parsed
    ? { tone: "ok", label: "Read just now" }
    : { tone: undefined, label: "Not read yet" };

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
          <section data-tour="scan-card" className={hasDoc ? "card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-center" : "card space-y-3 p-5"}>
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
                  {reading ? readingLine : "Scan another document. Up to 4 MB. Nothing is read until you press Read this document."}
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
                  {reading ? "" : "Nothing is sent until you press Read this document. "}Files are sent to Sarvam AI for reading; extracted text is saved to your account.
                </div>
              </button>
            )}

            <div className="w-full space-y-2">
              <p className="text-[13px] text-ink-2">No document with you? Use a sample of a made-up person.</p>
              <div className="flex flex-wrap gap-2">
                {SAMPLE_DOCUMENTS.map((sample) => (
                  <button
                    key={sample.docType}
                    type="button"
                    onClick={() => void pickSample(sample)}
                    disabled={loadingSample || coach.busy.scanning || saving}
                    className="btn btn-secondary btn-sm"
                  >
                    <FileText />
                    {sample.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink-3">
                Reading a sample uses your AI calls and is saved to your scans, like any other document.
              </p>
              {sampleError && (
                <p role="alert" className="text-[13px] text-bad">
                  Could not load the sample. Try again.
                </p>
              )}
            </div>
          </section>

          {picked && (
            <section className={`card space-y-4 p-5 ${hasDoc ? "lg:max-w-xl" : ""}`} aria-label="File to submit">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="label">{reading ? "Your file" : "Check your file"}</h2>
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
                  <div className="seg flex w-full flex-wrap" role="group" aria-labelledby="scan-doc-type-label">
                    {DOC_TYPES.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        aria-pressed={docType === t.value}
                        onClick={() => setDocType(t.value)}
                        disabled={coach.busy.scanning || saving}
                        className="flex-auto whitespace-nowrap"
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[13px] text-ink-2">{DOC_TYPES.find((t) => t.value === docType)?.hint}</p>
                </div>
              )}

              {reading && (
                <p role="status" className="well px-4 py-3 text-sm font-medium text-ink">
                  {readingLine}
                </p>
              )}

              <p className="text-xs text-ink-3">
                Files are sent to Sarvam AI for reading; extracted text and checked results are saved to your account.{" "}
                {docType === "blood_report" ? "Up to 3 AI calls." : "Uses 1 AI call."}
                {aiCallsLeft !== null && aiCallsLeft <= 3 ? ` ${aiCallsLeft} left right now.` : ""}
              </p>

              <button
                type="button"
                onClick={submitPicked}
                disabled={Boolean(pickedProblem) || coach.busy.scanning || saving}
                className="btn btn-primary btn-lg w-full"
              >
                <Check />
                {reading ? "Reading" : "Read this document"}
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
                    {activePhysioNote || noteUnreadable ? "Replace your active physio note?" : "Save as your active physio note?"}
                  </h3>
                  {noteUnreadable && (
                    <p className="text-sm text-bad">You already have a saved note, but it cannot be read right now. Replacing it removes it for good.</p>
                  )}
                  <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm text-ink-2">{note}</p>
                  {saveError && <p role="alert" className="text-sm text-bad">Could not save the note. {saveError}</p>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setConfirmation(null)} disabled={saving} className="btn btn-secondary">
                      Cancel
                    </button>
                    <button type="button" onClick={() => void applyNote()} disabled={saving} className="btn btn-primary">
                      {saving ? "Saving…" : activePhysioNote || noteUnreadable ? "Replace note" : "Save note"}
                    </button>
                  </div>
                </section>
              )}

              {!doc.extractedText && doc.reason && !doc.insights ? (
                <p className="well px-4 py-3 text-[13px] text-ink-2">{doc.reason}</p>
              ) : (
                <>
                  {!doc.extractedText && doc.reason && <p className="well px-4 py-3 text-[13px] text-ink-2">{doc.reason}</p>}

                  {doc.redFlags.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="label">Things to be careful with</h3>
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
                      <h3 className="label">What to adjust · {language.name}</h3>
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
                      key={doc.scanId ?? doc.title}
                      state={doc.insightsState}
                      insights={doc.insights}
                      note={doc.insightsNote}
                      languageCode={doc.languageCode || language.code}
                      languageName={getLanguageByCode(doc.languageCode || language.code).name}
                      partial={Boolean(doc.savedAt && doc.insightsNote)}
                      earlierFor={(r) => earlierReadings(trends, r, { scanId: doc.scanId, at: doc.savedAt })}
                      injuryFlags={injuryFlags}
                    />
                  )}

                  {doc.docType === "food_label" && doc.extractedText && (
                    <FoodDashboard
                      key={`${doc.savedAt ?? "new"}|${doc.title}|${doc.extractedText.length}`}
                      scanId={doc.scanId}
                      text={doc.extractedText}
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

              {doc.parsed && doc.extractedText && doc.insightsState !== "ready" && (
                <p className="text-[13px] text-ink-3">Read by Sarvam Document AI.</p>
              )}
            </section>
          ) : (
            <section className="card px-6 py-12 text-center">
              <FileText className="mx-auto text-ink-3" />
              <h2 className="section-title mt-3">{reading ? readingLine : "No document open"}</h2>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-ink-2">
                {reading ? "Keep this page open. The result will show here." : "Take a photo or upload a file"}
              </p>
            </section>
          )}

          <TrendsBlock trends={trends} />

          <section className="card p-5">
            <div className="flex items-baseline justify-between">
              <h2 className="section-title">Saved scans</h2>
              <span className="meta">
                {shownScans.length === coach.scans.length ? coach.scans.length : `${shownScans.length} of ${coach.scans.length}`}
              </span>
            </div>
            {coach.scans.length > 0 && (
              <p className="mt-1 text-[13px] text-ink-2">Open a scan to see its results again. Nothing is uploaded or read again.</p>
            )}
            {coach.scans.length > 0 && (
              <div className="mt-3 space-y-3">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search saved scans"
                  aria-label="Search saved scans"
                  className="field"
                />
                <div className="flex flex-wrap gap-2" role="group" aria-label="Type of scan">
                  {[{ value: "all", label: "All" }, ...DOC_TYPES].map((t) => (
                    <button key={t.value} type="button" aria-pressed={typeFilter === t.value} onClick={() => setTypeFilter(t.value)} className="chip">
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {deleteError && (
              <p role="alert" className="mt-2 text-[13px] text-bad">
                {deleteError}
              </p>
            )}
            {coach.scans.length === 0 ? (
              <p className="mt-2 text-[13px] text-ink-3">No saved scans yet</p>
            ) : shownScans.length === 0 ? (
              <p className="mt-3 text-[13px] text-ink-3">No saved scan matches. Try another word or type.</p>
            ) : (
              <div className="mt-2 divide-y divide-line">
                {shownScans.map((scan) => {
                  const isOpen = doc?.scanId === scan.id;
                  return (
                  <div key={scan.id} className="flex items-center justify-between gap-3 py-3">
                    <button
                      type="button"
                      disabled={coach.busy.scanning}
                      onClick={() => openSaved(scan)}
                      aria-current={isOpen ? "true" : undefined}
                      title="Open this scan"
                      className="group -mx-2 flex min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-ink">{scan.title}</span>
                        <span className="mt-0.5 block text-[13px] text-ink-2">
                          {DOC_TYPES.find((t) => t.value === scan.docType)?.label ?? "Document"}
                          {scan.mode !== "live" && " · Preview"}
                          {" · "}
                          {formatDate(scan.createdAt)}
                          {scan.redFlags.length > 0 &&
                            ` · ${scan.redFlags.length} ${scan.insights || scan.docType === "blood_report" ? "outside range" : "flagged"}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-[13px] font-medium text-ink-2 group-hover:text-ink">
                        {isOpen ? "Showing" : "Open"}
                      </span>
                    </button>
                    {confirmDeleteId === scan.id ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteScan(scan.id)}
                          disabled={deletingId === scan.id}
                          className="btn btn-primary btn-sm"
                        >
                          {deletingId === scan.id ? "Deleting…" : "Delete"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          disabled={deletingId === scan.id}
                          className="btn btn-ghost btn-sm"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(scan.id)}
                        className="btn btn-ghost btn-sm btn-square shrink-0"
                        title="Delete scan"
                        aria-label="Delete scan"
                      >
                        <Trash2 />
                      </button>
                    )}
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
