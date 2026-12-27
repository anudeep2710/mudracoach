// Text the user has typed but not saved yet, kept for this browser tab only (sessionStorage), per account.
// Cleared when the text is saved and when the user signs out.

const PREFIX = "mudracoach:draft:";
type DraftKind = "note" | "physio";

export function readDraft(userId: string, kind: DraftKind): string {
  try {
    return window.sessionStorage.getItem(`${PREFIX}${userId}:${kind}`) ?? "";
  } catch {
    return "";
  }
}

export function writeDraft(userId: string, kind: DraftKind, text: string): void {
  try {
    if (text) window.sessionStorage.setItem(`${PREFIX}${userId}:${kind}`, text);
    else window.sessionStorage.removeItem(`${PREFIX}${userId}:${kind}`);
  } catch {
    // Storage is off or full: the text simply lasts until the screen is left.
  }
}

/** The physio draft also keeps the saved note it started from, so an old draft can never undo a newer note. */
export function readPhysioDraft(userId: string, savedNote: string): string | null {
  try {
    const draft = JSON.parse(readDraft(userId, "physio")) as { base?: unknown; text?: unknown };
    if (draft.base === savedNote && typeof draft.text === "string" && draft.text !== savedNote) return draft.text;
  } catch {
    // Nothing usable was stored.
  }
  return null;
}

export function writePhysioDraft(userId: string, base: string, text: string): void {
  writeDraft(userId, "physio", text === base ? "" : JSON.stringify({ base, text }));
}

export function clearDrafts(): void {
  try {
    for (const key of Object.keys(window.sessionStorage)) if (key.startsWith(PREFIX)) window.sessionStorage.removeItem(key);
  } catch {
    // Storage is off: there is nothing to clear.
  }
}
