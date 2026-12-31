/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * The "blackout" pass that plays when the visitor switches between F1, MotoGP, GT3 and Formula E.
 *
 * How it works (the rules come from the clips' own integration notes):
 *   - One transparent <video> sits on top of the whole site. It is mounted ONCE, above the routes, so changing the page
 *     underneath does not remove it.
 *   - The clip for the DESTINATION sport plays once, muted. Halfway through (0.5 s) the screen is fully covered, so
 *     that is the moment we change the page. We read the video's own clock (mediaTime) instead of a timer, so a slow
 *     download or a dropped frame cannot make the page change early or late.
 *   - A newer click cancels the older one (every run gets a number, and an older run stops when it is no longer newest).
 *   - Reduced motion, a browser that cannot show a transparent WebM, or any playback problem: switch straight away.
 */

export type SportId = 'f1' | 'motogp' | 'gt3' | 'formulae';

const CLIPS: Record<SportId, string> = {
  f1: '/transitions/f1-blackout.webm',
  motogp: '/transitions/motogp-blackout.webm',
  gt3: '/transitions/gt3-blackout.webm',
  formulae: '/transitions/formula-e-blackout.webm',
};

const COMMIT_AT_SECONDS = 0.5; // the page changes when the video's own clock passes this
const FAILSAFE_MS = 2500; // if the video has not got there by now (stalled), change the page anyway

// Which sport a path belongs to: "/motogp/standings" -> "motogp". Anything else (home, login...) -> null.
function sportOf(pathname: string): SportId | null {
  const first = pathname.split('/')[1];
  return first in CLIPS ? (first as SportId) : null;
}

function canShowTransition(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  const probe = document.createElement('video');
  if (!probe.canPlayType('video/webm; codecs="vp9"')) return false;
  // Safari plays VP9 but not its transparency, so the clip would be a solid black box. Skip the effect there.
  const isSafari = /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent);
  return !isSafari;
}

interface SportTransitionApi {
  /** Go to a sport's dashboard with the transition (or straight away where it cannot play). */
  goToSport: (sport: SportId) => void;
}

const SportTransitionContext = createContext<SportTransitionApi | null>(null);

export function SportTransitionProvider({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [visible, setVisible] = useState(false);

  // Always holds the newest path, so goToSport can stay the same function between renders.
  const pathRef = useRef(location.pathname);
  pathRef.current = location.pathname;

  const runRef = useRef(0); // number of the newest transition: older ones see a different number and stop
  const pendingRef = useRef<SportId | null>(null); // the sport we are currently playing towards, if any

  // React does not reliably set the muted attribute from JSX, and a video that is not muted may be refused autoplay.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = true;
    return () => {
      runRef.current += 1; // leaving: make every running transition stop
    };
  }, []);

  const goToSport = useCallback(
    (sport: SportId) => {
      const to = `/${sport}`;
      if (sportOf(pathRef.current) === sport && pendingRef.current === null) return; // already on this tab: nothing to do
      if (pendingRef.current === sport) return; // already playing towards it

      const video = videoRef.current;
      if (!video || !canShowTransition()) {
        runRef.current += 1;
        pendingRef.current = null;
        setVisible(false);
        navigate(to);
        return;
      }

      const id = ++runRef.current;
      const isNewest = () => runRef.current === id;
      pendingRef.current = sport;

      let committed = false;
      let failsafe = 0;

      const commit = () => {
        if (!isNewest() || committed) return;
        committed = true;
        navigate(to); // the new view appears while the screen is covered
      };
      const finish = () => {
        if (!isNewest()) return;
        window.clearTimeout(failsafe);
        pendingRef.current = null;
        video.pause();
        setVisible(false);
      };
      // Used for every problem: make sure the visitor still arrives, then get out of the way.
      const giveUp = () => {
        commit();
        finish();
      };

      // Handlers are assigned (not added), so a newer run replaces the older run's handlers.
      video.onended = () => {
        commit(); // a safety net: normally already done at 0.5 s
        finish();
      };
      video.onerror = giveUp;

      const url = CLIPS[sport];
      if (!video.src.endsWith(url)) video.src = url;
      video.currentTime = 0;
      setVisible(true);

      // The video's own clock. requestVideoFrameCallback reports the exact time of the frame being shown.
      if ('requestVideoFrameCallback' in video) {
        const onFrame = (_now: number, metadata: VideoFrameCallbackMetadata) => {
          if (!isNewest()) return; // a newer click took over: stop asking
          if (metadata.mediaTime >= COMMIT_AT_SECONDS) commit();
          else video.requestVideoFrameCallback(onFrame);
        };
        video.requestVideoFrameCallback(onFrame);
      } else {
        // Older browsers: timeupdate fires a few times a second, which is coarser but still the media clock.
        video.ontimeupdate = () => {
          if (isNewest() && video.currentTime >= COMMIT_AT_SECONDS) commit();
        };
      }

      failsafe = window.setTimeout(giveUp, FAILSAFE_MS);
      video.play().catch(giveUp); // for example: the browser refused to play
    },
    [navigate]
  );

  const api = useMemo(() => ({ goToSport }), [goToSport]);

  return (
    <SportTransitionContext.Provider value={api}>
      {children}
      {/* Above the header (z-50) and every menu. Clicks pass straight through it. aria-hidden: it is decoration only. */}
      <video
        ref={videoRef}
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        tabIndex={-1}
        style={{
          position: 'fixed',
          inset: 0,
          width: '100%',
          height: '100%',
          objectFit: 'cover', // on a portrait screen the wide pass is cropped, not squashed
          pointerEvents: 'none',
          zIndex: 100000,
          visibility: visible ? 'visible' : 'hidden',
        }}
      />
    </SportTransitionContext.Provider>
  );
}

export function useSportTransition(): SportTransitionApi {
  const api = useContext(SportTransitionContext);
  if (!api) throw new Error('useSportTransition must be used inside <SportTransitionProvider>');
  return api;
}
