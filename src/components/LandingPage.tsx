"use client";

import React from "react";
import { ArrowRight, Check, Volume2 } from "lucide-react";
import { Wordmark } from "@/components/Mark";
import { langTag } from "@/lib/format";
import { INDIAN_LANGUAGES } from "@/lib/languages";

interface LandingPageProps {
  onStartSignUp: () => void;
  onStartSignIn: () => void;
}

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

const STEPS = [
  {
    num: "01",
    title: "Place your phone",
    body: "Prop it against a water bottle or wall. Pose tracking runs on your device so video stays private and never leaves your browser.",
  },
  {
    num: "02",
    title: "Hear cues mid-set",
    body: "When your knee tracks too far forward or your lower back rounds, MudraCoach speaks a short correction in your language.",
  },
  {
    num: "03",
    title: "Scan notes and log by voice",
    body: "Upload a physio note or blood report to review before adding it to your profile, and dictate sets or soreness hands-free.",
  },
] as const;

const MOVEMENTS = [
  { name: "Squat", detail: "Tracks knee depth and torso angle with tighter limits when right or left knee is flagged" },
  { name: "Pushup", detail: "Checks elbow depth and hip alignment to catch lower-back sag early" },
  { name: "Surya Namaskar", detail: "Guides spine posture and smooth pace through each transition" },
  { name: "Desk posture", detail: "Monitors neck and upper-back tilt during long work sessions" },
] as const;

