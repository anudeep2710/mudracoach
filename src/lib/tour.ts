import type { AppTab } from "@/lib/deepLink";

/** The first-time walkthrough: its five steps, where its card goes, and whether this account has seen it. No React here, so tests can load it. */

export interface TourStep {
  id: string;
  /** The screen that holds the element. */
  tab: AppTab;
  /** Finds the element. It may exist twice (sidebar and phone header); the one on screen is used. */
  selector: string;
  title: string;
  body: string;
}

const anchor = (id: string) => `[data-tour="${id}"]`;

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "spotter-stage",
    tab: "spotter",
    selector: anchor("spotter-stage"),
    title: "Your eyes-free form spotter",
    body: "Prop your phone against a water bottle, or pick Desk posture at a laptop. Your camera video stays in your browser. No camera? Tap \u201cSee a correction\u201d to watch the sample figure.",
  },
  {
    id: "language-picker",
    tab: "spotter",
    selector: anchor("language-picker"),
    title: "Switch across 11 languages anytime",
    body: "Pick from 10 Indian languages and English, even mid-workout. Recorded Sarvam Bulbul voice cues count your reps and warn you as you move.",
  },
  {
    id: "voice-coach",
    tab: "spotter",
    selector: anchor("voice-coach"),
    title: "Ask your coach out loud",
    body: "Joint feeling tight between sets? Tap the mic, or the sample question, in your own language for a safer exercise swap and a home-food tip.",
  },
  {
    id: "scan-card",
    tab: "chart",
    selector: anchor("scan-card"),
    title: "Scan blood reports, physio notes and food labels",
    body: "Upload a PDF or photo, or tap \u201cTry a sample blood report\u201d. Printed lab ranges are checked by fixed rules, with MedlinePlus explanations and advice that respects your flagged joints.",
  },
  {
    id: "dictate-log",
    tab: "log",
    selector: anchor("dictate-log"),
    title: "Log your sets by voice",
    body: "Dictate a quick note after training. Spoken sets and sore joints become one-tap log entries.",
  },
];

export const tourDoneKey = (userId: string) => `mudra_tour_done_${userId}`;

/** True when this account has finished or skipped the tour on this device. A browser that blocks storage counts as done, so the tour never nags. */
export function tourDone(userId: string): boolean {
  try {
    return window.localStorage.getItem(tourDoneKey(userId)) === "1";
  } catch {
    return true;
  }
}

export function markTourDone(userId: string): void {
  try {
    window.localStorage.setItem(tourDoneKey(userId), "1");
  } catch {
    // Storage is blocked: tourDone() already answers true.
  }
}

