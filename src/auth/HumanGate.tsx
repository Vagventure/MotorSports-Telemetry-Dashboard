/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { API_URL } from '../data/apiUrl';

/* The full-screen "are you human?" page, shown before anything else.
 *
 * Cloudflare's box (Turnstile) checks the browser and gives us a token. We send the token to our server, which asks
 * Cloudflare if it is real and then sets a cookie that lasts a day. The cookie is the real lock: this page only looks
 * after the waiting. We also note in localStorage when the day ends, so a returning visitor goes straight in. */

interface Turnstile {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const STORAGE_KEY = 'human-until';
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_TRIES = 25; // one every 3 seconds: a sleeping server needs up to a minute to wake up

// Private browsing can refuse localStorage. Then the visitor simply sees the check page for a moment.
function passedRecently(): boolean {
  try {
    return Number(localStorage.getItem(STORAGE_KEY)) > Date.now();
  } catch {
    return false;
  }
}
function remember(ms: number) {
  try {
    if (ms > 0) localStorage.setItem(STORAGE_KEY, String(Date.now() + ms));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // nothing to do
  }
}

let scriptPromise: Promise<void> | null = null;
function loadTurnstile(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null; // allow a retry
      script.remove();
      reject(new Error('Could not load the Turnstile script.'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function HumanGate({ children }: { children: React.ReactNode }) {
  const [passed, setPassed] = useState(passedRecently);
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [message, setMessage] = useState('Connecting…');
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0); // "Try again" adds one, which starts everything over
  const box = useRef<HTMLDivElement>(null);

  // 1. Ask our server whether this browser still has to do the check. Keep asking while the server wakes up.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (let i = 0; i < MAX_TRIES && !cancelled; i++) {
        const body = await fetch(`${API_URL}/human`)
          .then((response) => (response.ok ? response.json() : null))
          .catch(() => null);
        if (cancelled) return;
        if (body) {
          if (!body.passed) remember(0); // the note was out of date, or the check was switched on since
          setPassed(body.passed);
          setSiteKey(body.siteKey ?? null);
          return;
        }
        if (i === 1) setMessage('Starting the server. This can take up to a minute…');
        await wait(3000);
      }
      if (cancelled) return;
      setMessage('The server is not answering.');
      setFailed(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  // 2. Show Cloudflare's box, and send its token to our server.
  useEffect(() => {
    if (passed || !siteKey) return;
    let cancelled = false;
    let widgetId: string | undefined;

    const fail = (text: string) => {
      if (cancelled) return;
      setMessage(text);
      setFailed(true);
    };
    const sendToken = async (token: string) => {
      setMessage('Almost there…');
      try {
        const response = await fetch(`${API_URL}/human`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) return fail(body.error ?? 'The check did not finish. Please try again.');
        await wait(600); // long enough to see the green tick
        if (cancelled) return;
        remember(body.expiresIn ? body.expiresIn * 1000 : DAY_MS);
        setPassed(true);
      } catch {
        fail('Cannot reach the server. Check your connection and try again.');
      }
    };

    setMessage('Checking that you are human…');
    loadTurnstile()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return;
        widgetId = window.turnstile.render(box.current, {
          sitekey: siteKey,
          theme: 'dark',
          callback: sendToken,
          'error-callback': () => {
            fail('The check did not work in this browser. Please try again.');
            return true; // we have shown the problem ourselves
          },
        });
      })
      .catch(() => fail('Could not load the check. An ad blocker may be stopping it.'));

    return () => {
      cancelled = true;
      if (widgetId) window.turnstile?.remove(widgetId);
    };
  }, [siteKey, passed, attempt]);

  if (passed) return <>{children}</>;

  const tryAgain = () => {
    setFailed(false);
    setMessage('Connecting…');
    setSiteKey(null);
    setAttempt((n) => n + 1);
  };

  return (
    <main className="min-h-screen bg-[#0A0A0C] text-[#F3F4F6] flex flex-col items-center justify-center gap-6 px-6 text-center">
      <div className="flex items-center gap-3">
        <span className="font-f1-title font-black text-2xl bg-[#E10600] text-white px-3 py-1 rounded">MS</span>
        <span className="font-f1-title font-black text-2xl uppercase">Telemetry</span>
      </div>
      <div>
        <h1 className="font-f1-title text-3xl font-black uppercase tracking-tight">Formation lap</h1>
        <p role="status" className="mt-2 text-sm text-[#9A9AA8]">
          {message}
        </p>
      </div>
      {/* Cloudflare draws its box in here. The fixed height stops the page from jumping when it appears. */}
      <div ref={box} className="min-h-[65px] min-w-[300px] flex items-center justify-center" />
      {failed && (
        <button
          type="button"
          onClick={tryAgain}
          className="bg-[#E10600] hover:bg-[#FF1801] text-white font-bold uppercase tracking-[0.18em] text-xs px-6 py-3 rounded transition-colors"
        >
          Try again
        </button>
      )}
      <p className="text-xs text-[#7A7A88]">A quick check by Cloudflare keeps bots off the track.</p>
    </main>
  );
}
