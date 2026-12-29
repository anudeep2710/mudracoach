"use client";

import React, { useEffect, useState } from "react";
import { Check, Volume2 } from "lucide-react";
import AuthCard, { type AuthMode } from "@/components/AuthCard";
import { Wordmark } from "@/components/Mark";
import VoiceSampler from "@/components/VoiceSampler";
import type { AuthActionResult } from "@/hooks/useAuth";
import { langTag } from "@/lib/format";
import { INDIAN_LANGUAGES } from "@/lib/languages";
import { cueTextFor } from "@/lib/pose/cueText";

interface LandingPageProps {
  /** The form the hero card shows. Sign up is the default for a first-time visitor. */
  mode: AuthMode;
  /** True when the URL asked for a form (?auth=…, /login, /signup): open the page on the card. */
  authRequested: boolean;
  /** `push` for a deliberate request (header buttons), `replace` for the toggle inside the card. */
  onModeChange: (mode: AuthMode, history: "push" | "replace") => void;
  busy: boolean;
  error: string | null;
  onSignIn: (input: { email: string; password: string }) => Promise<AuthActionResult>;
  onSignUp: (input: { email: string; password: string; fullName: string }) => Promise<AuthActionResult>;
  onClearError: () => void;
}

// Side-on squat in drift, in stage coordinates.
const POSE = {
  ankle: [300, 372],
  knee: [370, 312],
  hip: [290, 257],
  shoulder: [345, 177],
  ear: [360, 140],
  elbow: [392, 212],
  wrist: [438, 196],
} as const;

const DRIFT = "#e2a336";
const FAR = "rgba(170, 163, 152, 0.45)";
const JOINT = "#efe9de";

function seg(a: readonly [number, number], b: readonly [number, number]) {
  return { x1: a[0], y1: a[1], x2: b[0], y2: b[1] };
}

const POINTS = [
  "Counts your reps, and checks squat depth and body line from your joint angles",
  "Speaks corrections in 10 Indian languages and English",
  "Video never leaves your phone",
] as const;

const STEPS = [
  {
    title: "Place your phone",
    body: "Prop it against a water bottle or a wall, side-on, so your whole body is in frame.",
  },
  {
    title: "Hear cues mid-set",
    body: "If you squat too deep, lean too far forward or let your hips sag in a pushup, MudraCoach says a short correction in your language.",
  },
  {
    title: "Keep a record",
    body: "Reps and form are logged per set. Scan a blood report or physio note, or dictate how the session felt.",
  },
] as const;

const MOVEMENTS = [
  { name: "Squat", detail: "Squat depth and how far you lean" },
  { name: "Pushup", detail: "Straight body line, hips not sagging" },
  { name: "Surya Namaskar", detail: "Body line, knee bend and straight arms" },
  { name: "Desk posture", detail: "Neck and upper-back tilt" },
] as const;