/** Any screen can ask for the tour; AppShell listens. */
export const TOUR_EVENT = "mudra:tour";
export function requestTour(): void {
  window.dispatchEvent(new Event(TOUR_EVENT));
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Size {
  w: number;
  h: number;
}
export type CalloutSide = "below" | "above" | "right" | "left" | "over" | "center";

export const TOUR_MARGIN = 16;
export const TOUR_GAP = 22;
export const SPOTLIGHT_PAD = 8;

export const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** The cut-out around the element: 8 px of air, kept inside the screen. Null when the element is off screen. */
export function spotlightRect(target: Rect | null, viewport: Size, pad = SPOTLIGHT_PAD): Rect | null {
  if (!target || target.w <= 0 || target.h <= 0) return null;
  const inset = 4;
  const left = Math.max(inset, target.x - pad);
  const top = Math.max(inset, target.y - pad);
  const right = Math.min(viewport.w - inset, target.x + target.w + pad);
  const bottom = Math.min(viewport.h - inset, target.y + target.h + pad);
  if (right - left < 24 || bottom - top < 24) return null;
  return { x: left, y: top, w: right - left, h: bottom - top };
}

/** True when the card fits beside the cut-out on some side. */
export function hasRoom(hole: Rect, viewport: Size, card: Size, margin = TOUR_MARGIN, gap = TOUR_GAP): boolean {
  return (
    viewport.h - (hole.y + hole.h) >= card.h + gap + margin ||
    hole.y >= card.h + gap + margin ||
    viewport.w - (hole.x + hole.w) >= card.w + gap + margin ||
    hole.x >= card.w + gap + margin
  );
}

/**
 * A part taller than the screen can spare is shown from its top only, so the card still fits underneath
 * and never covers what is highlighted.
 */
export function fitSpotlight(hole: Rect | null, viewport: Size, card: Size, margin = TOUR_MARGIN, gap = TOUR_GAP): Rect | null {
  if (!hole || hasRoom(hole, viewport, card, margin, gap)) return hole;
  const height = viewport.h - (card.h + gap + margin) - hole.y;
  return height >= 96 ? { ...hole, h: height } : hole;
}

/**
 * How far to scroll so the part is well placed: in the middle when the card then fits above or below it,
 * otherwise with its top just under the app's top bar, which leaves the most room underneath.
 */
export function scrollDelta(target: Rect, viewport: Size, card: Size, topBar: number, margin = TOUR_MARGIN, gap = TOUR_GAP): number {
  const holeHeight = target.h + SPOTLIGHT_PAD * 2;
  const centred = (viewport.h - holeHeight) / 2 >= card.h + gap + margin;
  const wantedTop = centred ? (viewport.h - target.h) / 2 : topBar + SPOTLIGHT_PAD + 4;
  return target.y - wantedTop;
}

export const cardWidth = (viewportWidth: number, max = 360, margin = TOUR_MARGIN) => Math.max(0, Math.min(max, viewportWidth - margin * 2));

export interface Placement {
  x: number;
  y: number;
  side: CalloutSide;
  /** The speech stem: from the card's edge to the edge of the cut-out. */
  tail: { base: [number, number]; tip: [number, number] } | null;
}

const overlapArea = (a: Rect, b: Rect) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

/**
 * Where the card goes. It stays 16 px inside the screen, and beside the cut-out wherever one side has room:
 * below, above, right, then left. When no side has room it docks at the top or bottom, whichever covers less.
 */
export function placeCallout(input: { viewport: Size; hole: Rect | null; card: Size; margin?: number; gap?: number }): Placement {
  const { viewport, hole, card } = input;
  const margin = input.margin ?? TOUR_MARGIN;
  const gap = input.gap ?? TOUR_GAP;
  const maxX = viewport.w - margin - card.w;
  const maxY = viewport.h - margin - card.h;

  if (!hole) {
    return { x: clamp((viewport.w - card.w) / 2, margin, maxX), y: clamp((viewport.h - card.h) / 2, margin, maxY), side: "center", tail: null };
  }

  const cx = hole.x + hole.w / 2;
  const cy = hole.y + hole.h / 2;
  const inset = 30;
  const alongX = (x: number) => clamp(cx, Math.max(x + inset, hole.x + 6), Math.min(x + card.w - inset, hole.x + hole.w - 6));
  const alongY = (y: number) => clamp(cy, Math.max(y + inset, hole.y + 6), Math.min(y + card.h - inset, hole.y + hole.h - 6));

  if (viewport.h - (hole.y + hole.h) >= card.h + gap + margin) {
    const x = clamp(cx - card.w / 2, margin, maxX);
    const y = hole.y + hole.h + gap;
    const tx = alongX(x);
    return { x, y, side: "below", tail: { base: [clamp(tx, x + inset, x + card.w - inset), y], tip: [tx, hole.y + hole.h + 3] } };
  }
  if (hole.y >= card.h + gap + margin) {
    const x = clamp(cx - card.w / 2, margin, maxX);
    const y = hole.y - gap - card.h;
    const tx = alongX(x);
    return { x, y, side: "above", tail: { base: [clamp(tx, x + inset, x + card.w - inset), y + card.h], tip: [tx, hole.y - 3] } };
  }
  if (viewport.w - (hole.x + hole.w) >= card.w + gap + margin) {
    const x = hole.x + hole.w + gap;
    const y = clamp(cy - card.h / 2, margin, maxY);
    const ty = alongY(y);
    return { x, y, side: "right", tail: { base: [x, clamp(ty, y + inset, y + card.h - inset)], tip: [hole.x + hole.w + 3, ty] } };
  }
  if (hole.x >= card.w + gap + margin) {
    const x = hole.x - gap - card.w;
    const y = clamp(cy - card.h / 2, margin, maxY);
    const ty = alongY(y);
    return { x, y, side: "left", tail: { base: [x + card.w, clamp(ty, y + inset, y + card.h - inset)], tip: [hole.x - 3, ty] } };
  }

  const x = clamp(cx - card.w / 2, margin, maxX);
  const atBottom: Rect = { x, y: Math.max(margin, maxY), w: card.w, h: card.h };
  const atTop: Rect = { x, y: margin, w: card.w, h: card.h };
  const docked = overlapArea(atTop, hole) < overlapArea(atBottom, hole) ? atTop : atBottom;
  return { x: docked.x, y: docked.y, side: "over", tail: null };
}

/** The stem as two SVG paths: the filled shape, and its two curved sides for the outline. */
export function tailPaths(tail: NonNullable<Placement["tail"]>, side: CalloutSide, half = 12): { fill: string; edge: string } {
  const [bx, by] = tail.base;
  const [tx, ty] = tail.tip;
  const r = (n: number) => Math.round(n * 10) / 10;
  if (side === "below" || side === "above") {
    // The base sits 2 px inside the card, so the card's own border does not cut across the stem.
    const into = side === "below" ? 2 : -2;
    const my = (by + ty) / 2;
    const a = `${r(bx - half)},${r(by + into)}`;
    const b = `${r(bx + half)},${r(by + into)}`;
    const c1 = `${r(bx - half * 0.2)},${r(my)}`;
    const c2 = `${r(bx + half * 0.9)},${r(my)}`;
    const tip = `${r(tx)},${r(ty)}`;
    return { fill: `M${a} Q${c1} ${tip} Q${c2} ${b} Z`, edge: `M${a} Q${c1} ${tip} Q${c2} ${b}` };
  }
  const into = side === "right" ? 2 : -2;
  const mx = (bx + tx) / 2;
  const a = `${r(bx + into)},${r(by - half)}`;
  const b = `${r(bx + into)},${r(by + half)}`;
  const c1 = `${r(mx)},${r(by - half * 0.2)}`;
  const c2 = `${r(mx)},${r(by + half * 0.9)}`;
  const tip = `${r(tx)},${r(ty)}`;
  return { fill: `M${a} Q${c1} ${tip} Q${c2} ${b} Z`, edge: `M${a} Q${c1} ${tip} Q${c2} ${b}` };
}
