"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "@/lib/api";
import type { ProfilePatch, UserProfile } from "@/lib/types";

export type AuthActionResult = { ok: true; user: UserProfile } | { ok: false; error: string };

export interface UseAuthResult {
  /** The signed-in user (guest or real account), or null when signed out. */
  user: UserProfile | null;
  /** True until the first /api/auth/me check has finished. */
  loading: boolean;
  /** True while a sign-up / sign-in / guest / sign-out / profile request is in flight. */
  busy: boolean;
  /** The last auth or profile error, in plain words. Cleared when the next action starts. */
  error: string | null;
  /** True after the server rejected the session (expired or revoked) until the next sign-in or clearError. */
  sessionExpired: boolean;
  signUp: (input: api.SignUpInput) => Promise<AuthActionResult>;
  signIn: (input: api.SignInInput) => Promise<AuthActionResult>;
  continueAsGuest: () => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  updateProfile: (patch: ProfilePatch) => Promise<AuthActionResult>;
  /** Re-reads the session from the server. */
  refresh: () => Promise<void>;
  clearError: () => void;
}

export function useAuth(): UseAuthResult {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  const mountedRef = useRef(true);
  // Each request gets a number; only the newest one may write state (avoids a slow /me overwriting a sign-in).
  const requestRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    const id = ++requestRef.current;
    const res = await api.getMe();
    if (!mountedRef.current || id !== requestRef.current) return;
    if (res.ok) {
      setUser(res.data.user);
    } else {
      // Signed-out is `{ user: null }` with HTTP 200, so a failure here is a real server/network problem.
      setError(res.error);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The server said 401 to a signed-in request: the session expired or was revoked elsewhere.
  // Drop to signed-out once, so the app returns to sign-in instead of failing call after call.
  const signedInRef = useRef(false);
  // Set when the 401 arrives, so the request that hit it does not overwrite the reason with its own error.
  const expiredRef = useRef(false);
  useEffect(() => {
    signedInRef.current = user !== null;
  }, [user]);
  useEffect(() => {
    return api.onUnauthorized(() => {
      if (!mountedRef.current || !signedInRef.current) return;
      signedInRef.current = false;
      expiredRef.current = true;
      ++requestRef.current;
      setUser(null);
      setBusy(false);
      setSessionExpired(true);
      setError("Your session has expired. Please sign in again.");
    });
  }, []);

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
      }
      return { ok: true, user: res.data.user };
    },
    []
  );

  const signUp = useCallback((input: api.SignUpInput) => run(() => api.signUp(input)), [run]);
  const signIn = useCallback((input: api.SignInInput) => run(() => api.signIn(input)), [run]);
  const continueAsGuest = useCallback(() => run(() => api.continueAsGuest()), [run]);
  const updateProfile = useCallback((patch: ProfilePatch) => run(() => api.updateProfile(patch)), [run]);

  const signOut = useCallback(async () => {
    ++requestRef.current;
    setBusy(true);
    setError(null);
    const res = await api.signOut();
    if (!mountedRef.current) return;
    setBusy(false);
    setLoading(false);
    if (res.ok) {
      setUser(null);
      setSessionExpired(false);
    } else {
      // The cookie may still be set, so the user is not shown as signed out when they might not be.
      setError(`Could not sign out: ${res.error}`);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setSessionExpired(false);
  }, []);

  return { user, loading, busy, error, sessionExpired, signUp, signIn, continueAsGuest, signOut, updateProfile, refresh, clearError };
}
