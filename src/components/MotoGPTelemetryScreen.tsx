/**
 * The MotoGP version of the telemetry page. MotoGP publishes no car-style telemetry or track positions, so
 * this page is built from the stored per-race results instead (server/data/motogp/results/<year>_R<round>.json,
 * written by ml/src/motogp/fetch_results.py): the winner, the race and sprint classifications, pole, the
 * fastest lap and each finisher's gap to the winner. Everything follows the race picked in the header.
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ThemeMode } from '../types';
import {
  MOTOGP_CALENDAR_SEASONS,
  loadMotoGPCalendar,
  loadMotoGPRaceResult,
  loadMotoGPRiders,
  type MotoGPEvent,
  type MotoGPRaceResult,
  type MotoGPResultRow,
  type MotoGPRider,
} from '../data/motogpData';
import { MotoGPSimReplay } from './MotoGPSimReplay';

interface MotoGPTelemetryScreenProps {
  theme?: ThemeMode;
  /** Opens the track conditions (weather) window. */
  onOpenWeather?: () => void;
}

const ACCENT = '#E10600';
const FALLBACK_COLOR = '#888899';

const Flag: React.FC<{ iso2?: string | null }> = ({ iso2 }) =>
  iso2 && /^[A-Za-z]{2}$/.test(iso2) ? (
    <img
      src={`https://flagcdn.com/w40/${iso2.toLowerCase()}.png`}
      alt={iso2.toUpperCase()}
      title={iso2.toUpperCase()}
      loading="lazy"
      className="inline-block w-5 h-[14px] object-cover rounded-[1px] border border-black/20 shrink-0"
    />
  ) : null;

