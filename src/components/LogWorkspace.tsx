"use client";

import React, { useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import type { UseCoachResult } from "@/hooks/useCoach";
import * as api from "@/lib/api";
import { formatWhen } from "@/lib/format";
import { getLanguageByCode, type IndianLanguage } from "@/lib/languages";

interface LogWorkspaceProps {
  language: IndianLanguage;
  coach: UseCoachResult;
}

export default function LogWorkspace({ language, coach }: LogWorkspaceProps) {
  const [recording, setRecording] = useState(false);
  const [micError, setMicError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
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

  const toggleDictate = async () => {
    if (recording) {
      recorderRef.current?.stop();
      setRecording(false);
      return;
    }

    setMicError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        const mime = recorder.mimeType || "audio/webm";
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size > 0) void coach.dictateLog(blob);
      };

      recorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setMicError("Mic access is off. Allow microphone access in your browser to record a voice note.");
    }
  };

  const handleDeleteLog = async (id: string) => {
    const res = await api.deleteLog(id);
    if (res.ok) await coach.loadHistory();
  };

  const handleDeleteSession = async (id: string) => {
    const res = await api.deleteSession(id);
    if (res.ok) await coach.loadHistory();
  };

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
        <h1 className="page-title">Set log and voice journal</h1>
        <p className="page-sub">
          Dictate your sets, soreness or post-workout meals hands-free in {language.name} or Hinglish
        </p>
      </div>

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
            <h2 className="section-title">Record a note</h2>
            <p className="text-[13px] text-ink-2">
              Talk through your sets, soreness or post-workout meals. Sarvam Dictate cleans up fillers and saves to your
              private history.
            </p>
          </div>

          <button
            type="button"
            onClick={toggleDictate}
            disabled={coach.busy.dictating}
            data-live={recording}
            className="btn btn-primary btn-lg w-full shrink-0 sm:w-auto"
          >
            {recording ? <Square /> : <Mic />}
            <span>{recording ? "Stop and save note" : coach.busy.dictating ? "Cleaning speech" : "Record a note"}</span>
            {recording && <span className="dot" data-live="true" />}
          </button>
        </div>
        {micError && (
          <p role="alert" className="text-[13px] text-ink-2">
            {micError}
          </p>
        )}
      </section>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="card p-5 lg:col-span-7">
          <div className="flex items-baseline justify-between">
            <h2 className="section-title">Voice notes</h2>
            <span className="meta">{coach.logs.length}</span>
          </div>
          {coach.logs.length === 0 ? (
            <p className="mt-2 text-[13px] text-ink-3">
              No voice entries yet. Use Dictate above to log sets, soreness or recovery meals.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-line">
              {coach.logs.map((entry) => (
                <div key={entry.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="native text-sm text-ink">{entry.cleanText}</p>
                    <div className="meta mt-1">
                      {formatWhen(entry.createdAt)} · {getLanguageByCode(entry.languageCode).name}
                    </div>
                  </div>
                  {entry.saved && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteLog(entry.id)}
                      className="btn btn-ghost btn-sm btn-square shrink-0"
                      title="Delete entry"
                      aria-label="Delete entry"
                    >
                      <Trash2 />
                    </button>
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
              Complete a live set on the Spotter tab and choose Finish and log set to track it here.
            </p>
          ) : (
            <div className="mt-2 divide-y divide-line">
              {coach.sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-sm font-medium text-ink">{s.exercise}</span>
                      <span className="figure shrink-0 text-sm text-ink">{s.reps} reps</span>
                    </div>
                    <div className="meta mt-1 truncate">
                      {s.formScore !== null ? `Form ${Math.round(s.formScore)}% · ` : ""}
                      {s.swappedExercise ? `Swap ${s.swappedExercise} · ` : ""}
                      {formatWhen(s.createdAt)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteSession(s.id)}
                    className="btn btn-ghost btn-sm btn-square shrink-0"
                    title="Delete set"
                    aria-label="Delete set"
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
  );
}
