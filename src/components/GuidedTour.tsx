"use client";

import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Fraunces, Plus_Jakarta_Sans } from "next/font/google";
import { X } from "lucide-react";
import type { AppTab } from "@/lib/deepLink";
import { cardWidth, fitSpotlight, placeCallout, scrollDelta, spotlightRect, tailPaths, TOUR_STEPS, type Rect, type Size } from "@/lib/tour";

// Only the tour card uses these two faces, so they are not preloaded with the rest of the app.
const titleFont = Fraunces({ subsets: ["latin"], weight: ["600"], display: "swap", preload: false });
const bodyFont = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "600"], display: "swap", preload: false });

const CREAM = "#FFFDF9";
const BORDER = "#E2D6C4";
const TERRACOTTA = "#C84B31";
/** How long a step waits for its element (a new screen has to mount) before it shows the card in the middle instead. */
const FIND_MS = 900;

interface GuidedTourProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  /** Skip, the X or Escape. */
  onSkip: () => void;
  /** "Start training" on the last step. */
  onFinish: () => void;
}

/** If the tour itself breaks, it closes; the app underneath must stay usable. */
export class TourBoundary extends React.Component<{ onError: () => void; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const visibleTarget = (selector: string): Element | null =>
  Array.from(document.querySelectorAll(selector)).find((el) => el.getClientRects().length > 0) ?? null;

const viewportSize = (): Size => ({ w: document.documentElement.clientWidth, h: window.innerHeight });

const sameRect = (a: Rect | null, b: Rect | null) =>
  a === b || (a !== null && b !== null && Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5);

export default function GuidedTour({ activeTab, onTabChange, onSkip, onFinish }: GuidedTourProps) {
  const [index, setIndex] = useState(0);
  const [target, setTarget] = useState<Rect | null>(null);
  /** False while a step is still looking for its element: the card waits rather than jumping to the middle and back. */
  const [ready, setReady] = useState(false);
  const [viewport, setViewport] = useState<Size>(viewportSize);
  const [cardHeight, setCardHeight] = useState(240);
  const cardRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const maskId = useId();
  const step = TOUR_STEPS[index];
  const last = index === TOUR_STEPS.length - 1;

  const cardHeightRef = useRef(cardHeight);
  cardHeightRef.current = cardHeight;
  const tabRef = useRef(activeTab);
  tabRef.current = activeTab;
  const changeTabRef = useRef(onTabChange);
  changeTabRef.current = onTabChange;

  // Open the step's screen, then follow its element every frame: through the screen's entry animation, scrolling and resizing.
  useEffect(() => {
    if (tabRef.current !== step.tab) changeTabRef.current(step.tab);
    setReady(false);
    const started = performance.now();
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let scrolled = false;
    let seenFrames = 0;
    let frame = 0;
    const tick = () => {
      frame = window.requestAnimationFrame(tick);
      const size = viewportSize();
      setViewport((old) => (old.w === size.w && old.h === size.h ? old : size));
      const el = tabRef.current === step.tab ? visibleTarget(step.selector) : null;
      if (!el) {
        seenFrames = 0;
        if (performance.now() - started > FIND_MS) {
          setTarget(null);
          setReady(true);
        }
        return;
      }
      seenFrames += 1;
      const box = el.getBoundingClientRect();
      const next: Rect = { x: box.left, y: box.top, w: box.width, h: box.height };
      // One frame for the element to mount and lay out, then bring it into view once. A part pinned to the
      // screen (the sidebar, the top bar) does not move, and the scroll simply has no effect on it.
      if (!scrolled && seenFrames >= 2) {
        scrolled = true;
        const topBar = document.querySelector("header.app-chrome")?.getBoundingClientRect().height ?? 0;
        const by = scrollDelta(next, size, { w: cardWidth(size.w), h: cardHeightRef.current }, topBar);
        if (getComputedStyle(el.closest("header, aside") ?? el).position !== "sticky") {
          window.scrollBy({ top: by, behavior: reduce ? "auto" : "smooth" });
        }
      }
      setTarget((old) => (sameRect(old, next) ? old : next));
      if (scrolled) setReady(true);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [step]);

  // The card's height depends on its text, so it is measured.
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const measure = () => {
      const height = Math.ceil(card.getBoundingClientRect().height);
      setCardHeight((old) => (old === height ? old : height));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => observer.disconnect();
  }, [index]);

  const next = useCallback(() => {
    if (last) onFinish();
    else setIndex((i) => Math.min(i + 1, TOUR_STEPS.length - 1));
  }, [last, onFinish]);
  const back = useCallback(() => setIndex((i) => Math.max(0, i - 1)), []);

  // Keyboard: Escape leaves, the arrows and Enter move. Caught before the page, so Ctrl+K and the screen behind stay quiet.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const card = cardRef.current;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onSkip();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        next();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        back();
      } else if (event.key === "Enter") {
        // Enter on a focused button already presses that button.
        if (event.target instanceof HTMLButtonElement && card?.contains(event.target)) return;
        event.preventDefault();
        event.stopPropagation();
        next();
      } else if (event.key === "Tab" && card) {
        const buttons = Array.from(card.querySelectorAll<HTMLButtonElement>("button"));
        if (buttons.length === 0) return;
        const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
        event.preventDefault();
        buttons[(at + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
      } else if (event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [next, back, onSkip]);

  // Focus moves into the card, and goes back to where it was when the tour closes.
  useEffect(() => {
    const before = document.activeElement;
    const timer = window.setTimeout(() => cardRef.current?.focus({ preventScroll: true }), 60);
    return () => {
      window.clearTimeout(timer);
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  const card = { w: cardWidth(viewport.w), h: cardHeight };
  const hole = ready ? fitSpotlight(spotlightRect(target, viewport), viewport, card) : null;
  const place = placeCallout({ viewport, hole, card });
  const tail = place.tail ? tailPaths(place.tail, place.side) : null;

  return createPortal(
    <div className="tour-root fixed inset-0 z-[70]" data-tour-open data-step={step.id} data-side={place.side}>
      <svg className="absolute inset-0 size-full" width={viewport.w} height={viewport.h} aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {hole && <rect x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx="18" fill="black" />}
          </mask>
        </defs>
        <rect x="0" y="0" width="100%" height="100%" fill="rgba(20, 19, 17, 0.55)" mask={`url(#${maskId})`} />
        {hole && (
          <rect className="tour-ring" x={hole.x} y={hole.y} width={hole.w} height={hole.h} rx="18" fill="none" stroke={TERRACOTTA} strokeWidth="2" />
        )}
      </svg>

      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-tour-card
        className={`tour-card absolute rounded-3xl p-5 text-ink outline-none ${bodyFont.className}`}
        style={{
          left: place.x,
          top: place.y,
          width: card.w,
          background: CREAM,
          border: `1.5px solid ${BORDER}`,
          boxShadow: "0 1px 2px rgb(60 40 20 / 0.06), 0 10px 24px rgb(60 40 20 / 0.12), 0 28px 56px rgb(60 40 20 / 0.14)",
          visibility: ready ? "visible" : "hidden",
        }}
      >
        <div key={index} className="tour-step">
          <div className="flex items-center justify-between gap-3">
            <span className="rounded-full px-2.5 py-1 text-xs font-semibold" style={{ background: "rgb(200 75 49 / 0.1)", color: "#A83A22" }}>
              {index + 1} of {TOUR_STEPS.length}
            </span>
            <button type="button" onClick={onSkip} className="btn btn-ghost btn-sm btn-square -mr-2 -mt-1" aria-label="Skip tour">
              <X />
            </button>
          </div>

          <h2 id={titleId} className={`mt-3 text-[21px] leading-[1.2] text-ink ${titleFont.className}`}>
            {step.title}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-2" aria-live="polite">
            {step.body}
          </p>

          <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
            {TOUR_STEPS.map((s, i) => (
              <span
                key={s.id}
                className="h-1.5 rounded-full"
                style={{ width: i === index ? 18 : 6, background: i === index ? TERRACOTTA : i < index ? "rgb(200 75 49 / 0.45)" : BORDER }}
              />
            ))}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <button type="button" onClick={onSkip} className="btn btn-ghost btn-sm -ml-2">
              Skip tour
            </button>
            <div className="flex items-center gap-2">
              {index > 0 && (
                <button type="button" onClick={back} className="btn btn-secondary btn-sm">
                  Back
                </button>
              )}
              <button type="button" onClick={next} className="btn btn-primary btn-sm" data-tour-next>
                {last ? "Start training" : "Next"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* The speech stem is drawn over the card's edge, so the two read as one shape. */}
      {tail && ready && (
        <svg className="pointer-events-none absolute inset-0 size-full" width={viewport.w} height={viewport.h} aria-hidden="true">
          <path d={tail.fill} fill={CREAM} />
          <path d={tail.edge} fill="none" stroke={BORDER} strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      )}
    </div>,
    document.body
  );
}
