// Display helpers. Stored values (exercise names, injury flags, option ids) are never changed;
// only the way they are shown.

const KEEP_AS_IS = new Set(["Surya Namaskar"]);

/** "Right Knee" -> "Right knee". Proper names are left alone. */
export function sentenceCase(value: string): string {
  if (!value || KEEP_AS_IS.has(value)) return value;
  return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
}

/** "Right Knee", "Lower Back" -> "right knee, lower back" */
export function lowerList(values: readonly string[]): string {
  return values.map((v) => v.toLowerCase()).join(", ");
}

/** One date format across the app: "25 Dec, 07:42". */
export function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** "Anudeep Rao" -> "AR" */
export function initialsOf(name: string): string {
  return (name || "A")
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** BCP 47 primary tag for a `lang` attribute: "hi-IN" -> "hi". Odia's API code "od" maps to "or". */
export function langTag(code: string): string {
  const primary = code.split("-")[0];
  return primary === "od" ? "or" : primary;
}