/** "+5.543" -> 5.543, "+1:03.598" -> 63.598; laps down, DNF and the winner's own time -> null. */
function gapSeconds(timeOrGap: string): number | null {
  const m = /^\+(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(timeOrGap.trim());
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

/** "Marc Marquez" -> "M. Marquez" (both Marquez brothers race, so surnames alone are ambiguous). */
function shortName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : name;
}

/** "01:30.499" -> "1:30.499". */
const lapTime = (t: string | null | undefined) => (t ? t.replace(/^0(\d:)/, '$1') : '—');

function formatDates(start: string, end: string): string {
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
  return `${fmt(start, { day: 'numeric', month: 'short' })} – ${fmt(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export const MotoGPTelemetryScreen: React.FC<MotoGPTelemetryScreenProps> = ({ theme = 'dark', onOpenWeather }) => {
  const isDark = theme === 'dark';
  const [year, setYear] = useState<number>(MOTOGP_CALENDAR_SEASONS[0]);
  const [events, setEvents] = useState<MotoGPEvent[]>([]);
  const [round, setRound] = useState<number | null>(null);
  const [result, setResult] = useState<MotoGPRaceResult | null>(null);
  const [riders, setRiders] = useState<Map<number, MotoGPRider>>(new Map());
  const [table, setTable] = useState<'race' | 'sprint'>('race');
  const [error, setError] = useState<string | null>(null);

  // Season: its finished rounds (newest picked by default) and its riders (photos, team colours).
  useEffect(() => {
    let live = true;
    setError(null);
    loadMotoGPCalendar(year)
      .then((evs) => {
        if (!live) return;
        const done = evs.filter((e) => e.status === 'finished');
        setEvents(done);
        setRound(done.length ? done[done.length - 1].round : null);
      })
      .catch((e) => live && setError(String(e.message ?? e)));
    loadMotoGPRiders(year)
      .then((lineup) => {
        if (!live) return;
        setRiders(new Map([...lineup.grid, ...lineup.others].map((r) => [r.number, r])));
      })
      .catch(() => live && setRiders(new Map()));
    return () => {
      live = false;
    };
  }, [year]);

  // Race: the full results file.
  useEffect(() => {
    if (round == null) return;
    let live = true;
    setError(null);
    loadMotoGPRaceResult(year, round)
      .then((r) => {
        if (!live) return;
        setResult(r);
        if (!r.sprint.length) setTable('race');
      })
      .catch((e) => live && setError(String(e.message ?? e)));
    return () => {
      live = false;
    };
  }, [year, round]);

  const stale = !result || result.round !== round;
  const rows = result ? (table === 'sprint' ? result.sprint : result.race) : [];
  const winner = result?.race.find((r) => r.pos === 1) ?? null;
  const winnerRider = winner ? riders.get(winner.number) : undefined;
  const winnerColor = winnerRider?.teamColor ?? ACCENT;
  const sprintWinner = result?.sprint.find((r) => r.pos === 1) ?? null;
  const colorOf = (n: number) => riders.get(n)?.teamColor ?? FALLBACK_COLOR;

  const gaps = useMemo(() => {
    const finishers = (result?.race ?? []).filter((r) => r.status === 'finished' && r.pos != null);
    return finishers.map((r) => ({ row: r, gap: r.pos === 1 ? 0 : gapSeconds(r.timeOrGap) }));
  }, [result]);
  const maxGap = Math.max(1, ...gaps.map((g) => g.gap ?? 0));
  const retirements = result?.race.filter((r) => r.status === 'dnf').length ?? 0;

  const card = isDark ? 'bg-[#121217] border-[#22222A]' : 'bg-[#FFFFFF] border-[#E2E2E8]';
  const line = isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]';
  const tile = isDark ? 'bg-[#181820] border-[#2A2A36]' : 'bg-[#F4F4F8] border-[#E2E2E8]';
  const select = `font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-2 rounded border outline-none ${
    isDark ? 'bg-[#121217] border-[#2A2A36] text-white' : 'bg-[#FFFFFF] border-[#D4D4DC] text-[#111115]'
  }`;

  return (
    <div className="flex flex-col gap-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
      <div className="flex flex-col gap-2">
        <span className="font-mono-f1 text-[11px] uppercase tracking-[0.2em] font-bold text-[#888899]">
          {result ? `${result.circuit} // ${winner?.laps ?? '—'} laps // ${year} round ${result.round}` : 'MotoGP'}
        </span>
        <h1 className="font-f1-title text-4xl sm:text-5xl font-black uppercase tracking-tight leading-none">
          Race Timing &amp; Results
        </h1>
        <p className="font-f1-sans text-sm text-[#888899] max-w-2xl">
          {result
            ? `The ${result.name}${result.place ? `, ${result.place}` : ''} · ${formatDates(result.dateStart, result.dateEnd)}.`
            : 'Loading…'}{' '}
          MotoGP publishes no live telemetry, so this page shows the official classification of each race.
        </p>
      </div>

      {onOpenWeather && (
        <button
          onClick={onOpenWeather}
          className={`flex items-center gap-2 self-start sm:self-auto px-4 py-2 font-f1-sans text-xs uppercase tracking-wider font-bold rounded border transition-all ${
            isDark
              ? 'bg-[#181820] border-[#30303C] text-white hover:border-[#E10600]'
              : 'bg-[#FFFFFF] border-[#D4D4DC] text-[#111115] hover:border-[#E10600]'
          }`}
        >
          <span className="material-symbols-outlined text-[16px]">wb_sunny</span>
          Track conditions
        </button>
      )}
      </div>

      {error && <p className="font-mono-f1 text-xs text-[#E8C547]">{error}</p>}

      {/* Winner + race summary */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 gap-8 transition-opacity ${stale ? 'opacity-50' : ''}`}>
        <section
          className={`lg:col-span-7 relative h-[380px] sm:h-[440px] border rounded overflow-hidden group shadow-lg ${
            isDark ? 'border-[#22222A]' : 'border-[#DCDCDE]'
          }`}
          style={{ background: `radial-gradient(120% 90% at 85% 20%, ${winnerColor}AA 0%, ${winnerColor}33 45%, #0A0A0C 80%)` }}
        >
          {winner && (
            <span className="absolute right-6 top-4 font-f1-title font-black text-[180px] sm:text-[240px] leading-none text-white/[0.06] select-none pointer-events-none">
              {winner.number}
            </span>
          )}
          {winnerRider?.photo && (
            <img
              key={winnerRider.photo}
              src={winnerRider.photo}
              alt={winner?.name ?? ''}
              className="absolute right-0 bottom-0 h-[85%] object-contain object-bottom group-hover:scale-[1.03] transition-transform duration-700 origin-bottom"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/40 to-transparent"></div>

          <div className="absolute bottom-6 left-6 right-6 z-10 text-white">
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <span className="bg-[#E10600] text-white font-f1-sans text-xs uppercase tracking-[0.25em] font-black px-3 py-1 rounded-[2px] shadow-[0_0_12px_rgba(225,6,0,0.6)]">
                P01 Winner
              </span>
              <span className="font-f1-sans text-[11px] text-white/80 uppercase font-bold tracking-[0.2em]">
                {result ? `${result.name} ${year}` : ''}
              </span>
            </div>
            <h2 className="font-f1-title text-4xl sm:text-6xl font-black uppercase tracking-tight leading-none mb-1 drop-shadow-md">
              {winnerRider ? (
                <>
                  {winnerRider.firstName} <span className="text-[#E10600]">{winnerRider.lastName}</span>
                </>
              ) : (
                winner?.name ?? <span className="text-white/40">—</span>
              )}
            </h2>
            {winner && (
              <p className="font-f1-sans text-[11px] uppercase tracking-[0.2em] font-bold text-white/70 mb-3">
                {winner.team} · {winner.timeOrGap} · {winner.laps} laps
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 pt-3 border-t border-white/20 font-f1-sans text-[11px] uppercase tracking-[0.2em] font-bold text-white/80">
              <span>Pole: {result?.pole ? `${result.pole.name}${result.pole.time ? ` · ${lapTime(result.pole.time)}` : ''}` : '—'}</span>
              <span>Sprint: {sprintWinner ? sprintWinner.name : '—'}</span>
            </div>
          </div>
        </section>

        <section className={`lg:col-span-5 border rounded p-6 sm:p-8 flex flex-col gap-4 shadow-sm ${card}`}>
          <div className={`pb-3 border-b ${line}`}>
            <span className="text-[10px] uppercase tracking-[0.25em] font-f1-sans font-black text-[#E10600] block mb-0.5">
              Race Analytics
            </span>
            <h3 className="font-f1-title font-black text-2xl uppercase tracking-tight">Gap to the Winner</h3>
          </div>

          <div className="flex flex-col gap-1 max-h-[260px] overflow-y-auto pr-1">
            {gaps.map(({ row, gap }) => (
              <div key={row.number} className="grid grid-cols-[22px_minmax(0,96px)_minmax(48px,1fr)_58px] items-center gap-2 font-mono-f1 text-[11px]">
                <span className="font-black text-[#888899]">{row.pos}</span>
                <span className="font-bold truncate" title={row.name}>
                  {shortName(row.name)}
                </span>
                <span className={`h-2 rounded-sm overflow-hidden ${isDark ? 'bg-[#1C1C24]' : 'bg-[#ECECF2]'}`}>
                  {gap != null && (
                    <span
                      className="block h-full rounded-sm"
                      style={{ width: `${Math.max(2, (gap / maxGap) * 100)}%`, backgroundColor: colorOf(row.number) }}
                    />
                  )}
                </span>
                <span className="text-right text-[#888899]">{gap === 0 ? 'Winner' : row.timeOrGap}</span>
              </div>
            ))}
            {!gaps.length && <span className="font-mono-f1 text-xs text-[#888899]">Loading…</span>}
          </div>

          <div className={`grid grid-cols-2 gap-4 mt-auto pt-4 border-t ${line}`}>
            <div className={`p-3.5 rounded border ${tile}`}>
              <div className="font-f1-sans text-[10px] text-[#888899] uppercase tracking-[0.2em] font-bold mb-0.5 truncate">
                Fastest Lap{result?.fastestLap ? ` · ${shortName(result.fastestLap.name)}` : ''}
              </div>
              <div className="font-mono-f1 text-lg font-black text-[#E10600] tracking-tight">
                {lapTime(result?.fastestLap?.time)}
              </div>
            </div>
            <div className={`p-3.5 rounded border ${tile}`}>
              <div className="font-f1-sans text-[10px] text-[#888899] uppercase tracking-[0.2em] font-bold mb-0.5">
                Retirements
              </div>
              <div className="font-mono-f1 text-lg font-black tracking-tight">
                {result ? retirements : '—'}{' '}
                <span className="text-xs font-bold text-[#888899]">of {result?.race.length ?? '—'}</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Reconstructed replay, for races that have one (server/data/motogp/replay/) */}
      {round != null && <MotoGPSimReplay year={year} round={round} colorOf={colorOf} theme={theme} />}

      {/* Classification */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap justify-between items-end gap-3">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 bg-[#E10600] rounded-[2px]"></span>
            <h3 className="font-f1-title text-3xl font-black uppercase tracking-tight">
              {table === 'race' ? 'Grand Prix Classification' : 'Sprint Classification'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Show race or sprint results"
              className={`flex rounded border overflow-hidden ${isDark ? 'border-[#2A2A36]' : 'border-[#D4D4DC]'}`}
            >
              {(['race', 'sprint'] as const).map((t) => {
                const disabled = t === 'sprint' && !result?.sprint.length;
                return (
                  <button
                    key={t}
                    onClick={() => setTable(t)}
                    disabled={disabled}
                    aria-pressed={table === t}
                    className={`font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-2 transition-colors disabled:opacity-40 ${
                      table === t
                        ? 'bg-[#E10600] text-white'
                        : isDark
                        ? 'bg-[#121217] text-[#888899] hover:text-white'
                        : 'bg-[#FFFFFF] text-[#666677] hover:text-black'
                    }`}
                  >
                    {t === 'race' ? 'Race' : 'Sprint'}
                  </button>
                );
              })}
            </div>
            <select aria-label="Season" className={select} value={year} onChange={(e) => setYear(Number(e.target.value))}>
              {MOTOGP_CALENDAR_SEASONS.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
            <select
              aria-label="Race"
              className={select}
              value={round ?? ''}
              onChange={(e) => setRound(Number(e.target.value))}
            >
              {events.map((ev) => (
                <option key={ev.round} value={ev.round}>
                  R{ev.round} · {ev.name.replace('Grand Prix of ', '').replace(' Grand Prix', '')}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className={`border rounded overflow-hidden shadow-sm transition-opacity ${stale ? 'opacity-50' : ''} ${card}`}>
          <div
            className={`grid grid-cols-12 gap-2 px-4 sm:px-6 py-3 border-b font-f1-sans text-[11px] uppercase tracking-[0.2em] font-black ${
              isDark ? 'bg-[#16161D] border-[#22222A] text-[#888899]' : 'bg-[#F4F4F8] border-[#E2E2E8] text-[#666677]'
            }`}
          >
            <div className="col-span-1">Pos</div>
            <div className="col-span-5 sm:col-span-4">Rider</div>
            <div className="hidden sm:block col-span-3">Team</div>
            <div className="col-span-4 sm:col-span-2 text-right">Time / Gap</div>
            <div className="col-span-2 text-right">Pts</div>
          </div>

          {!result && !error && <div className="px-6 py-8 font-mono-f1 text-xs text-[#888899]">Loading results…</div>}

          {rows.map((row: MotoGPResultRow) => {
            const isWinner = row.pos === 1;
            const out = row.status === 'dnf';
            return (
              <div
                key={row.number}
                className={`grid grid-cols-12 gap-2 px-4 sm:px-6 items-center border-b ${
                  isDark ? 'border-[#1C1C24]' : 'border-[#F0F0F4]'
                } ${isWinner ? (isDark ? 'py-4 bg-[#E10600]/10' : 'py-4 bg-[#E10600]/5') : 'py-3'} ${out ? 'opacity-50' : ''}`}
              >
                <div className="col-span-1 font-mono-f1 font-black text-sm">{row.pos ?? '—'}</div>
                <div className="col-span-5 sm:col-span-4 flex items-center gap-2 min-w-0">
                  <span className="w-1 h-5 rounded-[1px] shrink-0" style={{ backgroundColor: colorOf(row.number) }} />
                  <span className="font-mono-f1 text-[11px] text-[#888899] w-6 shrink-0">#{row.number}</span>
                  <Flag iso2={row.country} />
                  <span className="font-f1-sans text-sm font-bold uppercase truncate">{row.name}</span>
                </div>
                <div className="hidden sm:block col-span-3 min-w-0">
                  <div className="font-f1-sans text-xs font-bold uppercase truncate">{row.team}</div>
                  <div className="font-mono-f1 text-[10px] text-[#888899] uppercase">{row.constructor}</div>
                </div>
                <div className="col-span-4 sm:col-span-2 text-right font-mono-f1 text-xs font-bold">{row.timeOrGap}</div>
                <div className={`col-span-2 text-right font-mono-f1 text-xs font-black ${row.points ? '' : 'text-[#888899]'}`}>
                  {row.points ? `${row.points} PTS` : '—'}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
