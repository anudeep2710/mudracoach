import { EXERCISES, type ExerciseName } from "./pose/rules";

// The open screen lives in the address: "/?tab=log", "/?tab=spotter&exercise=Pushup". A plain "/" is
// Spotter with Squat. The Scan tab is called "chart" inside the app and "scan" in the address.

export type AppTab = "spotter" | "chart" | "log" | "profile";

const TAB_BY_PARAM: Record<string, AppTab> = { spotter: "spotter", scan: "chart", log: "log", profile: "profile" };

export function tabFromParam(value: string | null): AppTab {
  const key = (value ?? "").toLowerCase();
  return Object.prototype.hasOwnProperty.call(TAB_BY_PARAM, key) ? TAB_BY_PARAM[key] : "spotter";
}

/** Null for a missing or unknown movement. Case does not matter in a typed link. */
export function exerciseFromParam(value: string | null): ExerciseName | null {
  const wanted = (value ?? "").trim().toLowerCase();
  return EXERCISES.find((name) => name.toLowerCase() === wanted) ?? null;
}

export function screenHref(tab: AppTab, exercise: ExerciseName): string {
  if (tab !== "spotter") return `/?tab=${tab === "chart" ? "scan" : tab}`;
  return exercise === "Squat" ? "/" : `/?${new URLSearchParams({ tab, exercise })}`;
}

/** Copies the screen part of an address (tab and movement) and nothing else. */
export function keepScreen(from: { get(name: string): string | null }, to: URLSearchParams = new URLSearchParams()): URLSearchParams {
  for (const name of ["tab", "exercise"]) {
    const value = from.get(name);
    if (value) to.set(name, value);
  }
  return to;
}
