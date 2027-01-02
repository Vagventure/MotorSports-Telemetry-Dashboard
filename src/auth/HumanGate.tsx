/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { API_URL } from '../data/apiUrl';
import './gate.css';

/* The full-screen "are you human?" page, shown before anything else.
 *
 * Cloudflare's box (Turnstile) checks the browser and gives us a token. We send the token to our server, which asks
 * Cloudflare if it is real and then sets a cookie that lasts a day. The cookie is the real lock: this page only looks
 * after the waiting. We also note in localStorage when the day ends, so a returning visitor goes straight in.
 *
 * The five start lights show real progress: each step that finishes lights more of them, and passing puts them out. */

type Phase = 'connecting' | 'loading' | 'checking' | 'verifying' | 'ready' | 'open' | 'failed';
const PHASES: Record<Phase, { title: string; lit: number }> = {
  connecting: { title: 'On the grid', lit: 0 }, // waiting for our server
  loading: { title: 'Formation lap', lit: 1 }, // our server answered, Cloudflare's box is loading
  checking: { title: 'Formation lap', lit: 2 }, // the box is checking the browser
  verifying: { title: 'Formation lap', lit: 3 }, // our server asks Cloudflare if the token is real
  ready: { title: 'Get ready', lit: 5 },
  open: { title: 'Lights out', lit: 0 }, // the page fades away
  failed: { title: 'Red flag', lit: 0 },
};

// The outline of Suzuka, the circuit the home page opens with (from public/home/home.json)
const SUZUKA =
  'M540 165Q567 133 591 105Q614 77 638 50Q661 22 685 -5Q709 -33 733 -61Q756 -89 780 -116Q803 -144 827 -172Q851 -200 875 -227Q898 -255 922 -283Q945 -311 968 -340Q990 -369 994 -404Q997 -440 981 -471Q965 -503 930 -504Q895 -506 873 -478Q850 -451 832 -419Q813 -388 788 -362Q762 -336 727 -329Q691 -322 662 -302Q633 -283 622 -248Q611 -213 589 -186Q566 -159 531 -153Q495 -147 462 -133Q429 -119 415 -87Q401 -55 414 -21Q426 13 427 48Q427 83 399 106Q371 128 337 140Q302 151 266 153Q230 154 196 143Q161 132 132 111Q102 90 80 61Q58 32 35 4Q12 -25 -20 -40Q-52 -55 -88 -59Q-124 -64 -153 -48Q-182 -32 -188 4Q-195 40 -202 76Q-210 111 -217 147Q-225 183 -229 219Q-234 255 -223 290Q-212 324 -211 357Q-210 390 -234 369Q-259 348 -278 317Q-297 286 -319 258Q-341 229 -372 210Q-403 191 -439 187Q-476 183 -512 187Q-548 191 -582 203Q-617 214 -649 231Q-682 247 -709 272Q-736 296 -754 327Q-773 358 -787 392Q-802 425 -819 457Q-837 489 -870 501Q-903 513 -938 504Q-973 495 -986 464Q-999 432 -980 401Q-962 370 -933 348Q-905 325 -875 305Q-845 284 -813 266Q-782 247 -749 230Q-717 213 -683 199Q-650 185 -615 173Q-581 160 -546 149Q-512 137 -477 126Q-443 114 -408 103Q-374 91 -339 80Q-305 68 -270 56Q-236 44 -201 33Q-166 22 -130 26Q-95 30 -62 46Q-30 62 0 84Q29 105 56 130Q82 155 108 181Q134 206 163 228Q192 249 225 239Q258 229 288 250Q317 270 353 271Q389 272 423 258Q457 244 485 221Q512 197 540 165Z';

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
  const [phase, setPhase] = useState<Phase>('connecting');
  const [gone, setGone] = useState(passed); // true once this page has faded away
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
          setGone(body.passed);
          setSiteKey(body.siteKey ?? null);
          return;
        }
        if (i === 1) setMessage('Starting the server. This can take up to a minute…');
        await wait(3000);
      }
      if (cancelled) return;
      setMessage('The server is not answering.');
      setPhase('failed');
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
      setPhase('failed');
    };
    const sendToken = async (token: string) => {
      setPhase('verifying');
      setMessage('Almost there…');
      try {
        const response = await fetch(`${API_URL}/human`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ token }),
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) return fail(body.error ?? 'The check did not finish. Please try again.');
        remember(body.expiresIn ? body.expiresIn * 1000 : DAY_MS);
        if (cancelled) return;
        setPhase('ready');
        setMessage('You are through.');
        await wait(900); // all five lights on
        if (cancelled) return;
        setPhase('open');
        setPassed(true); // the site appears behind this page while it fades
      } catch {
        fail('Cannot reach the server. Check your connection and try again.');
      }
    };

    setPhase('loading');
    setMessage('Checking that you are human…');
    loadTurnstile()
      .then(() => {
        if (cancelled || !box.current || !window.turnstile) return;
        setPhase('checking');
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

  // 3. Take this page away once it has faded.
  useEffect(() => {
    if (phase !== 'open') return;
    const timer = setTimeout(() => setGone(true), 500);
    return () => clearTimeout(timer);
  }, [phase]);

  // The next light to come on glows while we wait for it.
  const { title, lit } = PHASES[phase];
  const waiting = phase === 'connecting' || phase === 'loading' || phase === 'checking';

  const tryAgain = () => {
    setPhase('connecting');
    setMessage('Connecting…');
    setSiteKey(null);
    setAttempt((n) => n + 1);
  };

  return (
    <>
      {passed && children}
      {!gone && (
        <main className="gate" data-phase={phase}>
          <svg className="gate-track" viewBox="-1040 -560 2080 1120" aria-hidden="true">
            <path className="gate-road" d={SUZUKA} />
            <path className="gate-trace" d={SUZUKA} pathLength={100} />
          </svg>
          <div className="gate-brand">
            <span>MS</span> Telemetry
          </div>
          <div className="gate-body">
            <div className="gate-lights" aria-hidden="true">
              {[0, 1, 2, 3, 4].map((n) => (
                <span
                  key={n}
                  className="gate-light"
                  style={{ '--i': n } as React.CSSProperties}
                  data-on={n < lit}
                  data-next={waiting && n === lit}
                >
                  <i />
                  <i />
                </span>
              ))}
            </div>
            <h1 className="gate-title">{title}</h1>
            <p role="status" className="gate-status">
              {message}
            </p>
            <div ref={box} className="gate-box" />
            {phase === 'failed' && (
              <button type="button" onClick={tryAgain} className="gate-retry">
                Try again
              </button>
            )}
          </div>
        </main>
      )}
    </>
  );
}
