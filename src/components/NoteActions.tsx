"use client";

import React, { useMemo, useState } from "react";
import { Check, Plus } from "lucide-react";
import type { AuthActionResult } from "@/hooks/useAuth";
import type { LogEntry } from "@/hooks/useCoach";
import { sentenceCase } from "@/lib/format";
import { parseNote, type DetectedSet } from "@/lib/noteParser";
import type { ProfilePatch, UserProfile, WorkoutSession } from "@/lib/types";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

interface NoteActionsProps {
  entry: LogEntry;
  user: UserProfile;
  sessions: WorkoutSession[];
  onLog: (input: DetectedSet) => Promise<boolean>;
  onUpdateProfile: (patch: ProfilePatch) => Promise<AuthActionResult>;
}

/** True when these sets were already logged by hand after the note was written, here or on another device. */
function alreadyLogged(set: DetectedSet, entry: LogEntry, sessions: WorkoutSession[]): boolean {
  const since = Date.parse(entry.createdAt);
  const same = sessions.filter(
    (s) => s.source === "manual" && s.exercise === set.exercise && s.reps === set.reps && Date.parse(s.createdAt) >= since
  );
  return same.length >= set.sets;
}

/**
 * What a note says that can be saved with one tap: sets done, and joints that hurt. Read by fixed rules.
 * A set is saved under today's date, so it is offered only for notes written today. A sore joint is
 * offered for a week.
 */
export default function NoteActions({ entry, user, sessions, onLog, onUpdateProfile }: NoteActionsProps) {
  const [busy, setBusy] = useState(false);
  const found = useMemo(() => parseNote(entry.cleanText), [entry.cleanText]);

  const written = new Date(entry.createdAt);
  const sets = written.toDateString() === new Date().toDateString() ? found.sets : [];
  const flagged = new Set(user.injuryFlags.map((f) => f.toLowerCase()));
  const joints = Date.now() - written.getTime() < WEEK_MS ? found.soreJoints.filter((j) => !flagged.has(j.toLowerCase())) : [];
  if (sets.length + joints.length === 0) return null;

  const run = async (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 flex flex-wrap gap-2">
      {sets.map((set) => {
        const label = `${set.sets > 1 ? `${set.sets} x ` : ""}${set.reps} ${sentenceCase(set.exercise)}`;
        return alreadyLogged(set, entry, sessions) ? (
          <span key={label} className="inline-flex items-center gap-1 text-[13px] text-ink-2">
            <Check className="text-ok" />
            {label} logged
          </span>
        ) : (
          <button key={label} type="button" disabled={busy} onClick={() => void run(() => onLog(set))} className="btn btn-secondary btn-sm">
            <Plus />
            Log {label}
          </button>
        );
      })}
      {joints.map((joint) => (
        <button
          key={joint}
          type="button"
          disabled={busy}
          onClick={() => void run(() => onUpdateProfile({ injuryFlags: [...user.injuryFlags, joint] }))}
          className="btn btn-secondary btn-sm"
        >
          <Plus />
          Add {joint.toLowerCase()} to focus areas
        </button>
      ))}
    </div>
  );
}
