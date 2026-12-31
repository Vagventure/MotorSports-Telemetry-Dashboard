/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useLayoutEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import AccountMenu from '../components/AccountMenu';
import LapStage from '../home/LapStage';
import PodiumGame from '../home/PodiumGame';
import SeriesLanes from '../home/SeriesLanes';
import { useHomeData } from '../home/homeData';
import { SPORTS, sportOf } from '../home/sports';
import type { SportId } from '../transitions/SportTransition';
import '../home/home.css';

/**
 * The first page a visitor sees (the "/" address). It is public: everything it shows comes from one small file in
 * public/home, never from the data API, which needs a login.
 */

function OpenSport({ sport, label }: { sport: SportId; label: string }) {
  return (
    <Link to={`/${sport}`} className="home-button">
      {label}
    </Link>
  );
}

function MainAction({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();

  // Empty but the same height until the server has said who is logged in, so the button does not change under the mouse
  if (loading) return <span className="home-button home-button-wait" aria-hidden="true" />;
  if (user) return <>{children}</>;
  return (
    <Link to="/register" className="home-button">
      Create an account
    </Link>
  );
}

export default function HomePage() {
  const { user, loading } = useAuth();
  const data = useHomeData();
  const [sport, setSport] = useState<SportId>('f1'); // the championship on show at the top

  // Leaving from far down this long page: the next page must start at its top.
  useLayoutEffect(() => () => window.scrollTo(0, 0), []);

  return (
    <div className="home font-f1-sans" style={{ '--accent': sportOf(sport).color } as React.CSSProperties}>
      <header className="home-header">
        <div className="home-brand">
          <span>MS</span> TELEMETRY
        </div>

        {/* Nothing is shown until the server has said who is logged in, so the buttons do not flash */}
        {!loading && !user && (
          <Link to="/login" className="home-quiet">
            Sign in
          </Link>
        )}
        {!loading && user && <AccountMenu isDark />}
      </header>

      <main>
        <LapStage data={data} sport={sport} onSport={setSport}>
          <div className="home-intro">
            <h1>Every lap leaves a trace</h1>
            <p>
              MS Telemetry follows Formula 1, MotoGP, GT World Challenge and Formula E, and turns their races into something you can
              replay, read and predict.
            </p>
            <MainAction>
              <OpenSport sport={sport} label={`Open ${sportOf(sport).name}`} />
            </MainAction>
          </div>
        </LapStage>

        <SeriesLanes />

        {data && <PodiumGame games={data.games} start={sport} />}

        <section className="home-end">
          <h2>Now pick your race</h2>
          <div className="home-end-actions">
            <MainAction>
              {SPORTS.map((s) => (
                <React.Fragment key={s.id}>
                  <OpenSport sport={s.id} label={s.name} />
                </React.Fragment>
              ))}
            </MainAction>
          </div>
        </section>
      </main>

      <footer className="home-footer">
        <p>F1 timing data comes from FastF1. MotoGP replays are rebuilt from the official timing sheets.</p>
        <p>A personal project, not connected to any of the championships shown here.</p>
      </footer>
    </div>
  );
}
