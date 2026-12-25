"use client";

import React, { useState } from "react";
import { Activity, BookOpen, Check, FileText, Gauge, Languages, UserRound, X } from "lucide-react";
import { Wordmark } from "@/components/Mark";
import { initialsOf, langTag } from "@/lib/format";
import { INDIAN_LANGUAGES, type IndianLanguage } from "@/lib/languages";
import type { UserProfile } from "@/lib/types";

export type AppTab = "spotter" | "chart" | "log" | "profile";

interface AppShellProps {
  activeTab: AppTab;
  onTabChange: (tab: AppTab) => void;
  language: IndianLanguage;
  onLanguageChange: (code: string) => void;
  user: UserProfile;
  liveProductCount: number;
  onOpenJudgeDrawer: () => void;
  notice: { kind: "info" | "preview" | "error"; text: string } | null;
  onDismissNotice: () => void;
  children: React.ReactNode;
}

const NAV_ITEMS: { id: AppTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "spotter", label: "Spotter", icon: Activity },
  { id: "chart", label: "Chart", icon: FileText },
  { id: "log", label: "Log", icon: BookOpen },
  { id: "profile", label: "Profile", icon: UserRound },
];

const NOTICE_TONE = { error: "bad", preview: "warn", info: "ok" } as const;

export default function AppShell({
  activeTab,
  onTabChange,
  language,
  onLanguageChange,
  user,
  liveProductCount,
  onOpenJudgeDrawer,
  notice,
  onDismissNotice,
  children,
}: AppShellProps) {
  const [langModalOpen, setLangModalOpen] = useState(false);
  const liveMeta = liveProductCount > 0 ? `${liveProductCount} live` : null;

  return (
    <div className="flex min-h-dvh flex-col bg-page text-ink lg:flex-row">
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 select-none flex-col border-r border-line p-3 lg:flex">
        <button
          type="button"
          onClick={() => onTabChange("spotter")}
          className="flex h-10 items-center rounded-lg px-3 text-left"
          title="MudraCoach"
        >
          <Wordmark />
        </button>

        <nav className="mt-4 flex flex-col gap-0.5" aria-label="Main navigation">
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
          <button
            type="button"
            onClick={() => setLangModalOpen(true)}
            className="nav-row"
            title="Change coaching language"
          >
            <Languages />
            <span lang={langTag(language.code)} className="min-w-0 flex-1 truncate">
              {language.nativeName}
            </span>
            <span className="meta">{language.name}</span>
          </button>

          <button
            type="button"
            onClick={onOpenJudgeDrawer}
            className="nav-row"
            title="Prism scores, Sarvam API status and storage health"
          >
            <Gauge />
            <span className="min-w-0 flex-1 truncate">Under the hood</span>
            {liveMeta && <span className="meta">{liveMeta}</span>}
          </button>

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
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-page px-4 lg:hidden">
        <Wordmark />

        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setLangModalOpen(true)} className="btn btn-secondary btn-sm">
            <Languages className="text-ink-3" />
            <span lang={langTag(language.code)}>{language.nativeName}</span>
          </button>
          <button
            type="button"
            onClick={onOpenJudgeDrawer}
            className="btn btn-secondary btn-sm"
            aria-label="Under the hood"
          >
            <Gauge className="text-ink-3" />
            {liveMeta && <span className="meta">{liveProductCount}</span>}
          </button>
        </div>
      </header>

      {/* Content */}
      <main className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-0">
        {notice && (
          <div className="fixed bottom-20 left-4 right-4 z-40 sm:left-auto sm:right-6 sm:max-w-md lg:bottom-6">
            <div
              role="status"
              className="card enter flex items-start justify-between gap-3 px-4 py-3 text-[13px] text-ink shadow-float"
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
          <span>MudraCoach · Built with Sarvam AI across 10 Indian languages</span>
          <button
            type="button"
            onClick={onOpenJudgeDrawer}
            className="rounded-sm text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:text-ink"
          >
            Inspect Prism and Sarvam telemetry
          </button>
        </footer>
      </main>

      {/* Mobile tab bar */}
      <nav
        className="tabbar safe-pb fixed bottom-0 left-0 right-0 z-30 grid grid-cols-4 border-t border-line bg-page pt-2 lg:hidden"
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
              className={`flex min-h-12 flex-col items-center justify-center gap-1 text-xs transition-colors duration-150 ${
                active ? "font-medium text-accent-ink" : "text-ink-3"
              }`}
            >
              <Icon />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Language picker */}
      {langModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4"
          onClick={() => setLangModalOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="lang-title"
            className="enter w-full space-y-5 rounded-t-2xl border border-line bg-surface p-6 shadow-float sm:max-w-lg sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id="lang-title" className="section-title">
                  Coaching language
                </h2>
                <p className="mt-1 text-[13px] text-ink-2">
                  Voice cues, prompts and translations switch to the language you pick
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

            <div className="grid grid-cols-2 gap-2">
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
                      <span className="block text-xs text-ink-3">{lang.name}</span>
                    </span>
                    {selected && <Check className="text-accent-ink" />}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
