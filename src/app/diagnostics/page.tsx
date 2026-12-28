"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, RefreshCw, ShieldAlert } from "lucide-react";
import { Wordmark } from "@/components/Mark";
import * as api from "@/lib/api";
import { clearDrafts } from "@/lib/drafts";
import { formatTime, formatWhen, IST, sentenceCase } from "@/lib/format";
import type { AuditLog, UserProfile } from "@/lib/types";

interface AdminDiagnosticsPayload {
  adminEmail: string;
  /** When the password confirmation runs out. */
  stepUpUntil: string;
  auditLogs: AuditLog[];
  health: {
    storage: "neon" | "memory";
    connected: boolean;
    tablesReady: boolean;
    missingTables: string[];
    sarvamConfigured: boolean;
    groqConfigured: boolean;
    encryptionConfigured: boolean;
  };
  quotaConfig: {
    userDailyLimit: number;
    userLifetimeLimit: number;
    adminDailyLimit: number;
    globalNonAdminDailyLimit: number;
  };
  usage: {
    dateIst: string;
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

const EVENT_LABELS: Record<string, string> = {
  signup: "Account created",
  signin_failed: "Sign-in failed",
  session_revoked: "Device signed out",
  scan_deleted: "Scan deleted",
  admin_stepup_ok: "Admin password confirmed",
  admin_stepup_failed: "Admin password wrong",
  admin_probe: "Live check run",
};

/** Asks for the admin's password again. Good for 15 minutes on this device. */
function ConfirmPassword({ email, onConfirmed }: { email: string; onConfirmed: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await api.confirmAdmin(password);
    setBusy(false);
    setPassword("");
    if (res.ok) onConfirmed();
    else setError(res.error);
  };

  return (
    <form onSubmit={submit} className="card max-w-md space-y-4 p-6">
      <div>
        <h2 className="section-title">Confirm your password</h2>
        <p className="mt-1 text-[13px] text-ink-2">
          Account data and live checks open for 15 minutes on this device.
        </p>
      </div>
      <input type="email" name="username" autoComplete="username" value={email} readOnly className="hidden" tabIndex={-1} aria-hidden="true" />
      <div className="space-y-1">
        <label htmlFor="admin-password" className="label">
          Password
        </label>
        <input
          id="admin-password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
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
      <button type="submit" disabled={busy || !password} className="btn btn-primary btn-lg">
        {busy ? "Checking" : "Confirm"}
      </button>
    </form>
  );
}

interface ProbeState {
  product: string;
  mode: "running" | "live" | "preview" | "failed";
  latencyMs: number | null;
  detail: string;
  ranAt: string;
}

export default function AdminDiagnosticsPage() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AdminDiagnosticsPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPassword, setNeedsPassword] = useState(false);
  const router = useRouter();

  // Live probe state
  const [probing, setProbing] = useState<string | null>(null);
  const [probes, setProbes] = useState<ProbeState[]>([]);

  const loadDiagnostics = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const me = await api.getMe();
      if (!me.ok) {
        setError(me.error);
        return;
      }
      const current = me.data.user;
      setUser(current);

      if (!current || !current.isAdmin) {
        setData(null);
        return;
      }

