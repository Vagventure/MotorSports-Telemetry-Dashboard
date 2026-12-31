/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { API_URL } from '../data/apiUrl';

/**
 * "Who is logged in?" for the whole app.
 *
 * The login token lives in an HttpOnly cookie, so this code never sees it. The browser attaches it to every
 * request to our own server by itself. All we can do is ask the server (GET /api/auth/me) who the cookie belongs to.
 */

export interface User {
  id: number;
  email: string;
  /** A profile picture URL. The server does not send one yet; with Google sign-in it will be the Google account's photo. */
  avatarUrl?: string | null;
}

/** What a failed login gives back: a message for the form. */
export interface LoginResult {
  ok: boolean;
  error?: string;
}

interface AuthState {
  /** The logged-in person, or null when nobody is logged in. */
  user: User | null;
  /** True until the first "who am I?" answer has arrived (so the header does not flash "Sign in" for a logged-in person). */
  loading: boolean;
  /** True when the last login ran out of time (as opposed to the person signing out). The login page shows a notice for it. */
  sessionExpired: boolean;
  login: (email: string, password: string) => Promise<LoginResult>;
  /** Logs in with the "ID token" that Google's button hands the page. The server checks it with Google. */
  loginWithGoogle: (idToken: string) => Promise<LoginResult>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  // The moment this login ends, as a time on THIS computer's clock (milliseconds), or null when nobody is logged in.
  // The server tells us "N seconds left"; we add that to our own clock, so a wrong clock on this computer cannot throw it off.
  const [expiresAt, setExpiresAt] = useState<number | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  // When the site opens, ask the server whether this browser is still logged in (the cookie lasts 7 days).
  useEffect(() => {
    let cancelled = false; // ignore the answer if the page was closed before it arrived
    fetch(`${API_URL}/auth/me`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (cancelled) return;
        setUser(body?.user ?? null);
        setExpiresAt(body ? Date.now() + body.expiresIn * 1000 : null);
      })
      .catch(() => {
        if (!cancelled) setUser(null); // server off: act as logged out
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // THE EXPIRY TIMER. Whenever a login starts (expiresAt gets a value), set an alarm for the moment it ends.
  // When it rings: forget the user, which makes ProtectedRoute send the visitor to /login, and ask the server to
  // delete the cookie. If the person signs out first (or the page closes), the effect's cleanup cancels the alarm.
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = setTimeout(() => {
      setUser(null);
      setExpiresAt(null);
      setSessionExpired(true);
      fetch(`${API_URL}/auth/logout`, { method: 'POST' }).catch(() => {});
    }, Math.max(0, expiresAt - Date.now()));
    return () => clearTimeout(timer);
  }, [expiresAt]);

  // Both ways of logging in end the same way (a cookie plus "N seconds left"), so one helper does the work.
  const sendLogin = useCallback(async (path: string, payload: object): Promise<LoginResult> => {
    try {
      const response = await fetch(`${API_URL}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json().catch(() => ({}));
      if (response.ok) {
        setUser(body.user); // the server also set the cookie on this reply
        setExpiresAt(Date.now() + body.expiresIn * 1000);
        setSessionExpired(false);
        return { ok: true };
      }
      return { ok: false, error: body.error ?? 'Something went wrong on the server. Please try again.' };
    } catch {
      return { ok: false, error: 'Cannot reach the server. Check your connection and try again.' };
    }
  }, []);

  const login = useCallback(
    (email: string, password: string) => sendLogin('/auth/login', { email: email.trim(), password }),
    [sendLogin]
  );
  const loginWithGoogle = useCallback((idToken: string) => sendLogin('/auth/google', { idToken }), [sendLogin]);

  const logout = useCallback(async () => {
    try {
      await fetch(`${API_URL}/auth/logout`, { method: 'POST' }); // the server removes the cookie
    } finally {
      setUser(null);
      setExpiresAt(null); // this also cancels the expiry alarm
    }
  }, []);

  const value = useMemo(
    () => ({ user, loading, sessionExpired, login, loginWithGoogle, logout }),
    [user, loading, sessionExpired, login, loginWithGoogle, logout]
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// Any component calls useAuth() to read the current user or to log in and out.
export function useAuth(): AuthState {
  const state = useContext(AuthContext);
  if (!state) throw new Error('useAuth must be used inside <AuthProvider>');
  return state;
}
