/**
 * Race results page for Formula E and GT3 (GT World Challenge Europe), laid out like the F1 and MotoGP telemetry
 * pages: the winner, each finisher's gap to the winner, two key facts of the race, and the full classification,
 * for whichever round is picked. Neither series publishes lap-by-lap timing, so there is no replay here.
 *
 * Reads the files written by ml/src/formulae/fetch_formulae.py and ml/src/gt3/fetch_gtwc.py.
 */

import React, { useEffect, useMemo, useState } from 'react';
import type { ChampionshipStandings, RaceResultRow, RaceResultView, ThemeMode } from '../types';
import { SERIES, loadSeriesCalendar, loadSeriesResult, loadSeriesStandings } from '../data/seriesData';
import type { SeriesEvent, SeriesSport } from '../data/seriesData';

interface SeriesResultsScreenProps {
  sport: SeriesSport;
  theme?: ThemeMode;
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

/** "+5.543" -> 5.543, "+1:03.598" -> 63.598; laps down, retirements and the winner's own time -> null. */
function gapSeconds(timeOrGap: string): number | null {
  const m = /^\+(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(timeOrGap.trim());
  if (!m) return null;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

/** "1:23.911" -> 83.911 */
function lapSeconds(t?: string | null): number | null {
  const m = t ? /^(?:(\d+):)?(\d+\.\d+)$/.exec(t.trim()) : null;
  return m ? (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]) : null;
}

const surname = (name: string) => name.trim().split(/\s+/).slice(1).join(' ') || name;

/** A crew ("Arthur Leclerc / Thomas Neubauer") as surnames: "Leclerc / Neubauer". */
const crew = (name: string) => name.split(' / ').map(surname).join(' / ');

function formatDates(start: string | null, end: string | null): string {
  if (!start || !end) return '';
  const fmt = (d: string, opts: Intl.DateTimeFormatOptions) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { ...opts, timeZone: 'UTC' });
  if (start === end) return fmt(start, { day: 'numeric', month: 'short', year: 'numeric' });
  return `${fmt(start, { day: 'numeric', month: 'short' })} – ${fmt(end, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export const SeriesResultsScreen = ({ sport, theme = 'dark' }: SeriesResultsScreenProps) => {
  const isDark = theme === 'dark';
  const info = SERIES[sport];
  const isGT3 = sport === 'gt3';
  const [season, setSeason] = useState<number>(info.seasons[0]);
  const [events, setEvents] = useState<SeriesEvent[]>([]);
  const [round, setRound] = useState<number | null>(null);
  const [result, setResult] = useState<RaceResultView | null>(null);
  const [standings, setStandings] = useState<ChampionshipStandings | null>(null);
  const [table, setTable] = useState<'race' | 'sprint'>('race');
  const [category, setCategory] = useState<string>('all');
  const [error, setError] = useState<string | null>(null);

  // Another series (Formula E <-> GT3 keeps this screen mounted) starts from its own latest season.
  useEffect(() => {
    setSeason(SERIES[sport].seasons[0]);
    setRound(null);
    setResult(null);
  }, [sport]);

  // Season: its rounds with results (latest picked), and the standings (Formula E driver photos).
  useEffect(() => {
    if (!SERIES[sport].seasons.includes(season)) return;
    let live = true;
    setError(null);
    loadSeriesCalendar(sport, season)
      .then((evs) => {
        if (!live) return;
        const done = evs.filter((e) => e.hasResults);
        setEvents(done);
        setRound(done.length ? done[done.length - 1].round : null);
      })
      .catch((e) => live && setError(String(e.message ?? e)));
    loadSeriesStandings(sport, season)
      .then((s) => live && setStandings(s))
      .catch(() => live && setStandings(null));
    return () => {
      live = false;
    };
  }, [sport, season]);

  useEffect(() => {
    if (round == null || !SERIES[sport].seasons.includes(season)) return;
    let live = true;
    setError(null);
    loadSeriesResult(sport, season, round)
      .then((r) => {
        if (!live) return;
        setResult(r);
        setCategory('all');
        if (!r.sprint.length) setTable('race');
      })
      .catch((e) => live && setError(String(e.message ?? e)));
    return () => {
      live = false;
    };
  }, [sport, season, round]);

  const stale = !result || result.round !== round;
  const twoRaces = (result?.sprint.length ?? 0) > 0;
  const labels = result?.sessionLabels ?? ['Race', 'Sprint'];
  const rows: RaceResultRow[] = result ? (table === 'sprint' ? result.sprint : result.race) : [];
  const categories = useMemo(() => [...new Set(rows.map((r) => r.category).filter(Boolean) as string[])], [rows]);
  const shown = category === 'all' ? rows : rows.filter((r) => r.category === category);
  const winner = rows.find((r) => r.pos === 1) ?? null;
  const winnerColor = winner?.teamColor ?? ACCENT;
  const photo = !isGT3 && winner ? standings?.drivers.find((d) => d.name === winner.name)?.headshot ?? null : null;
  const winnerLaps = isGT3 && winner ? winner.timeOrGap : null;

  const gaps = useMemo(
    () => rows.filter((r) => r.finished && r.pos != null).map((r) => ({ row: r, gap: r.pos === 1 ? 0 : gapSeconds(r.timeOrGap) })),
    [rows]
  );
  const maxGap = Math.max(1, ...gaps.map((g) => g.gap ?? 0));
  const retirements = rows.filter((r) => !r.finished).length;

  // Formula E: the biggest climb from the grid. GT3: the fastest lap of the race.
  const climber = useMemo(() => {
    const c = rows
      .filter((r) => r.pos != null && r.grid != null)
      .map((r) => ({ r, gain: (r.grid as number) - (r.pos as number) }))
      .sort((a, b) => b.gain - a.gain)[0];
    return c && c.gain > 0 ? c : null;
  }, [rows]);
  const fastest = useMemo(
    () =>
      rows
        .filter((r) => lapSeconds(r.bestLap) != null)
        .sort((a, b) => (lapSeconds(a.bestLap) as number) - (lapSeconds(b.bestLap) as number))[0] ?? null,
    [rows]
  );

  const weather = result?.conditions ? (table === 'sprint' ? result.conditions.sprint : result.conditions.race) : null;

  const label = (r: RaceResultRow) => (isGT3 ? `#${r.number} ${crew(r.name).split(' / ')[0]}` : r.code ?? surname(r.name));

  const card = isDark ? 'bg-[#121217] border-[#22222A]' : 'bg-[#FFFFFF] border-[#E2E2E8]';
  const line = isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]';
  const tile = isDark ? 'bg-[#181820] border-[#2A2A36]' : 'bg-[#F4F4F8] border-[#E2E2E8]';
  const select = `font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-2 rounded border outline-none ${
    isDark ? 'bg-[#121217] border-[#2A2A36] text-white' : 'bg-[#FFFFFF] border-[#D4D4DC] text-[#111115]'
  }`;
  const toggle = (active: boolean) =>
    `font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-2 transition-colors ${
      active ? 'bg-[#E10600] text-white' : isDark ? 'bg-[#121217] text-[#888899] hover:text-white' : 'bg-[#FFFFFF] text-[#666677] hover:text-black'
    }`;