/** The product as it looks mid-set: figure, judged joints, degree readouts and the spoken cue. */
function StagePreview() {
  const hindi = INDIAN_LANGUAGES[0];
  const p = POSE;
  return (
    <div className="space-y-3">
      <div
        role="img"
        aria-label="Sample squat tracked by MudraCoach: knee at 75 degrees, back at 55 degrees, with an example voice cue in Hindi"
        className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-stage sm:aspect-[16/10]"
      >
        <svg viewBox="0 0 640 420" preserveAspectRatio="xMidYMid meet" className="h-full w-full" aria-hidden="true">
          <line x1="60" y1="364" x2="580" y2="364" stroke="rgba(239, 233, 222, 0.22)" strokeWidth="2" />

          <g stroke={FAR} strokeWidth="11" strokeLinecap="round" transform="translate(12 -18)">
            <line {...seg(p.ankle, p.knee)} />
            <line {...seg(p.knee, p.hip)} />
            <line {...seg(p.shoulder, p.elbow)} />
            <line {...seg(p.elbow, p.wrist)} />
          </g>

          <g stroke={DRIFT} strokeLinecap="round" transform="translate(0 -14)">
            <line {...seg(p.hip, p.shoulder)} strokeWidth="24" />
            <line {...seg(p.shoulder, p.ear)} strokeWidth="9" />
            <g strokeWidth="13">
              <line {...seg(p.ankle, p.knee)} />
              <line {...seg(p.knee, p.hip)} />
              <line {...seg(p.shoulder, p.elbow)} />
              <line {...seg(p.elbow, p.wrist)} />
            </g>
          </g>
          <circle cx={p.ear[0]} cy={p.ear[1] - 14} r="15" fill={DRIFT} />

          <g fill={JOINT} transform="translate(0 -14)">
            {[p.ankle, p.knee, p.hip, p.shoulder, p.elbow, p.wrist].map(([x, y]) => (
              <circle key={`${x}-${y}`} cx={x} cy={y} r="4.5" />
            ))}
          </g>

          <g fontFamily="var(--font-mono), monospace" fontSize="13" className="hidden sm:block">
            <rect x="386" y="282" width="84" height="26" rx="6" fill="rgba(20, 19, 17, 0.85)" stroke="rgba(239, 233, 222, 0.16)" />
            <text x="396" y="300" fill="#efe9de">
              Knee 75°
            </text>
            <rect x="200" y="226" width="82" height="26" rx="6" fill="rgba(20, 19, 17, 0.85)" stroke="rgba(239, 233, 222, 0.16)" />
            <text x="210" y="244" fill="#efe9de">
              Back 55°
            </text>
          </g>
        </svg>

        <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-lg border border-stage-line bg-stage-raised px-3 py-1.5 text-xs text-stage-ink sm:left-4 sm:top-4">
          <span className="dot" data-tone="stage-warn" />
          <span>Leaning too far forward</span>
        </div>

        <div className="pointer-events-none absolute bottom-3 left-3 right-3 hidden rounded-lg border border-stage-line bg-stage-raised px-4 py-2.5 sm:bottom-4 sm:left-4 sm:right-4 sm:block">
          <div className="flex items-center gap-2 text-xs text-stage-ink-2">
            <Volume2 className="size-3.5" />
            <span>
              Example voice cue · <span lang={langTag(hindi.code)}>{hindi.nativeName}</span>
            </span>
          </div>
          <p lang={langTag(hindi.code)} className="native mt-1 text-sm text-stage-ink">
            {cueTextFor("squat_back_rounding", hindi.code)}
          </p>
        </div>
      </div>

      {/* On narrow mobile screens, angle readouts and cue sit cleanly below the figure */}
      <div className="card space-y-2 px-4 py-3 sm:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
          <span className="inline-flex items-center gap-1.5">
            <Volume2 className="size-3.5" />
            Example voice cue · <span lang={langTag(hindi.code)}>{hindi.nativeName}</span>
          </span>
          <span className="figure text-ink-2">Knee 75° · Back 55°</span>
        </div>
        <p lang={langTag(hindi.code)} className="native text-sm text-ink">
          {cueTextFor("squat_back_rounding", hindi.code)}
        </p>
      </div>
    </div>
  );
}

