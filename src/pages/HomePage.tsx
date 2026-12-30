/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Link } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import Avatar from '../components/Avatar';

/**
 * The first page a visitor sees (the "/" address).
 *
 * Deliberately plain for now: its job is to be the front door where the backend features (login, later
 * favourites and settings) hang off. The design comes later.
 */

const SERIES = [
  { to: '/f1', name: 'Formula 1', note: 'Standings, calendar, race replay and predictions' },
  { to: '/motogp', name: 'MotoGP', note: 'Riders, results and race replay' },
  { to: '/gt3', name: 'GT World Challenge', note: 'Standings, calendar and results' },
  { to: '/formulae', name: 'Formula E', note: 'Standings, calendar and results' },
];

export default function HomePage() {
  const { user, loading, logout } = useAuth();

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-white font-f1-sans">
      {/* Top bar: the brand on the left, the account state on the right */}
      <header className="flex items-center justify-between px-4 md:px-8 py-4 border-b border-[#24242C]">
        <div className="flex items-center gap-3 select-none">
          <div className="bg-[#E10600] text-white font-f1-title font-black text-2xl tracking-tighter px-3 py-0.5 rounded-[3px]">
            MS
          </div>
          <span className="font-f1-title text-2xl font-black tracking-tight leading-none">TELEMETRY</span>
        </div>

        {/* Nothing is shown until the server has said who is logged in, so the buttons do not flash */}
        {!loading && !user && (
          <div className="flex items-center gap-3">
            <Link to="/login" className="text-sm font-bold text-[#E2E8F0] hover:text-white">
              Sign in
            </Link>
            <Link
              to="/register"
              className="text-sm font-bold bg-[#E10600] hover:bg-[#FF1801] px-4 py-2 rounded transition-colors"
            >
              Create account
            </Link>
          </div>
        )}
        {!loading && user && (
          <div className="flex items-center gap-3">
            <Avatar email={user.email} imageUrl={user.avatarUrl} size={36} />
            <button
              type="button"
              onClick={logout}
              className="text-sm font-bold border border-[#30303C] hover:border-[#E10600] px-4 py-2 rounded transition-colors"
            >
              Sign out
            </button>
          </div>
        )}
      </header>

      <main className="max-w-3xl mx-auto px-4 py-16">
        <h1 className="font-f1-title text-4xl md:text-5xl uppercase tracking-wide">Motorsport telemetry</h1>
        <p className="text-[#9A9AA8] mt-3 mb-10">
          {user ? `Welcome back, ${user.email}.` : 'Standings, calendars, results and race replays for four championships.'}
        </p>

        <ul className="grid gap-4 sm:grid-cols-2">
          {SERIES.map((series) => (
            <li key={series.to}>
              <Link
                to={series.to}
                className="block h-full bg-[#141418] border border-[#24242C] hover:border-[#E10600] rounded-lg p-5 transition-colors"
              >
                <h2 className="font-f1-title text-xl uppercase tracking-wide">{series.name}</h2>
                <p className="text-sm text-[#9A9AA8] mt-1">{series.note}</p>
              </Link>
            </li>
          ))}
        </ul>
      </main>
    </div>
  );
}
