"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw, ShieldAlert } from "lucide-react";
import { Wordmark } from "@/components/Mark";
import * as api from "@/lib/api";
import { formatWhen } from "@/lib/format";
import type { UserProfile } from "@/lib/types";

interface AdminDiagnosticsPayload {
  adminEmail: string;
  health: {
    storage: "neon" | "memory";
    connected: boolean;
    tablesReady: boolean;
    missingTables: string[];
    sarvamConfigured: boolean;
  };
  quotaConfig: {
    userDailyLimit: number;
    userLifetimeLimit: number;
    adminDailyLimit: number;
    globalNonAdminDailyLimit: number;
  };
  usage: {
    dateUtc: string;
    totalUsers: number;
    nonAdminCallsToday: number;
    adminCallsToday: number;
    totalCallsLifetime: number;
    users: {
      id: string;
      email: string | null;
      fullName: string;
      isAdmin: boolean;
      callsToday: number;
      callsLifetime: number;
      createdAt: string;
    }[];
  };
}

interface ProbeState {
  product: string;
  mode: string;
  latencyMs: number | null;
  detail: string;
}

export default function AdminDiagnosticsPage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminDiagnosticsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Standalone admin sign-in form state
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signingIn, setSigningIn] = useState(false);

  // Live probe state
  const [probing, setProbing] = useState<string | null>(null);
  const [probes, setProbes] = useState<ProbeState[]>([]);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await api.getMe();
      const current = me.ok ? me.data.user : null;
      setUser(current);

      if (!current || !current.isAdmin) {
        setData(null);
        return;
      }

      const res = await fetch("/api/admin/diagnostics", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error || "Could not load diagnostics.");
        setData(null);
        return;
      }
      setData((await res.json()) as AdminDiagnosticsPayload);
    } catch {
      setError("Could not reach the diagnostics endpoint.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDiagnostics();
  }, [loadDiagnostics]);

  const handleAdminSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    setError(null);
    try {
      const res = await api.signIn({ email: email.trim(), password });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPassword("");
      await loadDiagnostics();
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await api.signOut();
    setUser(null);
    setData(null);
  };

  const runProbe = async (which: "prism" | "chat" | "translate" | "tts") => {
    setProbing(which);
    try {
      if (which === "prism") {
        const r = await api.sarvamPrism({ exercise: "Squat", kneeAngle: 88, backAngle: 61, userNote: "Admin check" });
        if (r.ok) {
          setProbes((prev) => [
            {
              product: "Sarvam Prism",
              mode: r.mode,
              latencyMs: r.latencyMs,
              detail: `Action ${r.data.recommendedAction} · Risk ${Math.round(r.data.injuryRiskProb * 100)}% · Form ${Math.round(r.data.formQualityScore * 100)}%`,
            },
            ...prev.filter((p) => p.product !== "Sarvam Prism"),
          ]);
        }
      } else if (which === "chat") {
        const r = await api.sarvamChat({
          exercise: "Squat",
          languageCode: "hi-IN",
          message: "Give one concise knee-safe squat cue and recovery meal.",
        });
        if (r.ok) {
          setProbes((prev) => [
            {
              product: "Sarvam 105B",
              mode: r.mode,
              latencyMs: r.latencyMs,
              detail: r.data.reply.slice(0, 120),
            },
            ...prev.filter((p) => p.product !== "Sarvam 105B"),
          ]);
        }
      } else if (which === "translate") {
        const r = await api.sarvamTranslate({
          text: "Keep your chest proud and knees tracking over toes.",
          sourceLanguageCode: "en-IN",
          targetLanguageCode: "ta-IN",
        });
        if (r.ok) {
          setProbes((prev) => [
            {
              product: "Mayura Translate",
              mode: r.mode,
              latencyMs: r.latencyMs,
              detail: r.data.translatedText.slice(0, 120),
            },
            ...prev.filter((p) => p.product !== "Mayura Translate"),
          ]);
        }
      } else if (which === "tts") {
        const r = await api.sarvamTts("Kamar seedhi rakho", "hi-IN");
        if (r.ok) {
          setProbes((prev) => [
            {
              product: "Bulbul TTS",
              mode: r.mode,
              latencyMs: r.latencyMs,
              detail: r.data.audioBase64
                ? `Audio ${r.data.audioBase64.length} chars · ${r.data.model ?? "bulbul"}${r.data.cached ? " (cached)" : ""}`
                : r.reason || "No audio returned",
            },
            ...prev.filter((p) => p.product !== "Bulbul TTS"),
          ]);
        }
      }
      await loadDiagnostics();
    } finally {
      setProbing(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-page p-6">
        <p role="status" className="text-[13px] text-ink-2">
          Checking admin access…
        </p>
      </div>
    );
  }

  // Signed out -> Admin Sign-In Gate
  if (!user) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-page p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex items-center justify-between">
            <Wordmark />
            <Link href="/" className="text-[13px] text-ink-2 underline underline-offset-4 hover:text-ink">
              Back to app
            </Link>
          </div>

          <div className="card space-y-5 p-6">
            <div>
              <h1 className="section-title">Admin diagnostics</h1>
              <p className="mt-1 text-[13px] text-ink-2">Sign in with your administrator account to view diagnostics and credit usage</p>
            </div>

            <form onSubmit={handleAdminSignIn} className="space-y-3">
              <div className="space-y-1">
                <label className="label" htmlFor="admin-email">
                  Admin email
                </label>
                <input
                  id="admin-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="field"
                />
              </div>

              <div className="space-y-1">
                <label className="label" htmlFor="admin-password">
                  Password
                </label>
                <input
                  id="admin-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field"
                />
              </div>

              {error && (
                <p role="alert" className="text-[13px] text-bad">
                  {error}
                </p>
              )}

              <button type="submit" disabled={signingIn} className="btn btn-primary btn-lg w-full">
                {signingIn ? "Signing in…" : "Sign in"}
              </button>
            </form>
          </div>
        </div>
      </div>
    );
  }

  // Signed in as a non-admin user -> Strict Access Denied
  if (!user.isAdmin) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-page p-6">
        <div className="card w-full max-w-md space-y-4 p-6">
          <div className="flex items-center gap-3">
            <ShieldAlert className="text-bad" />
            <h1 className="section-title">Admin access required</h1>
          </div>
          <p className="text-sm text-ink-2">
            Diagnostics and API credit telemetry are restricted to the workspace administrator. Signed in as{" "}
            <span className="text-ink">{user.email || user.fullName}</span>.
          </p>
          <div className="flex items-center gap-3 pt-2">
            <Link href="/" className="btn btn-primary">
              <ArrowLeft />
              Return to Spotter
            </Link>
            <button type="button" onClick={handleSignOut} className="btn btn-secondary">
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Authorized Admin Diagnostics Console
  return (
    <div className="min-h-dvh bg-page text-ink">
      <header className="sticky top-0 z-20 border-b border-line bg-page/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center justify-between gap-4 px-5 sm:px-8">
          <div className="flex items-center gap-4">
            <Wordmark />
            <span className="meta">Admin diagnostics</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void loadDiagnostics()} className="btn btn-secondary btn-sm">
              <RefreshCw />
              Refresh
            </button>
            <Link href="/" className="btn btn-secondary btn-sm">
              <ArrowLeft />
              Spotter
            </Link>
            <button type="button" onClick={handleSignOut} className="btn btn-ghost btn-sm">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1280px] space-y-6 px-5 py-8 sm:px-8">
        <div>
          <h1 className="page-title">System diagnostics and credit guard</h1>
          <p className="page-sub">
            Visible only to {data?.adminEmail || user.email} · UTC date {data?.usage.dateUtc ?? "—"}
          </p>
        </div>

        {error && (
          <div role="alert" className="card px-4 py-3 text-[13px] text-bad">
            {error}
          </div>
        )}

        {data && (
          <>
            {/* Top metrics */}
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <div className="card p-4">
                <dt className="text-[13px] text-ink-2">Non-admin calls today</dt>
                <dd className="figure mt-2 text-[28px] leading-none text-ink">
                  {data.usage.nonAdminCallsToday} / {data.quotaConfig.globalNonAdminDailyLimit}
                </dd>
              </div>
              <div className="card p-4">
                <dt className="text-[13px] text-ink-2">Admin calls today</dt>
                <dd className="figure mt-2 text-[28px] leading-none text-ink">
                  {data.usage.adminCallsToday} / {data.quotaConfig.adminDailyLimit}
                </dd>
              </div>
              <div className="card p-4">
                <dt className="text-[13px] text-ink-2">Total registered accounts</dt>
                <dd className="figure mt-2 text-[28px] leading-none text-ink">{data.usage.totalUsers}</dd>
              </div>
              <div className="card p-4">
                <dt className="text-[13px] text-ink-2">Lifetime live AI calls</dt>
                <dd className="figure mt-2 text-[28px] leading-none text-ink">{data.usage.totalCallsLifetime}</dd>
              </div>
            </dl>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Storage & Quota Config */}
              <section className="card space-y-4 p-5 lg:col-span-5">
                <h2 className="section-title">Health and credit limits</h2>
                <dl className="divide-y divide-line text-[13px]">
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Database</dt>
                    <dd className="text-ink">
                      {data.health.storage === "neon" ? "Neon PostgreSQL" : "In-memory"}{" "}
                      ({data.health.connected ? "Connected" : "Disconnected"})
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Schema tables</dt>
                    <dd className="text-ink">{data.health.tablesReady ? "All ready" : `Missing: ${data.health.missingTables.join(", ")}`}</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Sarvam API key</dt>
                    <dd className="text-ink">{data.health.sarvamConfigured ? "Configured" : "Not configured"}</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Per-account daily limit</dt>
                    <dd className="figure text-ink">{data.quotaConfig.userDailyLimit} calls / day</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Per-account lifetime limit</dt>
                    <dd className="figure text-ink">{data.quotaConfig.userLifetimeLimit} calls total</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Guest mode</dt>
                    <dd className="text-ink">Disabled</dd>
                  </div>
                </dl>
              </section>

              {/* Live Sarvam Probes */}
              <section className="card space-y-4 p-5 lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="section-title">Live Sarvam checks</h2>
                    <p className="text-[13px] text-ink-2">Run a single live call on demand to verify upstream responses</p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(["prism", "chat", "translate", "tts"] as const).map((k) => (
                    <button
                      key={k}
                      type="button"
                      disabled={probing !== null}
                      onClick={() => void runProbe(k)}
                      className="btn btn-secondary btn-sm"
                    >
                      {probing === k ? `Testing ${k}…` : `Test ${k}`}
                    </button>
                  ))}
                </div>
                {probes.length === 0 ? (
                  <p className="text-[13px] text-ink-3">No checks run on this visit yet.</p>
                ) : (
                  <div className="divide-y divide-line border-t border-line">
                    {probes.map((p) => (
                      <div key={p.product} className="py-3 text-[13px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex items-center gap-2 font-medium text-ink">
                            <span className="dot" data-tone={p.mode === "live" ? "ok" : "warn"} />
                            {p.product}
                          </span>
                          <span className="meta">
                            {p.mode}
                            {p.latencyMs !== null ? ` · ${p.latencyMs} ms` : ""}
                          </span>
                        </div>
                        <p className="mt-1 pl-4 text-ink-2">{p.detail}</p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>

            {/* Per-account usage ledger */}
            <section className="card p-5">
              <div className="flex items-baseline justify-between">
                <h2 className="section-title">Per-account AI usage</h2>
                <span className="meta">{data.usage.users.length} accounts shown</span>
              </div>
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead className="border-b border-line text-ink-2">
                    <tr>
                      <th className="py-2 pr-4 font-medium">Account</th>
                      <th className="py-2 pr-4 font-medium">Role</th>
                      <th className="py-2 pr-4 text-right font-medium">Today</th>
                      <th className="py-2 pr-4 text-right font-medium">Lifetime</th>
                      <th className="py-2 text-right font-medium">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {data.usage.users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 pr-4">
                          <div className="font-medium text-ink">{u.fullName}</div>
                          <div className="text-xs text-ink-3">{u.email ?? "No email"}</div>
                        </td>
                        <td className="py-2.5 pr-4 text-ink-2">{u.isAdmin ? "Admin" : "User"}</td>
                        <td className="figure py-2.5 pr-4 text-right text-ink">
                          {u.callsToday} / {u.isAdmin ? data.quotaConfig.adminDailyLimit : data.quotaConfig.userDailyLimit}
                        </td>
                        <td className="figure py-2.5 pr-4 text-right text-ink">
                          {u.isAdmin ? u.callsLifetime : `${u.callsLifetime} / ${data.quotaConfig.userLifetimeLimit}`}
                        </td>
                        <td className="meta py-2.5 text-right">{formatWhen(u.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