  return (
    <div className="flex flex-col gap-8">
      {/* Header */}
      <div className="flex flex-col gap-2">
        <span className="font-mono-f1 text-[11px] uppercase tracking-[0.2em] font-bold text-[#888899]">
          {result
            ? [result.circuit, result.note ?? (result.countryName !== result.circuit ? result.countryName : null),
                `${info.seasonLabel(season)} round ${result.round}`]
                .filter(Boolean)
                .join(' // ')
            : info.championship}
        </span>
        <h1 className="font-f1-title text-4xl sm:text-5xl font-black uppercase tracking-tight leading-none">Race Results</h1>
        <p className="font-f1-sans text-sm text-[#888899] max-w-2xl">
          {result
            ? `${isGT3 ? '' : 'The '}${result.name} · ${formatDates(result.dateStart ?? null, result.dateEnd ?? null)}.`
            : 'Loading…'}{' '}
          {info.championship} publishes no lap-by-lap timing, so this page shows the official classification of each race.
        </p>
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
            <span className="absolute right-6 top-4 font-f1-title font-black text-[150px] sm:text-[220px] leading-none text-white/[0.06] select-none pointer-events-none">
              {isGT3 ? winner.number : winner.code ?? ''}
            </span>
          )}
          {photo && (
            <img
              key={photo}
              src={photo}
              alt={winner?.name ?? ''}
              className="absolute right-4 bottom-0 h-[78%] object-contain object-bottom group-hover:scale-[1.03] transition-transform duration-700 origin-bottom"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/40 to-transparent"></div>

          <div className="absolute bottom-6 left-6 right-6 z-10 text-white">
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <span className="bg-[#E10600] text-white font-f1-sans text-xs uppercase tracking-[0.25em] font-black px-3 py-1 rounded-[2px] shadow-[0_0_12px_rgba(225,6,0,0.6)]">
                P01 {isGT3 ? 'Winners' : 'Winner'}
              </span>
              <span className="font-f1-sans text-[11px] text-white/80 uppercase font-bold tracking-wider">
                {result ? `${result.name}${twoRaces ? ` · ${labels[table === 'race' ? 0 : 1]}` : ''}` : ''}
              </span>
            </div>
            <h2 className="font-f1-title text-3xl sm:text-5xl font-black uppercase tracking-tight leading-none mb-1 drop-shadow-md">
              {winner ? (
                isGT3 ? (
                  winner.name.split(' / ').map((n) => (
                    <span key={n} className="block">
                      {n.split(' ')[0]} <span className="text-[#E10600]">{surname(n)}</span>
                    </span>
                  ))
                ) : (
                  <>
                    {winner.name.split(' ')[0]} <span className="text-[#E10600]">{surname(winner.name)}</span>
                  </>
                )
              ) : (
                <span className="text-white/40">—</span>
              )}
            </h2>
            {winner && (
              <p className="font-f1-sans text-[11px] uppercase tracking-[0.2em] font-bold text-white/70 mb-3">
                {[winner.team, winner.manufacturer, isGT3 ? winnerLaps : winner.timeOrGap].filter(Boolean).join(' · ')}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-6 gap-y-1 pt-3 border-t border-white/20 font-f1-sans text-[11px] uppercase tracking-[0.2em] font-bold text-white/80">
              {isGT3 ? (
                <>
                  <span>Car #{winner?.number ?? '—'}</span>
                  <span>{winner?.category ?? ''}</span>
                  {result?.note && <span>{result.note}</span>}
                </>
              ) : (
                <>
                  <span>Grid: {winner?.grid != null ? `P${winner.grid}` : '—'}</span>
                  <span>Points: {winner?.points ?? '—'}</span>
                </>
              )}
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
              <div
                key={`${row.number}-${row.name}`}
                className="grid grid-cols-[22px_minmax(0,110px)_minmax(48px,1fr)_62px] items-center gap-2 font-mono-f1 text-[11px]"
              >
                <span className="font-black text-[#888899]">{row.pos}</span>
                <span className="font-bold truncate" title={row.name}>
                  {label(row)}
                </span>
                <span className={`h-2 rounded-sm overflow-hidden ${isDark ? 'bg-[#1C1C24]' : 'bg-[#ECECF2]'}`}>
                  {gap != null && (
                    <span
                      className="block h-full rounded-sm"
                      style={{ width: `${Math.max(2, (gap / maxGap) * 100)}%`, backgroundColor: row.teamColor ?? FALLBACK_COLOR }}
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
                {isGT3 ? `Fastest Lap${fastest ? ` · #${fastest.number}` : ''}` : `Biggest Climber${climber ? ` · ${label(climber.r)}` : ''}`}
              </div>
              <div className="font-mono-f1 text-lg font-black text-[#E10600] tracking-tight">
                {isGT3
                  ? fastest?.bestLap ?? '—'
                  : climber
                  ? `+${climber.gain} (P${climber.r.grid}→P${climber.r.pos})`
                  : '—'}
              </div>
            </div>
            <div className={`p-3.5 rounded border ${tile}`}>
              <div className="font-f1-sans text-[10px] text-[#888899] uppercase tracking-[0.2em] font-bold mb-0.5">
                {isGT3 ? 'Not Classified' : 'Retirements'}
              </div>
              <div className="font-mono-f1 text-lg font-black tracking-tight">
                {result ? retirements : '—'} <span className="text-xs font-bold text-[#888899]">of {rows.length || '—'}</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Weather at the venue during the race (or race day, when the start time is not published) */}
      {weather && (
        <section className={`border rounded p-5 sm:p-6 shadow-sm flex flex-col gap-4 transition-opacity ${stale ? 'opacity-50' : ''} ${card}`}>
          <div className="flex flex-wrap justify-between items-baseline gap-2">
            <div>
              <span className="text-[10px] uppercase tracking-[0.25em] font-f1-sans font-black text-[#E10600] block mb-0.5">
                {weather.raceDay ? 'Race Day Weather' : 'Race Conditions'}
              </span>
              <h3 className="font-f1-title font-black text-2xl uppercase tracking-tight">
                {weather.wet ? (weather.raceDay ? 'Rain on race day' : 'Wet race') : weather.raceDay ? 'Dry race day' : 'Dry race'}
                <span className="text-[#888899] text-base font-bold normal-case"> · {weather.summary}</span>
              </h3>
            </div>
            <span className="font-mono-f1 text-[10px] text-[#888899] uppercase">{weather.window}</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { k: 'Air temperature', v: `${weather.airC}°C`, sub: `${weather.airMinC} – ${weather.airMaxC}°C` },
              { k: 'Humidity', v: `${weather.humidityPct}%`, sub: `cloud ${weather.cloudPct}%` },
              { k: 'Wind', v: `${weather.windKph} km/h`, sub: `up to ${weather.windMaxKph} km/h` },
              {
                k: 'Rain',
                v: `${weather.rainMm} mm`,
                sub: weather.wetHours
                  ? `${weather.wetHours} of ${weather.hours} hourly readings`
                  : `none in ${weather.hours} hourly readings`,
                accent: weather.wet ? '#3B82F6' : undefined,
              },
            ].map((t) => (
              <div key={t.k} className={`p-3.5 rounded border ${tile}`}>
                <div className="font-f1-sans text-[10px] text-[#888899] uppercase tracking-[0.2em] font-bold mb-0.5">{t.k}</div>
                <div className="font-mono-f1 text-lg font-black tracking-tight" style={t.accent ? { color: t.accent } : undefined}>
                  {t.v}
                </div>
                <div className="font-mono-f1 text-[10px] text-[#888899]">{t.sub}</div>
              </div>
            ))}
          </div>
          <p className="font-f1-sans text-[10px] text-[#888899]">
            Weather at the venue from Open-Meteo (ECMWF ERA5 reanalysis, a weather model on a ~25 km grid), not a reading
            at the track; no track temperature.{weather.raceDay ? ' The race start time is not published, so this covers race day.' : ''}
          </p>
        </section>
      )}

      {/* Classification */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap justify-between items-end gap-3">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 bg-[#E10600] rounded-[2px]"></span>
            <h3 className="font-f1-title text-3xl font-black uppercase tracking-tight">
              {twoRaces ? `${labels[table === 'race' ? 0 : 1]} Classification` : 'Race Classification'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {twoRaces && (
              <div role="group" aria-label="Which race" className={`flex rounded border overflow-hidden ${isDark ? 'border-[#2A2A36]' : 'border-[#D4D4DC]'}`}>
                {(['race', 'sprint'] as const).map((t, i) => (
                  <button key={t} onClick={() => setTable(t)} aria-pressed={table === t} className={toggle(table === t)}>
                    {labels[i]}
                  </button>
                ))}
              </div>
            )}
            <select aria-label="Season" className={select} value={season} onChange={(e) => setSeason(Number(e.target.value))}>
              {info.seasons.map((y) => (
                <option key={y} value={y}>
                  {info.seasonLabel(y)}
                </option>
              ))}
            </select>
            <select aria-label="Race" className={select} value={round ?? ''} onChange={(e) => setRound(Number(e.target.value))}>
              {events.map((ev) => (
                <option key={ev.round} value={ev.round}>
                  R{ev.round} · {ev.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* GT3: one race has several classes; show one at a time if wanted */}
        {categories.length > 1 && (
          <div role="group" aria-label="Class" className="flex flex-wrap gap-2">
            {['all', ...categories].map((c) => (
              <button
                key={c}
                onClick={() => setCategory(c)}
                aria-pressed={category === c}
                className={`font-f1-sans text-[10px] uppercase tracking-[0.12em] font-black px-3 py-1.5 rounded border transition-colors ${
                  category === c
                    ? 'bg-[#E10600] border-[#E10600] text-white'
                    : isDark
                    ? 'bg-[#121217] border-[#2A2A36] text-[#888899] hover:text-white'
                    : 'bg-white border-[#D4D4DC] text-[#666677] hover:text-black'
                }`}
              >
                {c === 'all' ? 'All classes' : c}
              </button>
            ))}
          </div>
        )}

        <div className={`border rounded overflow-hidden shadow-sm transition-opacity ${stale ? 'opacity-50' : ''} ${card}`}>
          <div
            className={`grid grid-cols-12 gap-2 px-4 sm:px-6 py-3 border-b font-f1-sans text-[11px] uppercase tracking-[0.2em] font-black ${
              isDark ? 'bg-[#16161D] border-[#22222A] text-[#888899]' : 'bg-[#F4F4F8] border-[#E2E2E8] text-[#666677]'
            }`}
          >
            <div className="col-span-1">Pos</div>
            <div className="col-span-5 sm:col-span-4">{isGT3 ? 'Car · Drivers' : 'Driver'}</div>
            <div className="hidden sm:block col-span-3">{isGT3 ? 'Team · Car' : 'Team'}</div>
            <div className="col-span-4 sm:col-span-2 text-right">{isGT3 ? 'Laps / Gap' : 'Time / Gap'}</div>
            <div className="col-span-2 text-right">Pts</div>
          </div>

          {!result && !error && <div className="px-6 py-8 font-mono-f1 text-xs text-[#888899]">Loading results…</div>}

          {shown.map((row) => {
            const isWinner = row.pos === 1;
            return (
              <div
                key={`${row.number}-${row.name}`}
                className={`grid grid-cols-12 gap-2 px-4 sm:px-6 items-center border-b ${isDark ? 'border-[#1C1C24]' : 'border-[#F0F0F4]'} ${
                  isWinner ? (isDark ? 'py-4 bg-[#E10600]/10' : 'py-4 bg-[#E10600]/5') : 'py-3'
                } ${row.finished ? '' : 'opacity-50'}`}
              >
                <div className="col-span-1 font-mono-f1 font-black text-sm">{row.posText}</div>
                <div className="col-span-5 sm:col-span-4 flex items-center gap-2 min-w-0">
                  <span className="w-1 h-5 rounded-[1px] shrink-0" style={{ backgroundColor: row.teamColor ?? FALLBACK_COLOR }} />
                  <span className="font-mono-f1 text-[11px] text-[#888899] w-8 shrink-0">
                    {isGT3 ? `#${row.number}` : row.code ?? ''}
                  </span>
                  <Flag iso2={row.country} />
                  <span className="font-f1-sans text-sm font-bold uppercase truncate" title={row.name}>
                    {isGT3 ? crew(row.name) : row.name}
                  </span>
                </div>
                <div className="hidden sm:block col-span-3 min-w-0">
                  <div className="font-f1-sans text-xs font-bold uppercase truncate">{row.team}</div>
                  <div className="font-mono-f1 text-[10px] text-[#888899] uppercase truncate">
                    {isGT3
                      ? [row.manufacturer, row.category].filter(Boolean).join(' · ')
                      : row.grid != null
                      ? `Started P${row.grid}`
                      : ''}
                  </div>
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
