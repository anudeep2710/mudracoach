"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Mic, Square, Trash2, TrendingUp } from "lucide-react";
import WeekCard from "@/components/WeekCard";
import { MAX_NOTE_CHARS, type UseCoachResult } from "@/hooks/useCoach";
import * as api from "@/lib/api";
import { formatWhen } from "@/lib/format";
import { formTrendLine, formTrends } from "@/lib/formTrend";
import { getLanguageByCode, type IndianLanguage } from "@/lib/languages";

interface LogWorkspaceProps {
  language: IndianLanguage;
  coach: UseCoachResult;
}

export default function LogWorkspace({ language, coach }: LogWorkspaceProps) {
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ kind: "log" | "session"; id: string } | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const shouldSubmitRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      shouldSubmitRef.current = false;
      chunksRef.current = [];
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    };
  }, []);

  const discardRecording = () => {
    shouldSubmitRef.current = false;
    chunksRef.current = [];
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    setRecording(false);
  };

  const toggleDictate = async () => {
    if (recording) {
      shouldSubmitRef.current = true;
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      shouldSubmitRef.current = false;

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const submit = shouldSubmitRef.current && mountedRef.current;
        shouldSubmitRef.current = false;
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        chunksRef.current = [];
        if (submit && blob.size > 0) void coach.dictateLog(blob);
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      if (mountedRef.current) {
        setMicError("Mic access is off. Allow microphone access in your browser to record a voice note.");
      }
    }
  };

  const handleDeleteLog = async (id: string) => {
    setDeletingId(id);
    setDeleteError(null);
    try {
      const res = await api.deleteLog(id);
      if (res.ok) {
        setConfirmDelete(null);
        await coach.loadHistory();
      } else {
        setDeleteError("Could not delete this note. Try again.");
      }
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteSession = async (id: string) => {
    setDeletingId(id);
    setDeleteError(null);
    try {
      const res = await api.deleteSession(id);
      if (res.ok) {
        setConfirmDelete(null);
        await coach.loadHistory();
      } else {
        setDeleteError("Could not delete this set. Try again.");
      }
    } finally {
      setDeletingId(null);
    }
  };

  const saveTypedNote = async (event: React.FormEvent) => {
    event.preventDefault();
    if (savingNote || !noteText.trim()) return;
    setSavingNote(true);
    try {
      const saved = await coach.addNote(noteText);
      if (saved && mountedRef.current) setNoteText("");
    } finally {
      if (mountedRef.current) setSavingNote(false);
    }
  };

  // How each movement's form score has moved over its last few saved sets.
  const trends = useMemo(() => formTrends(coach.sessions), [coach.sessions]);

  const totalReps = coach.stats?.totalReps ?? 0;
  const totalSessions = coach.stats?.totalSessions ?? coach.sessions.length;
  const avgForm = coach.stats?.avgFormScore ?? null;

  const stats = [
    { label: "Total reps", value: String(totalReps) },
    { label: "Logged sets", value: String(totalSessions) },
    { label: "Average form", value: avgForm !== null ? `${Math.round(avgForm)}%` : "—" },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="page-title">Training log</h1>
        <p className="page-sub">
          Record how the session went, in {language.name} or Hinglish
        </p>
      </div>

      {/* This week first: what the user did since Monday, from their saved sets. */}
      <WeekCard sessions={coach.sessions} />

      {/* Stat cards are numbers: a label and a figure */}
      <dl className="grid grid-cols-3 gap-3">
        {stats.map((s) => (
          <div key={s.label} className="card p-4">
            <dt className="text-[13px] text-ink-2">{s.label}</dt>
            <dd className="figure mt-2 text-[28px] leading-none text-ink sm:text-[32px]">{s.value}</dd>
          </div>
        ))}
      </dl>

      <section className="card space-y-3 p-5">
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h2 className="section-title">Add a note</h2>
            <p className="text-[13px] text-ink-2">
              Talk through your sets, soreness or post-workout meals and we tidy the transcript, or type the note below.
            </p>
          </div>

          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <button
              type="button"
              onClick={toggleDictate}
              disabled={coach.busy.dictating}
              data-live={recording}
              className="btn btn-primary btn-lg flex-1 shrink-0 sm:flex-none"
            >
              {recording ? <Square /> : <Mic />}
              <span>{recording ? "Stop and save note" : coach.busy.dictating ? "Transcribing note" : "Record a note"}</span>
              {recording && <span className="dot" data-live="true" />}
            </button>
            {recording && (
              <button type="button" onClick={discardRecording} className="btn btn-secondary btn-lg">
                Discard
              </button>
            )}
          </div>
        </div>
        {micError && (
          <p role="alert" className="text-[13px] text-ink-2">
            {micError}
          </p>
        )}
        {/* Typing works where a microphone does not: a loud gym, a shared room. Saved as written, no AI call. */}
        <form onSubmit={saveTypedNote} className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-end">
          <label className="min-w-0 flex-1">
            <span className="text-[13px] text-ink-2">Type a note</span>
            <textarea
              className="field native mt-1"
              rows={2}
              maxLength={MAX_NOTE_CHARS}
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              placeholder="3 sets of 12 squats. Right knee felt stiff on the last set."
            />
          </label>
          <button type="submit" disabled={savingNote || !noteText.trim()} className="btn btn-secondary btn-lg shrink-0">
            {savingNote ? "Saving note" : "Save note"}
          </button>
        </form>
        {deleteError && (
          <p role="alert" className="text-[13px] text-bad">
            {deleteError}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="card p-5 lg:col-span-7">
          <div className="flex items-baseline justify-between">
            <h2 className="section-title">Notes</h2>
            <span className="meta">{coach.logs.length}</span>
          </div>
          {coach.logs.length === 0 ? (
            <p className="mt-2 text-[13px] text-ink-3">
              No notes yet. Record or type one above to log sets, soreness or recovery meals.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-line">
              {coach.logs.map((entry) => (
                <div key={entry.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="native text-sm text-ink">{entry.cleanText}</p>
                    <div className="meta mt-1">
                      {formatWhen(entry.createdAt)} · {entry.typed ? "Typed" : getLanguageByCode(entry.languageCode).name}
                    </div>
                  </div>
                  {entry.saved && (
                    confirmDelete?.kind === "log" && confirmDelete.id === entry.id ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleDeleteLog(entry.id)}
                          disabled={deletingId === entry.id}
                          className="btn btn-primary btn-sm"
                        >
                          {deletingId === entry.id ? "Deleting…" : "Delete"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(null)}
                          disabled={deletingId === entry.id}
                          className="btn btn-ghost btn-sm"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete({ kind: "log", id: entry.id })}
                        className="btn btn-ghost btn-sm btn-square shrink-0"
                        title="Delete entry"
                        aria-label="Delete entry"
                      >
                        <Trash2 />
                      </button>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="card p-5 lg:col-span-5">
          <div className="flex items-baseline justify-between">
            <h2 className="section-title">Logged sets</h2>
            <span className="meta">{coach.sessions.length}</span>
          </div>
          {coach.sessions.length === 0 ? (
            <p className="mt-2 text-[13px] text-ink-3">
              Open Spotter, start the camera, then tap Save set to track it here.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-line">
              {trends.length > 0 && (
                <ul className="space-y-1 pb-3" aria-label="Form over your recent sets">
                  {trends.map((t) => (
                    <li key={t.exercise} className="flex items-start gap-2 text-[13px] text-ink-2">
                      <TrendingUp className="mt-0.5 shrink-0 text-ink-3" />
                      <span>{formTrendLine(t)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {coach.sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-sm font-medium text-ink">{s.exercise}</span>
                      <span className="figure shrink-0 text-sm text-ink">{s.reps} reps</span>
                    </div>
                    {/* Wraps instead of cutting off, so the date is never lost on a narrow screen. */}
                    <div className="meta mt-1">
                      {s.formScore !== null ? `Form ${Math.round(s.formScore)}% · ` : ""}
                      {s.avgKneeAngle !== null ? `Knee ${Math.round(s.avgKneeAngle)}° · ` : ""}
                      {s.avgBackAngle !== null ? `Back ${Math.round(s.avgBackAngle)}° · ` : ""}
                      {s.swappedExercise ? `Swap ${s.swappedExercise} · ` : ""}
                      {formatWhen(s.createdAt)}
                    </div>
                  </div>
                  {confirmDelete?.kind === "session" && confirmDelete.id === s.id ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleDeleteSession(s.id)}
                        disabled={deletingId === s.id}
                        className="btn btn-primary btn-sm"
                      >
                        {deletingId === s.id ? "Deleting…" : "Delete"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(null)}
                        disabled={deletingId === s.id}
                        className="btn btn-ghost btn-sm"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDelete({ kind: "session", id: s.id })}
                      className="btn btn-ghost btn-sm btn-square shrink-0"
                      title="Delete set"
                      aria-label="Delete set"
                    >
                      <Trash2 />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