export default function LandingPage({ onStartSignUp, onStartSignIn }: LandingPageProps) {
  const hindi = INDIAN_LANGUAGES[0];
  const p = POSE;

  return (
    <div className="min-h-dvh bg-page text-ink">
      {/* Quiet sticky header */}
      <header className="sticky top-0 z-30 border-b border-line bg-page/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-4 px-5 sm:px-8">
          <Wordmark />

          <nav className="hidden items-center gap-7 text-sm text-ink-2 md:flex" aria-label="Overview">
            <a href="#how-it-works" className="transition-colors duration-150 hover:text-ink">
              How it works
            </a>
            <a href="#movements" className="transition-colors duration-150 hover:text-ink">
              Movements
            </a>
            <a href="#languages" className="transition-colors duration-150 hover:text-ink">
              Languages
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onStartSignIn}
              className="btn btn-ghost btn-sm"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={onStartSignUp}
              className="btn btn-primary btn-sm"
            >
              Create account
            </button>
          </div>
        </div>
      </header>

      {/* Asymmetric Hero */}
      <section className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-10 px-5 py-12 sm:px-8 lg:grid-cols-12 lg:gap-12 lg:py-20">
        <div className="enter space-y-6 lg:col-span-5">
          <h1 className="text-[36px] font-medium leading-[1.06] tracking-[-0.02em] text-ink sm:text-[52px]">
            A spotter for your next set
          </h1>

          <p className="max-w-[34rem] text-base leading-7 text-ink-2 sm:text-lg">
            Prop your phone on a steady surface. Get live joint-angle cues, physio-safe exercise swaps and Indian
            home-food recovery guidance in ten languages.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button type="button" onClick={onStartSignUp} className="btn btn-primary btn-lg">
              Create free account
              <ArrowRight />
            </button>
            <button type="button" onClick={onStartSignIn} className="btn btn-secondary btn-lg">
              Sign in
            </button>
          </div>

          <ul className="space-y-2 pt-4 text-[13px] text-ink-2">
            <li className="flex items-center gap-2">
              <Check className="text-ink-3" />
              <span>On-device camera tracking; video never leaves your phone or laptop</span>
            </li>
            <li className="flex items-center gap-2">
              <Check className="text-ink-3" />
              <span>Spoken cues across ten Indian languages, tailored to your joints and diet</span>
            </li>
            <li className="flex items-center gap-2">
              <Check className="text-ink-3" />
              <span>Private training log, physio chart scanner and voice journal per account</span>
            </li>
          </ul>
        </div>

        {/* The one bright visual moment: live-styled biomechanical spotter stage */}
        <div className="lg:col-span-7">
          <div
            role="img"
            aria-label="Sample squat tracked by MudraCoach showing knee at 75 degrees, back at 55 degrees, and a Hindi voice cue"
            className="relative aspect-[16/10] w-full overflow-hidden rounded-2xl border border-line bg-stage shadow-float"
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

              <g fontFamily="var(--font-mono), monospace" fontSize="13">
                <rect x="386" y="282" width="84" height="26" rx="6" fill="rgba(20, 19, 17, 0.85)" stroke="rgba(239, 233, 222, 0.16)" />
                <text x="396" y="300" fill="#efe9de">Knee 75°</text>

                <rect x="200" y="226" width="82" height="26" rx="6" fill="rgba(20, 19, 17, 0.85)" stroke="rgba(239, 233, 222, 0.16)" />
                <text x="210" y="244" fill="#efe9de">Back 55°</text>
              </g>
            </svg>

            <div className="pointer-events-none absolute left-4 right-4 top-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 rounded-lg border border-stage-line bg-stage-raised px-3 py-1.5 text-xs text-stage-ink-2">
                <span>Sample squat</span>
                <span className="figure text-stage-ink">7 reps</span>
              </div>
              <div className="flex items-center gap-2 rounded-lg border border-stage-line bg-stage-raised px-3 py-1.5 text-xs text-stage-ink">
                <span className="dot" data-tone="stage-warn" />
                <span>Lift chest slightly on ascent</span>
              </div>
            </div>

            <div className="pointer-events-none absolute bottom-3 left-3 right-3 rounded-lg border border-stage-line bg-stage-raised px-4 py-2.5">
              <div className="flex items-center gap-2 text-xs text-stage-ink-2">
                <Volume2 className="size-3.5" />
                <span>
                  Voice cue · <span lang={langTag(hindi.code)}>{hindi.nativeName}</span>
                </span>
              </div>
              <p lang={langTag(hindi.code)} className="native mt-1 text-sm text-stage-ink">
                {hindi.sampleSquatCue}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="border-t border-line">
        <div className="mx-auto max-w-[1280px] px-5 py-16 sm:px-8">
          <div className="max-w-xl">
            <h2 className="page-title">How it works</h2>
            <p className="page-sub">Built for solo training at home, in a local gym or outdoors</p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {STEPS.map((s) => (
              <div key={s.num} className="card space-y-3 p-6">
                <span className="meta text-accent-ink">{s.num}</span>
                <h3 className="section-title">{s.title}</h3>
                <p className="text-sm leading-6 text-ink-2">{s.body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Movements and Languages */}
      <section id="movements" className="border-t border-line">
        <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-10 px-5 py-16 sm:px-8 lg:grid-cols-12">
          <div className="space-y-4 lg:col-span-6">
            <h2 className="page-title">Four daily movements</h2>
            <p className="page-sub">Joint limits tighten automatically for any area you flag in your profile</p>
            <dl className="divide-y divide-line border-y border-line">
              {MOVEMENTS.map((m) => (
                <div key={m.name} className="py-4">
                  <dt className="text-sm font-medium text-ink">{m.name}</dt>
                  <dd className="mt-1 text-[13px] text-ink-2">{m.detail}</dd>
                </div>
              ))}
            </dl>
          </div>

          <div id="languages" className="space-y-4 lg:col-span-6">
            <h2 className="page-title">Ten Indian languages</h2>
            <p className="page-sub">Spoken coaching cues, translations and code-mixed voice questions</p>
            <div className="grid grid-cols-2 gap-2">
              {INDIAN_LANGUAGES.map((lang) => (
                <div key={lang.code} className="card px-4 py-3">
                  <div lang={langTag(lang.code)} className="native text-sm font-medium text-ink">
                    {lang.nativeName}
                  </div>
                  <div className="text-xs text-ink-3">{lang.name}</div>
                </div>
              ))}
            </div>
            <p className="pt-2 text-xs text-ink-3">
              Every registered account includes a fair daily allowance of live AI coaching calls; on-device joint
              tracking and rep counting remain unlimited.
            </p>
          </div>
        </div>
      </section>

      {/* Bottom CTA + Footer */}
      <section className="border-t border-line">
        <div className="mx-auto flex max-w-[1280px] flex-col items-start justify-between gap-6 px-5 py-14 sm:flex-row sm:items-center sm:px-8">
          <div>
            <h2 className="page-title">Ready for your next set</h2>
            <p className="page-sub">Create your account to save joint preferences, workout sets and voice notes</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={onStartSignUp} className="btn btn-primary btn-lg">
              Create free account
              <ArrowRight />
            </button>
            <button type="button" onClick={onStartSignIn} className="btn btn-secondary btn-lg">
              Sign in
            </button>
          </div>
        </div>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 px-5 py-6 text-[13px] text-ink-3 sm:px-8">
          <span>MudraCoach · Built with Sarvam AI across 10 Indian languages</span>
          <span>Private account history · On-device video processing</span>
        </div>
      </footer>
    </div>
  );
}
