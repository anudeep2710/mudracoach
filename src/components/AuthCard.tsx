"use client";

import React, { useEffect, useRef, useState } from "react";
import type { AuthActionResult } from "@/hooks/useAuth";

export type AuthMode = "signup" | "signin";

interface AuthCardProps {
  /** Which form is showing. Owned by the page, so it follows the URL (?auth=signin | signup). */
  mode: AuthMode;
  onModeChange: (mode: AuthMode) => void;
  busy: boolean;
  /** The last server-side auth error (wrong password, duplicate email, expired session...). */
  error: string | null;
  /** Changes whenever the visitor asks for the form (header buttons, a /login link): scroll to it and focus it. */
  focusRequest: number;
  onSignIn: (input: { email: string; password: string }) => Promise<AuthActionResult>;
  onSignUp: (input: { email: string; password: string; fullName: string }) => Promise<AuthActionResult>;
  onClearError: () => void;
}

type AuthField = "name" | "email" | "password";
type FieldErrors = Partial<Record<AuthField, string>>;

const COPY = {
  signup: {
    title: "Create your account",
    sub: "Free to start. Your language, joint limits and training log are saved to your account.",
    submit: "Create account",
    pending: "Creating account…",
  },
  signin: {
    title: "Welcome back",
    sub: "Sign in to pick up where your last set left off.",
    submit: "Sign in",
    pending: "Signing in…",
  },
} as const;

/** The one sign-up / sign-in form. It lives in the landing page hero; there is no separate auth screen. */
export default function AuthCard({
  mode,
  onModeChange,
  busy,
  error,
  focusRequest,
  onSignIn,
  onSignUp,
  onClearError,
}: AuthCardProps) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pending, setPending] = useState(false);

  const cardRef = useRef<HTMLElement | null>(null);
  const locked = busy || pending;
  const copy = COPY[mode];

  // The visitor asked for the form: bring it into view and put the cursor in its first field.
  useEffect(() => {
    if (focusRequest === 0) return;
    const card = cardRef.current;
    if (!card) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    card.scrollIntoView({ block: "center", behavior: reduceMotion ? "auto" : "smooth" });
    card.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    // `mode` is a dependency because the form may still be switching when the request arrives:
    // once the new form has rendered, its own first field (name for sign-up) takes the focus.
  }, [focusRequest, mode]);

  const switchMode = (next: AuthMode) => {
    if (next === mode || locked) return;
    setFieldErrors({});
    onModeChange(next);
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (locked) return;
    onClearError();

    const errors: FieldErrors = {};
    if (mode === "signup" && !fullName.trim()) errors.name = "Enter your name";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = "Enter a valid email address";
    if (!password) errors.password = "Enter your password";
    else if (mode === "signup" && password.trim().length < 8) {
      errors.password = "Use at least 8 characters, not counting spaces at the ends";
    }
    setFieldErrors(errors);
    const firstError = (["name", "email", "password"] as const).find((field) => errors[field]);
    if (firstError) {
      e.currentTarget.querySelector<HTMLInputElement>(`#auth-${firstError}`)?.focus();
      return;
    }

    setPending(true);
    try {
      if (mode === "signup") {
        await onSignUp({ email: email.trim(), password, fullName: fullName.trim() });
      } else {
        await onSignIn({ email: email.trim(), password });
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <section
      ref={cardRef}
      id="get-started"
      aria-labelledby="auth-title"
      className="card w-full scroll-mt-24 space-y-5 rounded-2xl p-6 shadow-float sm:p-8"
    >
      <div className="seg flex w-full" role="group" aria-label="Sign up or sign in">
        <button
          type="button"
          className="flex-1"
          disabled={locked}
          aria-pressed={mode === "signup"}
          onClick={() => switchMode("signup")}
        >
          Sign up
        </button>
        <button
          type="button"
          className="flex-1"
          disabled={locked}
          aria-pressed={mode === "signin"}
          onClick={() => switchMode("signin")}
        >
          Sign in
        </button>
      </div>

      <div>
        <h2 id="auth-title" className="text-xl font-medium leading-7 text-ink">
          {copy.title}
        </h2>
        <p className="mt-1 text-[13px] leading-5 text-ink-2">{copy.sub}</p>
      </div>

      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        {mode === "signup" && (
          <div className="space-y-1">
            <label className="label" htmlFor="auth-name">
              Your name
            </label>
            <input
              id="auth-name"
              type="text"
              autoComplete="name"
              required
              maxLength={80}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? "auth-name-error" : undefined}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="field"
            />
            {fieldErrors.name && (
              <p id="auth-name-error" role="alert" className="text-[13px] text-bad">
                {fieldErrors.name}
              </p>
            )}
          </div>
        )}

        <div className="space-y-1">
          <label className="label" htmlFor="auth-email">
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            inputMode="email"
            autoComplete="email"
            required
            maxLength={254}
            aria-invalid={Boolean(fieldErrors.email)}
            aria-describedby={fieldErrors.email ? "auth-email-error" : undefined}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="field"
          />
          {fieldErrors.email && (
            <p id="auth-email-error" role="alert" className="text-[13px] text-bad">
              {fieldErrors.email}
            </p>
          )}
        </div>

        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-3">
            <label className="label" htmlFor="auth-password">
              Password
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              aria-pressed={showPassword}
              className="-my-3 rounded-sm py-3 pl-4 text-[13px] text-ink-2 underline decoration-line-strong underline-offset-4 hover:text-ink"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
          <input
            id="auth-password"
            type={showPassword ? "text" : "password"}
            autoComplete={mode === "signup" ? "new-password" : "current-password"}
            required
            maxLength={mode === "signup" ? 200 : undefined}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              [mode === "signup" && "auth-password-hint", fieldErrors.password && "auth-password-error"]
                .filter(Boolean)
                .join(" ") || undefined
            }
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="field"
          />
          {mode === "signup" && !fieldErrors.password && (
            <p id="auth-password-hint" className="text-[13px] text-ink-2">
              Use at least 8 characters
            </p>
          )}
          {fieldErrors.password && (
            <p id="auth-password-error" role="alert" className="text-[13px] text-bad">
              {fieldErrors.password}
            </p>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-lg border border-bad/30 bg-bad/5 px-3 py-2 text-[13px] text-bad">
            {error}
          </p>
        )}

        <button type="submit" disabled={locked} className="btn btn-primary btn-lg w-full">
          {pending ? copy.pending : copy.submit}
        </button>
      </form>
    </section>
  );
}
