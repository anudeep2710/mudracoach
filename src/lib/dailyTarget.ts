// A daily sets and reps goal worked out from the profile, and how far today's saved sets have got.
// Plain arithmetic, no AI. "Today" is the day on the user's own device, the same as lib/weekStats.ts.

export interface DailyTarget {
  sets: number;
  /** Reps for the whole day, not per set. */
  reps: number;
  /** True when the user set at least one of the two numbers themselves. */
  custom: boolean;
}

export interface TargetProfile {
  experienceLevel: string;
  fitnessGoal: string;
  dailyTargetSets?: number | null;
  dailyTargetReps?: number | null;
}

export const TARGET_SETS_RANGE = { min: 1, max: 30 } as const;
export const TARGET_REPS_RANGE = { min: 1, max: 1000 } as const;

const LEVELS: Record<string, { sets: number; perSet: number }> = {
  beginner: { sets: 3, perSet: 10 },
  intermediate: { sets: 4, perSet: 12 },
  advanced: { sets: 5, perSet: 12 },
};

/** What each goal changes: strength adds a set of fewer reps, rehab takes work away, fat loss adds reps. */
const GOALS: Record<string, { sets: number; perSet: number }> = {
  build_strength: { sets: 1, perSet: -2 },
  lose_fat: { sets: 0, perSet: 3 },
  improve_mobility: { sets: 0, perSet: -2 },
  rehab_recovery: { sets: -1, perSet: -2 },
  general_fitness: { sets: 0, perSet: 0 },
};

function chosen(value: number | null | undefined, range: { min: number; max: number }): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= range.min && value <= range.max ? Math.round(value) : null;
}

/** The goal suggested for a level and goal, before any number the user set. */
export function suggestedTarget(experienceLevel: string, fitnessGoal: string): { sets: number; reps: number } {
  const level = LEVELS[experienceLevel] ?? LEVELS.beginner;
  const goal = GOALS[fitnessGoal] ?? GOALS.general_fitness;
  const sets = Math.max(1, level.sets + goal.sets);
  return { sets, reps: sets * Math.max(5, level.perSet + goal.perSet) };
}

export function dailyTarget(profile: TargetProfile): DailyTarget {
  const suggested = suggestedTarget(profile.experienceLevel, profile.fitnessGoal);
  const sets = chosen(profile.dailyTargetSets, TARGET_SETS_RANGE);
  const reps = chosen(profile.dailyTargetReps, TARGET_REPS_RANGE);
  return { sets: sets ?? suggested.sets, reps: reps ?? suggested.reps, custom: sets !== null || reps !== null };
}

export interface TargetProgress extends DailyTarget {
  setsDone: number;
  repsDone: number;
  /** 0-100. The average of the two parts, each counted up to its own goal. */
  percent: number;
  complete: boolean;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Today's saved sets against the goal. A held set (desk posture) counts as a set with no reps. */
export function targetProgress(
  target: DailyTarget,
  sessions: { reps: number; createdAt: string }[],
  now: Date = new Date()
): TargetProgress {
  let setsDone = 0;
  let repsDone = 0;
  for (const s of sessions) {
    const at = new Date(s.createdAt);
    if (Number.isNaN(at.getTime()) || !sameDay(at, now)) continue;
    setsDone += 1;
    if (Number.isFinite(s.reps) && s.reps > 0) repsDone += s.reps;
  }
  const share = (done: number, goal: number) => Math.min(1, done / goal);
  return {
    ...target,
    setsDone,
    repsDone,
    percent: Math.floor((share(setsDone, target.sets) + share(repsDone, target.reps)) * 50),
    complete: setsDone >= target.sets && repsDone >= target.reps,
  };
}
