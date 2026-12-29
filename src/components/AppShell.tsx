"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Activity, BookOpen, Check, CircleHelp, FileText, Gauge, Languages, Search, UserRound, X } from "lucide-react";
import CommandPalette, { type PaletteCommand } from "@/components/CommandPalette";
import GuidedTour, { TourBoundary } from "@/components/GuidedTour";
import { Wordmark } from "@/components/Mark";
import type { AppTab } from "@/lib/deepLink";
import { initialsOf, langTag, sentenceCase } from "@/lib/format";
import { INDIAN_LANGUAGES, type IndianLanguage } from "@/lib/languages";
import { EXERCISES, type ExerciseName } from "@/lib/pose/rules";
import { markTourDone, TOUR_EVENT, tourDone } from "@/lib/tour";
import type { UserProfile, UserQuota } from "@/lib/types";

interface AppShellProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  exercise: ExerciseName;
  /** Opens Spotter on this movement. */
  onOpenExercise: (exercise: ExerciseName) => void;
  repSound: boolean;
  onToggleRepSound: () => void;
  language: IndianLanguage;
  onLanguageChange: (code: string) => void;
  user: UserProfile;
  quota: UserQuota | null;
  notice: { kind: "info" | "preview" | "error"; text: string } | null;
  onDismissNotice: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "spotter", label: "Spotter", icon: Activity },
  { id: "chart", label: "Scan", icon: FileText },
  { id: "log", label: "Training log", icon: BookOpen },
  { id: "profile", label: "Profile", icon: UserRound },
];

export function Modal({ labelledBy, onClose, className, children }: {
  labelledBy: string;
  onClose: () => void;
  className: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    const trigger = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    dialog.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={labelledBy}
      className={className}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
      }}
    >
      {children}
    </dialog>
  );
}

const NOTICE_TONE = { error: "bad", preview: "warn", info: "ok" } as const;