      const res = await fetch("/api/admin/diagnostics", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string; code?: string } | null;
        setData(null);
        if (body?.code === "stepup_required") setNeedsPassword(true);
        else setError(body?.error || "Could not load diagnostics.");
        return;
      }
      setNeedsPassword(false);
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

  // Signed out (or the session expired): there is one sign-in form, on the landing page.
  const signedOut = !loading && !user && !error;
  useEffect(() => {
    if (signedOut) router.replace("/?auth=signin&next=/diagnostics");
  }, [signedOut, router]);

  const handleSignOut = async () => {
    const res = await api.signOut();
    if (!res.ok) {
      setError(`Could not sign out: ${res.error}`);
      return;
    }
    clearDrafts();
    router.replace("/");
  };

  const runProbe = async (which: "prism" | "chat" | "translate" | "tts") => {
    const labels = {
      prism: "Sarvam Prism",
      chat: "Sarvam 105B",
      translate: "Mayura Translate",
      tts: "Bulbul TTS",
    } as const;
    const product = labels[which];
    const nowTime = () => formatTime(new Date(), IST);
    const put = (entry: ProbeState) =>
      setProbes((prev) => [entry, ...prev.filter((p) => p.product !== product)]);

    setProbing(which);
    put({ product, mode: "running", latencyMs: null, detail: "Running live check…", ranAt: nowTime() });
    try {
      // The server checks the password confirmation and records the check before anything runs.
      const allowed = await api.startProbe(which);
      if (!allowed.ok) {
        put({ product, mode: "failed", latencyMs: null, detail: allowed.error, ranAt: nowTime() });
        if (allowed.code === "stepup_required") {
          setData(null);
          setNeedsPassword(true);
        }
        return;
      }
      if (which === "prism") {
        const r = await api.sarvamPrism({ exercise: "Squat", kneeAngle: 88, backAngle: 61, userNote: "Admin check" });
        if (r.ok) {
          put({
            product,
            mode: r.mode,
            latencyMs: r.latencyMs,
            detail: `Action ${r.data.recommendedAction} · Risk ${Math.round(r.data.injuryRiskProb * 100)}% · Form ${Math.round(r.data.formQualityScore * 100)}%${r.reason ? ` · ${r.reason}` : ""}`,
            ranAt: nowTime(),
          });
        } else {
          put({ product, mode: "failed", latencyMs: null, detail: r.error, ranAt: nowTime() });
        }
      } else if (which === "chat") {
        const r = await api.sarvamChat({
          exercise: "Squat",
          languageCode: "hi-IN",
          message: "Give one concise knee-safe squat cue and recovery meal.",
        });
        if (r.ok) {
          put({
            product,
            mode: r.mode,
            latencyMs: r.latencyMs,
            detail: r.reason ? `${r.reason} · ${r.data.reply.slice(0, 100)}` : r.data.reply.slice(0, 120),
            ranAt: nowTime(),
          });
        } else {
          put({ product, mode: "failed", latencyMs: null, detail: r.error, ranAt: nowTime() });
        }
      } else if (which === "translate") {
        const r = await api.sarvamTranslate({
          text: "Keep your chest proud and knees tracking over toes.",
          sourceLanguageCode: "en-IN",
          targetLanguageCode: "ta-IN",
        });
        if (r.ok) {
          put({
            product,
            mode: r.mode,
            latencyMs: r.latencyMs,
            detail: r.reason ? `${r.reason} · ${r.data.translatedText.slice(0, 100)}` : r.data.translatedText.slice(0, 120),
            ranAt: nowTime(),
          });
        } else {
          put({ product, mode: "failed", latencyMs: null, detail: r.error, ranAt: nowTime() });
        }
      } else if (which === "tts") {
        const r = await api.sarvamTts("Kamar seedhi rakho", "hi-IN");
        if (r.ok) {
          put({
            product,
            mode: r.mode,
            latencyMs: r.latencyMs,
            detail: r.data.audioBase64
              ? `Audio ${r.data.audioBase64.length} chars · ${r.data.model ?? "bulbul"}${r.data.cached ? " (cached)" : ""}`
              : r.reason || "No audio returned",
            ranAt: nowTime(),
          });
        } else {
          put({ product, mode: "failed", latencyMs: null, detail: r.error, ranAt: nowTime() });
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

  // Signed out -> sent to the sign-in form (see the effect above). A failed session check can be retried.
  if (!user) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-page p-6">
        <Wordmark />
        {error ? (
          <div className="card w-full max-w-sm space-y-3 p-6">
            <p role="alert" className="text-sm text-bad">
              {error}
            </p>
            <button type="button" onClick={() => void loadDiagnostics()} className="btn btn-primary">
              Try again
            </button>
          </div>
        ) : (
          <p role="status" className="text-[13px] text-ink-2">
            Taking you to sign in…
          </p>
        )}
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
            <span className="wrap-anywhere text-ink">{user.email || user.fullName}</span>.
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
      <header className="sticky top-0 z-20 border-b border-line bg-page/95 pt-[env(safe-area-inset-top)] backdrop-blur-xs">
        <div className="mx-auto flex min-h-16 max-w-[1280px] flex-wrap items-center justify-between gap-3 px-5 py-2 sm:px-8">
          <div className="flex items-center gap-3">
            <Wordmark />
            <span className="meta">Admin diagnostics</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
          <h1 className="page-title">System health and AI usage</h1>
          <p className="page-sub wrap-anywhere">
            Visible only to {data?.adminEmail || user.email}
            {data && ` · IST date ${data.usage.dateIst} (resets at 00:00 IST) · Open until ${formatTime(data.stepUpUntil, IST)} IST`}
          </p>
        </div>

        {error && (
          <div role="alert" className="card px-4 py-3 text-[13px] text-bad">
            {error}
          </div>
        )}

        {needsPassword && !data && <ConfirmPassword email={user.email ?? ""} onConfirmed={() => void loadDiagnostics()} />}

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
                <dt className="text-[13px] text-ink-2">AI calls, all time</dt>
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
                    <dt className="text-ink-2">Groq API key (warnings and summaries)</dt>
                    <dd className="text-ink">{data.health.groqConfigured ? "Configured" : "Not configured"}</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Encryption of scans and physio notes</dt>
                    <dd className="text-ink">{data.health.encryptionConfigured ? "On" : "Off, no key set"}</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Burst limit (per user)</dt>
                    <dd className="figure text-ink">6 calls / 10 min</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Per-account daily limit</dt>
                    <dd className="figure text-ink">{data.quotaConfig.userDailyLimit} calls / day</dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Per-account lifetime limit</dt>
                    <dd className="figure text-ink">{data.quotaConfig.userLifetimeLimit} calls total</dd>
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
                  {(
                    [
                      ["prism", "Test Prism"],
                      ["chat", "Test 105B"],
                      ["translate", "Test Mayura"],
                      ["tts", "Test Bulbul"],
                    ] as const
                  ).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      disabled={probing !== null}
                      onClick={() => void runProbe(k)}
                      className="btn btn-secondary btn-sm"
                    >
                      {probing === k ? "Testing…" : label}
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
                            <span
                              className="dot"
                              data-tone={p.mode === "live" ? "ok" : p.mode === "failed" ? "bad" : p.mode === "preview" ? "warn" : undefined}
                            />
                            {p.product}
                          </span>
                          <span className="meta">
                            {p.mode === "live" ? "Live response" : p.mode === "preview" ? "Fallback" : p.mode === "failed" ? "Failed" : "Running"}
                            {p.latencyMs !== null ? ` · ${p.latencyMs} ms` : ""} · {p.ranAt}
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
                <table aria-label="Per-account AI usage" className="w-full text-left text-[13px]">
                  <thead className="border-b border-line text-ink-2">
                    <tr>
                      <th scope="col" className="py-2 pr-4 font-medium">Account</th>
                      <th scope="col" className="py-2 pr-4 font-medium">Role</th>
                      <th scope="col" className="py-2 pr-4 text-right font-medium">Today</th>
                      <th scope="col" className="py-2 pr-4 text-right font-medium">Lifetime</th>
                      <th scope="col" className="py-2 text-right font-medium">Joined</th>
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
                        <td className="meta py-2.5 text-right">{formatWhen(u.createdAt, IST)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card p-5">
              <div className="flex items-baseline justify-between gap-3">
                <h2 className="section-title">Recent security events</h2>
                <span className="meta">Times in IST · kept 90 days</span>
              </div>
              {data.auditLogs.length === 0 ? (
                <p className="mt-2 text-[13px] text-ink-3">No events yet.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table aria-label="Recent security events" className="w-full text-left text-[13px]">
                    <thead className="border-b border-line text-ink-2">
                      <tr>
                        <th scope="col" className="py-2 pr-4 font-medium">When</th>
                        <th scope="col" className="py-2 pr-4 font-medium">Event</th>
                        <th scope="col" className="py-2 pr-4 font-medium">Account</th>
                        <th scope="col" className="py-2 pr-4 font-medium">Address</th>
                        <th scope="col" className="py-2 font-medium">Detail</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {data.auditLogs.map((a) => (
                        <tr key={a.id}>
                          <td className="meta whitespace-nowrap py-2.5 pr-4">{formatWhen(a.createdAt, IST)}</td>
                          <td className="whitespace-nowrap py-2.5 pr-4 text-ink">{EVENT_LABELS[a.eventType] ?? sentenceCase(a.eventType.replace(/_/g, " "))}</td>
                          <td className="py-2.5 pr-4 text-ink-2">{a.actor ?? "—"}</td>
                          <td className="meta whitespace-nowrap py-2.5 pr-4">{a.ipHint ?? "—"}</td>
                          <td className="py-2.5 text-ink-2">{a.detail ?? "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