export default function LandingPage({
  mode,
  authRequested,
  onModeChange,
  busy,
  error,
  onSignIn,
  onSignUp,
  onClearError,
}: LandingPageProps) {
  const [focusRequest, setFocusRequest] = useState(0);

  // The URL itself asked for a form (a /login link, a guarded page, an expired session): open on the card.
  useEffect(() => {
    if (authRequested) setFocusRequest((n) => n + 1);
  }, [authRequested]);

  const openForm = (next: AuthMode) => {
    onModeChange(next, "push");
    setFocusRequest((n) => n + 1);
  };

  return (
    <div className="min-h-dvh bg-page text-ink">
      <a
        href="#get-started"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface focus:p-3"
      >
        Skip to account form
      </a>

      <header className="sticky top-0 z-30 border-b border-line bg-page/95 pt-[env(safe-area-inset-top)] backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-5 sm:px-8">
          <Wordmark
            nameClass="max-[339px]:hidden"
            onClick={() => {
              onClearError(); // also ends the "session expired" state, so home really is home
              window.scrollTo({ top: 0 });
            }}
          />

          <nav className="hidden items-center gap-7 text-sm text-ink-2 md:flex" aria-label="On this page">
            <a href="#walkthrough" className="rounded-sm py-3 transition-colors duration-150 hover:text-ink">
              Film
            </a>
            <a href="#how-it-works" className="rounded-sm py-3 transition-colors duration-150 hover:text-ink">
              How it works
            </a>
            <a href="#movements" className="rounded-sm py-3 transition-colors duration-150 hover:text-ink">
              Movements
            </a>
            <a href="#languages" className="rounded-sm py-3 transition-colors duration-150 hover:text-ink">
              Languages
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <button type="button" onClick={() => openForm("signin")} className="btn btn-ghost btn-sm whitespace-nowrap">
              Sign in
            </button>
            <button type="button" onClick={() => openForm("signup")} className="btn btn-primary btn-sm whitespace-nowrap">
              Sign up
            </button>
          </div>
        </div>
      </header>

      <main>
        {/* Hero: what Mudra is on one side, the way in on the other */}
        <section className="mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-10 px-5 py-8 sm:px-8 sm:py-16 lg:grid-cols-12 lg:gap-16 lg:py-20">
          <div className="enter lg:col-span-7">
            <h1 className="text-[36px] font-medium leading-[1.08] tracking-[-0.02em] text-ink sm:text-[52px]">
              A spotter for your next set
            </h1>
            <p className="mt-5 max-w-[34rem] text-base leading-7 text-ink-2 sm:text-lg">
              Prop up your phone and train. MudraCoach watches your joints, counts your reps and speaks a correction
              the moment your form drifts.
            </p>
            {/* Straight after the headline, so it is on the first screen of a phone and a laptop. */}
            <div className="mt-6">
              <VoiceSampler />
            </div>
            {/* On phones and tablets the product is shown here, before the form. On laptops it sits further down. */}
            <div className="mt-6 lg:hidden">
              <StagePreview />
            </div>
            <ul className="mt-6 space-y-3 text-sm text-ink-2 lg:mt-8">
              {POINTS.map((point) => (
                <li key={point} className="flex items-start gap-3">
                  <Check className="mt-0.5 shrink-0 text-accent-ink" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="mx-auto w-full max-w-md lg:col-span-5 lg:mx-0 lg:max-w-none">
            <AuthCard
              mode={mode}
              onModeChange={(next) => onModeChange(next, "replace")}
              busy={busy}
              error={error}
              focusRequest={focusRequest}
              onSignIn={onSignIn}
              onSignUp={onSignUp}
              onClearError={onClearError}
            />
          </div>
        </section>

        {/* Launch film: real app screens on the sample figure and a made-up sample report. No person in it. */}
        <section id="walkthrough" className="scroll-mt-16 border-t border-line">
          <div className="mx-auto max-w-[1200px] px-5 py-12 sm:px-8 sm:py-16">
            <h2 className="page-title">Watch the film</h2>
            <p className="page-sub">
              One minute 45 seconds, made from the app&apos;s own screens on its sample figure. Narration and coach
              voices by Sarvam Bulbul.
            </p>
            <video
              className="mt-6 aspect-video w-full rounded-2xl border border-line bg-stage"
              controls
              playsInline
              preload="none"
              poster="/launch-film-poster.jpg"
              aria-label="MudraCoach launch film, 1 minute 45 seconds: a flagged knee tightens the squat limit, the coach counts reps and speaks a correction in Telugu, answers a spoken question, reads a blood report, and logs a dictated note."
            >
              <source src="/launch-film.mp4" type="video/mp4" />
            </video>
          </div>
        </section>

        {/* How it works, beside the product itself */}
        <section id="how-it-works" className="scroll-mt-16 border-t border-line">
          <div className="mx-auto grid max-w-[1200px] grid-cols-1 items-center gap-10 px-5 py-16 sm:px-8 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5">
              <h2 className="page-title">How it works</h2>
              <ol className="mt-8 space-y-7">
                {STEPS.map((step, index) => (
                  <li key={step.title} className="flex gap-4">
                    <span className="figure mt-0.5 text-sm text-accent-ink">{index + 1}</span>
                    <div>
                      <h3 className="section-title">{step.title}</h3>
                      <p className="mt-1 text-sm leading-6 text-ink-2">{step.body}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="hidden lg:col-span-7 lg:block">
              <StagePreview />
            </div>
          </div>
        </section>

        {/* What it covers */}
        <section className="border-t border-line">
          <div className="mx-auto grid max-w-[1200px] grid-cols-1 gap-12 px-5 py-16 sm:px-8 lg:grid-cols-2 lg:gap-16">
            <div id="movements" className="scroll-mt-24">
              <h2 className="page-title">Four everyday movements</h2>
              <p className="page-sub">Limits get stricter when you mark a sore knee or lower back.</p>
              <dl className="mt-6 divide-y divide-line border-y border-line">
                {MOVEMENTS.map((m) => (
                  <div key={m.name} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 py-3.5">
                    <dt className="text-sm font-medium text-ink">{m.name}</dt>
                    <dd className="text-[13px] text-ink-2">{m.detail}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div id="languages" className="scroll-mt-24">
              <h2 className="page-title">Ten Indian languages and English</h2>
              <p className="page-sub">Pick the language your spotter speaks. Change it any time.</p>
              <ul className="mt-6 flex flex-wrap gap-2">
                {INDIAN_LANGUAGES.map((lang) => (
                  <li
                    key={lang.code}
                    className="flex items-baseline gap-2 rounded-lg border border-line bg-surface px-3 py-2"
                  >
                    <span lang={langTag(lang.code)} className="native text-sm font-medium text-ink">
                      {lang.nativeName}
                    </span>
                    {lang.name !== lang.nativeName && <span className="text-xs text-ink-3">{lang.name}</span>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-6 text-[13px] text-ink-3 sm:px-8">
          <span>MudraCoach · Built with Sarvam AI</span>
          <span>On-device video processing · Private account history</span>
        </div>
      </footer>
    </div>
  );
}