export default function AppShell({
  activeTab,
  onTabChange,
  exercise,
  onOpenExercise,
  repSound,
  onToggleRepSound,
  language,
  onLanguageChange,
  user,
  quota,
  notice,
  onDismissNotice,
  children,
}: AppShellProps) {
  const [langModalOpen, setLangModalOpen] = useState(false);
  const isAdmin = Boolean(user.isAdmin);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const router = useRouter();

  // The walkthrough. It remembers the screen it was started from, and goes back there when it is finished.
  const [tourFrom, setTourFrom] = useState<AppTab | null>(null);
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const startTour = useCallback(() => {
    // After the frame in which the palette or a menu closes, so nothing pulls the keyboard back out of the tour.
    // Never over a running camera set.
    if (document.querySelector("[data-live-workout]")) return;
    window.requestAnimationFrame(() => setTourFrom((from) => from ?? activeTabRef.current));
  }, []);
  const userId = user.id;
  const closeTour = useCallback(() => {
    markTourDone(userId);
    setTourFrom(null);
  }, [userId]);
  // Finishing or skipping both put the person back on the screen they were on.
  const leaveTour = () => {
    const from = tourFrom ?? "spotter";
    closeTour();
    if (from !== activeTab) onTabChange(from);
    else window.scrollTo({ top: 0 });
  };
  // Once per account on this device, shortly after the app first opens: not over an open dialog or a running camera.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (tourDone(userId) || document.querySelector("dialog[open]") || document.querySelector("[data-live-workout]")) return;
      setTourFrom((from) => from ?? activeTabRef.current);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [userId]);
  useEffect(() => {
    window.addEventListener(TOUR_EVENT, startTour);
    return () => window.removeEventListener(TOUR_EVENT, startTour);
  }, [startTour]);

  // Cmd+K or Ctrl+K opens the palette, and closes it again. Another open dialog keeps the keyboard.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (event.repeat) return;
      setPaletteOpen((open) => !open && !document.querySelector("dialog[open]"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const paletteCommands = (): PaletteCommand[] => [
    ...NAV_ITEMS.map(({ id, label }) => ({
      id: `tab-${id}`,
      group: "Go to",
      label,
      note: activeTab === id ? "Current" : undefined,
      run: () => onTabChange(id),
    })),
    ...(isAdmin
      ? [{ id: "diagnostics", group: "Go to", label: "Diagnostics", keywords: "admin audit usage", run: () => router.push("/diagnostics") }]
      : []),
    ...EXERCISES.map((name) => ({
      id: `move-${name.replace(/\s/g, "-")}`,
      group: "Movements",
      label: sentenceCase(name),
      keywords: "spotter exercise practice",
      note: activeTab === "spotter" && exercise === name ? "Current" : undefined,
      run: () => onOpenExercise(name),
    })),
    ...INDIAN_LANGUAGES.map((l) => ({
      id: `lang-${l.code}`,
      group: "Coaching language",
      label: l.nativeName,
      lang: langTag(l.code),
      keywords: l.name,
      note: [l.name !== l.nativeName && l.name, l.code === language.code && "Current"].filter(Boolean).join(" · ") || undefined,
      run: () => onLanguageChange(l.code),
    })),
    {
      id: "quick-tour",
      group: "Help",
      label: "Take the quick app tour",
      keywords: "walkthrough guide help intro replay tutorial",
      run: startTour,
    },
    {
      id: "rep-sound",
      group: "Settings",
      label: repSound ? "Turn rep sound off" : "Turn rep sound on",
      keywords: "chime audio mute toggle",
      run: onToggleRepSound,
    },
  ];
  const aiCallsLeft = quota
    ? Math.max(
        0,
        quota.limitLifetime !== null
          ? Math.min(quota.limitToday - quota.usedToday, quota.limitLifetime - quota.usedLifetime)
          : quota.limitToday - quota.usedToday
      )
    : null;

  const dismissRef = useRef(onDismissNotice);
  dismissRef.current = onDismissNotice;
  // A confirmation clears itself after a few seconds. An error, or a notice that something fell back, stays until it is dismissed.
  useEffect(() => {
    if (!notice || notice.kind !== "info") return;
    const timer = window.setTimeout(() => dismissRef.current(), 6000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <div className="flex min-h-dvh flex-col bg-page text-ink lg:flex-row">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface focus:p-3">
        Skip to content
      </a>
      {/* Desktop sidebar */}
      <aside className="app-chrome sticky top-0 hidden h-dvh w-60 shrink-0 select-none flex-col border-r border-line p-3 lg:flex">
        <div className="flex h-10 items-center px-3">
          <Wordmark onClick={() => onTabChange("spotter")} />
        </div>

        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          className="nav-row mt-4"
          aria-keyshortcuts="Control+K Meta+K"
        >
          <Search />
          <span className="min-w-0 flex-1 truncate">Search</span>
          <span className="meta">Ctrl K</span>
        </button>

        <nav className="mt-2 flex flex-col gap-0.5" aria-label="Main navigation">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              aria-current={activeTab === id ? "page" : undefined}
              className="nav-row"
            >
              <Icon />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="mt-auto flex flex-col gap-0.5">
          {aiCallsLeft !== null && (
            <button
              type="button"
              onClick={() => onTabChange("profile")}
              className="nav-row"
              title={
                quota && quota.limitLifetime !== null && quota.usedLifetime >= quota.limitLifetime
                  ? "You have used all coach questions on this account. Rep counting and spoken corrections still work."
                  : aiCallsLeft === 0
                  ? "More coach questions tomorrow. Rep counting and spoken corrections still work."
                  : "Rep counting and spoken corrections are always free"
              }
            >
              <span className="dot shrink-0" data-tone={aiCallsLeft <= 3 ? "warn" : "ok"} />
              <span className="min-w-0 flex-1 truncate">AI calls</span>
              <span className="meta">{aiCallsLeft} left</span>
            </button>
          )}

          <button type="button" onClick={startTour} className="nav-row" aria-label="Take a quick tour">
            <CircleHelp />
            <span className="min-w-0 flex-1 truncate">Quick tour</span>
          </button>

          <button
            type="button"
            onClick={() => setLangModalOpen(true)}
            className="nav-row"
            title="Change coaching language"
            data-tour="language-picker"
          >
            <Languages />
            <span lang={langTag(language.code)} className="min-w-0 flex-1 truncate">
              {language.nativeName}
            </span>
            <span className="meta">{language.name}</span>
          </button>

          {isAdmin && (
            <Link
              href="/diagnostics"
              className="nav-row"
              title="Admin diagnostics and credit usage"
            >
              <Gauge />
              <span className="min-w-0 flex-1 truncate">Diagnostics</span>
              <span className="meta">Admin</span>
            </Link>
          )}

          <div className="mt-2 border-t border-line pt-2">
            <button type="button" onClick={() => onTabChange("profile")} className="nav-row" title={user.fullName}>
              <span className="-mx-0.5 flex size-5 shrink-0 items-center justify-center rounded-sm bg-ink text-[11px] font-medium leading-none text-white">
                {initialsOf(user.fullName).charAt(0)}
              </span>
              <span className="min-w-0 flex-1 truncate">{user.fullName}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="app-chrome sticky top-0 z-30 flex min-h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between gap-2 border-b border-line bg-page px-4 pt-[env(safe-area-inset-top)] lg:hidden">
        <Wordmark onClick={() => onTabChange("spotter")} nameClass={isAdmin ? "max-[479px]:hidden" : "max-[379px]:hidden"} />

        <div className="flex items-center gap-2 [&_.btn]:whitespace-nowrap">
          {aiCallsLeft !== null && (
            <button
              type="button"
              onClick={() => onTabChange("profile")}
              className="btn btn-secondary btn-sm"
              aria-label={`${aiCallsLeft} AI calls left`}
            >
              <span className="dot" data-tone={aiCallsLeft <= 3 ? "warn" : "ok"} />
              <span>AI {aiCallsLeft}</span>
            </button>
          )}
          <button type="button" onClick={() => setLangModalOpen(true)} className="btn btn-secondary btn-sm" data-tour="language-picker">
            <Languages className="text-ink-3" />
            <span lang={langTag(language.code)}>{language.nativeName}</span>
          </button>
          <button type="button" onClick={startTour} className="btn btn-secondary btn-sm btn-square" aria-label="Take a quick tour">
            <CircleHelp className="text-ink-3" />
          </button>
          {isAdmin && (
            <Link
              href="/diagnostics"
              className="btn btn-secondary btn-sm"
              aria-label="Admin diagnostics"
            >
              <Gauge className="text-ink-3" />
              <span className="sr-only sm:not-sr-only">Admin</span>
            </Link>
          )}
        </div>
      </header>

      {/* Content */}
      <main id="main-content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] lg:pb-0">
        {notice && (
          <div data-kind={notice.kind} className="app-notice fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 right-4 z-40 sm:left-auto sm:right-6 sm:max-w-md lg:bottom-6">
            <div
              role="status"
              className="card enter flex items-start justify-between gap-3 px-4 py-3 max-lg:items-center max-lg:py-2 text-[13px] text-ink shadow-float"
            >
              <span className="flex items-start gap-2">
                <span className="dot mt-1.5" data-tone={NOTICE_TONE[notice.kind]} />
                <span>{notice.text}</span>
              </span>
              <button
                type="button"
                onClick={onDismissNotice}
                className="btn btn-ghost btn-sm btn-square -my-1 -mr-2"
                aria-label="Dismiss notice"
              >
                <X />
              </button>
            </div>
          </div>
        )}

        <div key={activeTab} className="enter mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 lg:p-8">
          {children}
        </div>

        <footer className="mx-auto hidden w-full max-w-[1440px] items-center justify-between border-t border-line px-8 py-4 text-[13px] text-ink-3 lg:flex">
          <span>MudraCoach · Built with Sarvam AI across 10 Indian languages and English</span>
          {isAdmin ? (
            <Link
              href="/diagnostics"
              className="rounded-sm text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-ink"
            >
              Admin diagnostics
            </Link>
          ) : (
            <span>On-device pose tracking · Private account log</span>
          )}
        </footer>
      </main>

      {/* Mobile tab bar */}
      <nav
        className="app-chrome tabbar safe-pb fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t border-line bg-page pt-2 lg:hidden"
        aria-label="Mobile navigation"
      >
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-12 flex-col items-center justify-center gap-1 text-xs transition-colors duration-150 ${
                active ? "font-medium text-accent-ink" : "text-ink-3"
              }`}
            >
              {active && <span aria-hidden="true" className="absolute -top-1 h-0.5 w-5 rounded-full bg-current" />}
              <Icon />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {paletteOpen && <CommandPalette commands={paletteCommands()} onClose={() => setPaletteOpen(false)} />}

      {tourFrom !== null && (
        <TourBoundary onError={closeTour}>
          <GuidedTour activeTab={activeTab} onTabChange={onTabChange} onSkip={leaveTour} onFinish={leaveTour} />
        </TourBoundary>
      )}

      {/* Language picker */}
      {langModalOpen && (
        <Modal
          labelledBy="lang-title"
          onClose={() => setLangModalOpen(false)}
          className="fixed inset-x-0 bottom-0 mt-auto max-h-[85dvh] w-full max-w-none overflow-hidden rounded-t-2xl border border-line bg-surface text-ink shadow-float backdrop:bg-ink/40 sm:inset-0 sm:m-auto sm:max-w-lg sm:rounded-2xl"
        >
          <div className="flex max-h-[85dvh] flex-col">
            <div className="flex shrink-0 items-start justify-between gap-4 p-5">
              <div>
                <h2 id="lang-title" className="section-title">
                  Coaching language
                </h2>
                <p className="mt-1 text-[13px] text-ink-2">
                  Choose a language for voice cues and supported translations. Spoken cues and the main workout controls change language; some menus stay in English.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLangModalOpen(false)}
                className="btn btn-ghost btn-sm btn-square -mr-2 -mt-1"
                aria-label="Close"
              >
                <X />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 [&>:last-child:nth-child(odd)]:col-span-2 overflow-y-auto overscroll-contain px-5 pb-5">
              {INDIAN_LANGUAGES.map((lang) => {
                const selected = lang.code === language.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      onLanguageChange(lang.code);
                      setLangModalOpen(false);
                    }}
                    className="option"
                  >
                    <span>
                      <span lang={langTag(lang.code)} className="native block text-sm font-medium text-ink">
                        {lang.nativeName}
                      </span>
                      {lang.name !== lang.nativeName && <span className="block text-xs text-ink-3">{lang.name}</span>}
                    </span>
                    {selected && <Check className="text-accent-ink" />}
                  </button>
                );
              })}
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
