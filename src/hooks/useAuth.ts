"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "@/lib/api";
import { clearDrafts } from "@/lib/drafts";
import type { ProfilePatch, UserProfile, UserQuota } from "@/lib/types";

export type AuthActionResult = { ok: true; user: UserProfile } | { ok: false; error: string };

export interface UseAuthResult {
  /** The signed-in user, or null when signed out. */
  user: UserProfile | null;
  /** Current account AI call allowance (null when signed out or unavailable). */
  quota: UserQuota | null;
  /** True when the last quota lookup failed while signed in. */
  quotaUnavailable: boolean;
  /** True until the first /api/auth/me check has finished. */
  loading: boolean;
  /** True while a sign-up / sign-in / sign-out / profile request is in flight. */
  busy: boolean;
  /** The last auth or profile error, in plain words. Cleared when the next action starts. */
  error: string | null;
  /** True after the server rejected the session (expired or revoked) until the next sign-in or clearError. */
  sessionExpired: boolean;
  signUp: (input: api.SignUpInput) => Promise<AuthActionResult>;
  signIn: (input: api.SignInInput) => Promise<AuthActionResult>;
  /** True when the account was signed out. */
  signOut: () => Promise<boolean>;
  updateProfile: (patch: ProfilePatch) => Promise<AuthActionResult>;
  /** Re-reads the session and quota from the server. */
  refresh: () => Promise<void>;
  /** Lightweight quota-only refresh after metered AI calls (discards stale responses). */
  refreshQuota: () => Promise<void>;
  clearError: () => void;
}

export function useAuth(): UseAuthResult {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [quota, setQuota] = useState<UserQuota | null>(null);
  const [quotaUnavailable, setQuotaUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  const mountedRef = useRef(true);
  // Each request gets a number; only the newest one may write state (avoids a slow /me overwriting a sign-in).
  const requestRef = useRef(0);
  const quotaReqRef = useRef(0);
  const userIdRef = useRef<string | null>(null);
  userIdRef.current = user?.id ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const signedInRef = useRef(false);
  // Set when the session is found to be gone, so the request that hit it does not overwrite the reason with its own error.
  const expiredRef = useRef(false);

  /** The signed-in user's session is gone: show them as signed out, with the reason. Does nothing when nobody was signed in. */
  const expireSession = useCallback(() => {
    if (!mountedRef.current || !signedInRef.current) return;
    signedInRef.current = false;
    expiredRef.current = true;
    ++requestRef.current;
    setUser(null);
    setQuota(null);
    setBusy(false);
    setSessionExpired(true);
    setError("Your session has expired. Please sign in again.");
  }, []);

  const refresh = useCallback(async () => {
    const id = ++requestRef.current;
    const res = await api.getMe();
    if (!mountedRef.current || id !== requestRef.current) return;
    if (res.ok && !res.data.user && signedInRef.current) {
      // /me answers 200 with no user, not 401, when the session has ended.
      expireSession();
    } else if (res.ok) {
      setUser(res.data.user);
      setQuota(res.data.quota);
      setQuotaUnavailable(Boolean(res.data.user && !res.data.quota));
    } else {
      // Signed-out is `{ user: null }` with HTTP 200, so a failure here is a real server/network problem.
      setError(res.error);
    }
    setLoading(false);
  }, [expireSession]);

  const refreshQuota = useCallback(async () => {
    const forUser = userIdRef.current;
    if (!forUser) return;
    const reqId = ++quotaReqRef.current;
    const authGen = requestRef.current;
    const res = await api.getMe();
    if (!mountedRef.current || reqId !== quotaReqRef.current || authGen !== requestRef.current) return;
    if (userIdRef.current !== forUser) return;
    if (res.ok && res.data.user?.id === forUser) {
      setQuota(res.data.quota);
      setQuotaUnavailable(!res.data.quota);
    } else if (!res.ok) {
      setQuotaUnavailable(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The server said 401 to a signed-in request: the session expired or was revoked elsewhere.
  // Drop to signed-out once, so the app returns to sign-in instead of failing call after call.
  useEffect(() => {
    signedInRef.current = user !== null;
  }, [user]);
  useEffect(() => api.onUnauthorized(expireSession), [expireSession]);

  const run = useCallback(
    async (call: () => Promise<api.ApiResult<{ user: UserProfile }>>): Promise<AuthActionResult> => {
      const id = ++requestRef.current;
      setBusy(true);
      setError(null);
      expiredRef.current = false;
      const res = await call();
      if (!mountedRef.current) return res.ok ? { ok: true, user: res.data.user } : { ok: false, error: res.error };
      setBusy(false);
      setLoading(false);
      if (!res.ok) {
        if (!expiredRef.current) setError(res.error);
        return { ok: false, error: res.error };
      }
      if (id === requestRef.current) {
        setUser(res.data.user);
        setSessionExpired(false);
        const targetId = res.data.user.id;
        const qId = ++quotaReqRef.current;
        void api.getMe().then((me) => {
          if (!mountedRef.current || id !== requestRef.current || qId !== quotaReqRef.current) return;
          if (me.ok && me.data.user?.id === targetId) {
            setQuota(me.data.quota);
            setQuotaUnavailable(!me.data.quota);
          } else if (!me.ok) {
            setQuotaUnavailable(true);
          }
        });
      } else if (userIdRef.current === res.data.user.id) {
        // A newer read overtook this change and may have run before it was stored, so read once more.
        void refresh();
      }
      return { ok: true, user: res.data.user };
    },
    [refresh]
  );

  const signUp = useCallback((input: api.SignUpInput) => run(() => api.signUp(input)), [run]);
  const signIn = useCallback((input: api.SignInInput) => run(() => api.signIn(input)), [run]);
  const updateProfile = useCallback((patch: ProfilePatch) => run(() => api.updateProfile(patch)), [run]);

  const signOut = useCallback(async () => {
    ++requestRef.current;
    setBusy(true);
    setError(null);
    const res = await api.signOut();
    if (res.ok) clearDrafts();
    if (!mountedRef.current) return res.ok;
    setBusy(false);
    setLoading(false);
    if (res.ok) {
      ++quotaReqRef.current;
      setUser(null);
      setQuota(null);
      setQuotaUnavailable(false);
      setSessionExpired(false);
    } else {
      // The cookie may still be set, so the user is not shown as signed out when they might not be.
      setError(`Could not sign out: ${res.error}`);
    }
    return res.ok;
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setSessionExpired(false);
  }, []);

  return {
    user,
    quota,
    quotaUnavailable,
    loading,
    busy,
    error,
    sessionExpired,
    signUp,
    signIn,
    signOut,
    updateProfile,
    refresh,
    refreshQuota,
    clearError,
  };
}
