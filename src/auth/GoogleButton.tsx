/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useRef, useState } from 'react';
import { API_URL } from '../data/apiUrl';
import { useAuth } from './AuthContext';

/**
 * The "Sign in with Google" button.
 *
 * Google supplies the button itself (a small script from accounts.google.com draws it) and runs the popup where
 * the person picks an account. When they finish, Google calls our function with an "ID token", which we pass to our
 * server (through useAuth().loginWithGoogle). The server verifies it and sets the same login cookie as a password login.
 *
 * Shows nothing at all if the server has no GOOGLE_CLIENT_ID, so the site works the same without Google set up.
 */

// The small part of Google's script that we use. (Its full types are not installed, so we describe just this.)
interface GoogleIdentity {
  accounts: {
    id: {
      initialize: (options: { client_id: string; callback: (response: { credential?: string }) => void }) => void;
      renderButton: (element: HTMLElement, options: Record<string, string | number>) => void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleIdentity;
  }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client';

// Loads Google's script once, however many times a button appears.
let scriptPromise: Promise<void> | null = null;
function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null; // allow a retry next time
      reject(new Error('Could not load the Google sign-in script.'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

interface GoogleButtonProps {
  mode: 'login' | 'register';
  /** Called with a message when Google sign-in fails, and with '' when a new attempt starts. */
  onError: (message: string) => void;
}

export default function GoogleButton({ mode, onError }: GoogleButtonProps) {
  const { loginWithGoogle } = useAuth();
  const holder = useRef<HTMLDivElement>(null);
  const [clientId, setClientId] = useState<string | null>(null);

  // Ask our server for the client id. A 404 means Google sign-in is not set up: show nothing.
  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/auth/google/config`)
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => {
        if (!cancelled && body?.clientId) setClientId(body.clientId);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  // With the id, load Google's script and let it draw its button inside our empty box.
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    loadGoogleScript()
      .then(() => {
        if (cancelled || !holder.current || !window.google) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: async ({ credential }) => {
            onError('');
            if (!credential) return onError('Google sign-in did not finish. Please try again.');
            const result = await loginWithGoogle(credential);
            if (!result.ok) onError(result.error ?? 'Google sign-in failed. Please try again.');
            // On success the user is set, and AuthPage sends the visitor to the home page by itself.
          },
        });
        window.google.accounts.id.renderButton(holder.current, {
          theme: 'filled_black',
          size: 'large',
          shape: 'rectangular',
          text: mode === 'register' ? 'signup_with' : 'signin_with',
          width: 320,
        });
      })
      .catch((err: Error) => {
        if (!cancelled) onError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [clientId, mode, loginWithGoogle, onError]);

  if (!clientId) return null;

  return (
    <div>
      <div className="flex items-center gap-3 my-1 text-[11px] uppercase tracking-[0.18em] text-[#666677]">
        <span className="flex-1 h-px bg-[#30303C]" />
        or
        <span className="flex-1 h-px bg-[#30303C]" />
      </div>
      <div ref={holder} className="flex justify-center mt-4 min-h-[44px]" />
    </div>
  );
}
