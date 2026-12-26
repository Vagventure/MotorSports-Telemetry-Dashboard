import React, { useEffect, useMemo, useState } from 'react';
import { F1_CALENDAR_SEASONS, loadF1Calendar, loadF1RaceResult } from '../data/f1Data';
import type { F1CalendarEvent } from '../data/f1Data';
import {
  MOTOGP_CALENDAR_SEASONS,
  loadMotoGPCalendar,
  loadMotoGPRaceResult,
  loadMotoGPStandings,
} from '../data/motogpData';
import type { MotoGPEvent, MotoGPResultRow } from '../data/motogpData';
import { SERIES, loadSeriesCalendar, loadSeriesResult } from '../data/seriesData';
import type { SeriesEvent, SeriesSport } from '../data/seriesData';
import { RaceResultRow, RaceResultView, ThemeMode } from '../types';

export type ResultsSport = 'f1' | 'motogp' | SeriesSport;

const isSeries = (sport: ResultsSport): sport is SeriesSport => sport === 'formulae' || sport === 'gt3';

function seasonsOf(sport: ResultsSport): number[] {
  return isSeries(sport) ? SERIES[sport].seasons : sport === 'motogp' ? MOTOGP_CALENDAR_SEASONS : F1_CALENDAR_SEASONS;
}

function seasonLabel(sport: ResultsSport, season: number): string {
  return isSeries(sport) ? SERIES[sport].seasonLabel(season) : String(season);
}

interface ResultsScreenProps {
  onOpenLiveModal: () => void;
  theme?: ThemeMode;
  /** Which calendar to show. Defaults to F1. */
  sport?: ResultsSport;
}

/** One card on the page, whatever the sport. */
interface CalendarCard {
  key: string;
  round: number;
  date: string;
  name: string;
  circuit: string;
  /** Either a flag image URL or an ISO 2-letter country code. */
  flagUrl?: string;
  countryCode?: string;
  country: string;
  status: 'completed' | 'live' | 'upcoming';
  winner?: string | null;
  sprintWinner?: string | null;
  polePosition?: string | null;
  fastestLap?: string | null;
  /** This round has a full results file that can be opened. */
  hasResults?: boolean;
  winnerTeam?: string;
  winnerTime?: string | null;
  sprint?: boolean;
  note?: string;
  /** Weather headline (Formula E, GT3). */
  weather?: string | null;
  /** Labels when the round's two races are not "Race" and "Sprint" (GT3 Sprint Cup: Race 1 and Race 2). */
  winnerLabel?: string;
  sprintLabel?: string;
}

/**
 * A small country flag from an ISO 2-letter code ('ES').
 * Images rather than flag emoji: Windows has no flag emoji and shows the two letters instead.
 */
const Flag: React.FC<{ iso2?: string | null; title?: string; className?: string }> = ({ iso2, title, className }) =>
  iso2 && /^[A-Za-z]{2}$/.test(iso2) ? (
    <img
      src={`https://flagcdn.com/w40/${iso2.toLowerCase()}.png`}
      alt={title ?? iso2.toUpperCase()}
      title={title ?? iso2.toUpperCase()}
      loading="lazy"
      className={`inline-block w-5 h-[14px] object-cover rounded-[1px] border border-black/20 align-[-2px] ${className ?? ''}`}
    />
  ) : null;

function formatDates(start: string, end: string): string {
  const s = new Date(`${start}T12:00:00Z`);
  const e = new Date(`${end}T12:00:00Z`);
  const month = (d: Date) => d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
  if (start === end) return `${s.getUTCDate()} ${month(s)}`;      // one-day events (Formula E)
  return s.getUTCMonth() === e.getUTCMonth()
    ? `${s.getUTCDate()}–${e.getUTCDate()} ${month(e)}`
    : `${s.getUTCDate()} ${month(s)} – ${e.getUTCDate()} ${month(e)}`;
}

function f1Card(e: F1CalendarEvent, year: number): CalendarCard {
  return {
    key: `f1_${year}_R${e.round}`,
    round: e.round,
    date: e.dateStart && e.dateEnd ? formatDates(e.dateStart, e.dateEnd) : '',
    name: e.name,
    circuit: e.circuit,
    countryCode: e.country ?? undefined,
    country: e.countryName,
    status: e.status === 'finished' ? 'completed' : 'upcoming',
    winner: e.winner,
    winnerTeam: e.winnerTeam,
    winnerTime: e.winnerTime,
    sprintWinner: e.sprintWinner,
    polePosition: e.pole,
    fastestLap: e.fastestLap,
    sprint: e.sprint,
    note: e.note,
    hasResults: e.hasResults,
  };
}

function motoGPCard(e: MotoGPEvent, year: number): CalendarCard {
  return {
    key: `${year}_R${e.round}`,
    round: e.round,
    date: formatDates(e.dateStart, e.dateEnd),
    name: e.name,
    circuit: e.circuit,
    countryCode: e.country,
    country: e.countryName,
    status: e.status === 'finished' ? 'completed' : 'upcoming',
    winner: e.winner,
    sprintWinner: e.sprintWinner,
    polePosition: e.pole,
    hasResults: e.status === 'finished',
  };
}

/** Formula E and GT3: the calendar file is already in a shared shape. */
function seriesCard(e: SeriesEvent, sport: SeriesSport, season: number): CalendarCard {
  const twoRaces = sport === 'gt3' && !!e.secondWinner;
  return {
    key: `${season}_R${e.round}`,
    round: e.round,
    date: e.dateStart && e.dateEnd ? formatDates(e.dateStart, e.dateEnd) : '',
    name: e.name,
    circuit: sport === 'gt3' ? e.countryName : e.circuit,
    countryCode: e.country ?? undefined,
    country: e.countryName,
    status: e.status === 'finished' ? 'completed' : 'upcoming',
    winner: e.winner,
    winnerTeam: e.winnerTeam,
    winnerTime: e.winnerTime,
    sprintWinner: e.secondWinner,
    hasResults: e.hasResults,
    note: e.note ?? undefined,
    weather: e.weather,
    winnerLabel: twoRaces ? 'Race 1 Winners:' : sport === 'gt3' ? 'Winners:' : undefined,
    sprintLabel: twoRaces ? 'Race 2 Winners:' : undefined,
  };
}

export const ResultsScreen: React.FC<ResultsScreenProps> = ({
  onOpenLiveModal,
  theme = 'dark',
  sport = 'f1',
}: ResultsScreenProps) => {
  const [filter, setFilter] = useState<'all' | 'completed' | 'upcoming'>('all');
  const seasons = seasonsOf(sport);
  const [season, setSeason] = useState<number>(seasons[0]);
  const [motoGPEvents, setMotoGPEvents] = useState<MotoGPEvent[] | null>(null);
  const [seriesEvents, setSeriesEvents] = useState<SeriesEvent[] | null>(null);
  const [f1Events, setF1Events] = useState<F1CalendarEvent[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openRound, setOpenRound] = useState<number | null>(null);
  const isDark = theme === 'dark';
  const isMotoGP = sport === 'motogp';

  // A different sport starts again from its latest season.
  useEffect(() => {
    setSeason(seasonsOf(sport)[0]);
    setOpenRound(null);
  }, [sport]);

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    setMotoGPEvents(null);
    setF1Events(null);
    setSeriesEvents(null);
    // A season id from another sport (while the sport changes) is not loaded.
    if (!seasonsOf(sport).includes(season)) return;
    (isSeries(sport) ? loadSeriesCalendar(sport, season) : isMotoGP ? loadMotoGPCalendar(season) : loadF1Calendar(season))
      .then((events) => {
        if (cancelled) return;
        if (isSeries(sport)) setSeriesEvents(events as SeriesEvent[]);
        else if (isMotoGP) setMotoGPEvents(events as MotoGPEvent[]);
        else setF1Events(events as F1CalendarEvent[]);
      })
      .catch((err: Error) => {
        if (!cancelled) setLoadError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [sport, isMotoGP, season]);

  const cards: CalendarCard[] = useMemo(() => {
    if (isSeries(sport)) return (seriesEvents ?? []).map((e) => seriesCard(e, sport, season));
    if (isMotoGP) return (motoGPEvents ?? []).map((e) => motoGPCard(e, season));
    return (f1Events ?? []).map((e) => f1Card(e, season));
  }, [sport, isMotoGP, motoGPEvents, f1Events, seriesEvents, season]);
  const label = seasonLabel(sport, season);

  const filteredRaces = cards.filter((race) => {
    if (filter === 'completed') return race.status === 'completed';
    if (filter === 'upcoming') return race.status === 'upcoming' || race.status === 'live';
    return true;
  });

  const accent = '#E10600';

  return (
    <div className="max-w-[1500px] mx-auto pb-12 flex flex-col gap-8">
      {/* Header */}
      <div className={`flex flex-col md:flex-row md:items-end justify-between border-b pb-5 gap-4 ${
        isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'
      }`}>
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="bg-[#E10600] text-white font-f1-sans text-[10px] font-black uppercase tracking-[0.25em] px-2 py-0.5 rounded-[2px]">
              {isSeries(sport) ? SERIES[sport].tag : isMotoGP ? 'FIM CALENDAR' : 'FIA CALENDAR'}
            </span>
            <span className="text-[10px] uppercase tracking-[0.25em] font-f1-sans font-bold text-[#888899]">
              {isSeries(sport)
                ? `${label} ${SERIES[sport].championship}`
                : isMotoGP
                ? `${season} MotoGP World Championship`
                : `${season} FIA Formula 1 World Championship`}
            </span>
          </div>
          <h1 className="font-f1-title text-4xl md:text-6xl font-black tracking-tight leading-none uppercase">
            RACE <span className="text-[#E10600]">CALENDAR</span> & RESULTS
          </h1>
          <p className="font-f1-sans text-sm text-[#888899] mt-2 max-w-xl">
            {isSeries(sport)
              ? SERIES[sport].calendarBlurb
              : isMotoGP
              ? 'Every Grand Prix of the season: race and sprint winners, pole positions, and full classifications.'
              : 'Official race schedule, circuit details, race winners, and pole position times.'}
          </p>
        </div>

        <div className="flex flex-col items-start md:items-end gap-2">
          {/* Season selector */}
          <div className="flex items-center gap-2 font-f1-sans text-xs">
              <span className="uppercase tracking-[0.2em] font-bold text-[#888899]">Season:</span>
              {seasons.map((y) => (
                <button
                  key={y}
                  onClick={() => {
                    setSeason(y);
                    setOpenRound(null);
                  }}
                  className={`font-f1-sans text-xs uppercase tracking-wider font-bold px-3.5 py-1.5 rounded transition-all ${
                    season === y
                      ? 'bg-[#E10600] text-white shadow-[0_2px_8px_rgba(225,6,0,0.35)]'
                      : isDark
                      ? 'bg-[#181820] text-[#9A9AA8] border border-[#2A2A36] hover:border-[#E10600]'
                      : 'bg-[#FFFFFF] text-[#555566] border border-[#D4D4DC] hover:border-[#E10600]'
                  }`}
                >
                  {seasonLabel(sport, y)}
                </button>
              ))}
            </div>

          {/* Filter buttons */}
          <div className="flex flex-wrap items-center gap-2 font-f1-sans text-xs">
            {[
              { id: 'all', label: `All ${cards.length} Rounds` },
              { id: 'completed', label: 'Completed' },
              { id: 'upcoming', label: 'Upcoming' },
            ].map((item) => (
              <button
                key={item.id}
                onClick={() => setFilter(item.id as 'all' | 'completed' | 'upcoming')}
                className={`font-f1-sans text-xs uppercase tracking-wider font-bold px-3.5 py-1.5 rounded transition-all ${
                  filter === item.id
                    ? 'bg-[#E10600] text-white shadow-[0_2px_8px_rgba(225,6,0,0.35)]'
                    : isDark
                    ? 'bg-[#15151C] text-[#888899] border border-[#22222A] hover:text-white hover:border-[#E10600]'
                    : 'bg-[#FFFFFF] text-[#555566] border border-[#E2E2E8] hover:text-black hover:border-[#E10600]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {loadError && <p className="font-mono-f1 text-xs text-[#E8C547]">{loadError}</p>}
      {!(isSeries(sport) ? seriesEvents : isMotoGP ? motoGPEvents : f1Events) && !loadError && (
        <p className="font-mono-f1 text-xs text-[#888899]">Loading calendar…</p>
      )}

      {/* Races List */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {filteredRaces.map((race) => {
          const isCompleted = race.status === 'completed';
          const isLive = race.status === 'live';

          return (
            <div
              key={race.key}
              className={`border rounded overflow-hidden flex flex-col justify-between transition-all group hover:shadow-md ${
                isDark
                  ? 'bg-[#121217] border-[#22222A] hover:border-[#E10600]'
                  : 'bg-[#FFFFFF] border-[#E2E2E8] hover:border-[#E10600]'
              } ${isLive ? 'border-[#E10600] shadow-[0_0_15px_rgba(225,6,0,0.2)]' : ''}`}
            >
              {/* Card Header with Round & Flag */}
              <div className="p-5 pb-3">
                <div className="flex justify-between items-center mb-3">
                  <div className="flex items-center gap-2">
                    <span className="font-f1-title font-black text-xs px-2 py-0.5 bg-[#E10600] text-white rounded-[2px]">
                      R{String(race.round).padStart(2, '0')}
                    </span>
                    <span className="font-f1-sans text-[11px] uppercase font-bold text-[#888899] tracking-wider">
                      {race.date}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {isLive && (
                      <span className="flex items-center gap-1 font-f1-sans text-[10px] font-black uppercase tracking-wider text-[#E10600] bg-[#E10600]/10 px-2 py-0.5 rounded border border-[#E10600]/30">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#E10600] blinking-dot"></span>
                        LIVE
                      </span>
                    )}
                    {race.countryCode ? (
                      <Flag iso2={race.countryCode} title={race.country} className="w-6 h-4" />
                    ) : race.flagUrl ? (
                      <div className="w-6 h-4 overflow-hidden rounded-[2px] border border-black/20">
                        <img src={race.flagUrl} alt={race.country} className="w-full h-full object-cover" />
                      </div>
                    ) : null}
                  </div>
                </div>

                <h3 className="font-f1-title text-xl font-black uppercase tracking-tight group-hover:text-[#E10600] transition-colors">
                  {race.name}
                </h3>
                <p className="font-f1-sans text-xs text-[#888899] uppercase font-semibold tracking-wider mt-0.5">
                  {race.circuit}
                </p>
              </div>

              {/* Card Content: Results if completed, info if upcoming */}
              <div className={`p-5 pt-3 border-t mt-3 ${
                isDark ? 'bg-[#16161D] border-[#1E1E26]' : 'bg-[#F8F8FA] border-[#ECECEE]'
              }`}>
                {isCompleted ? (
                  <div className="flex flex-col gap-2">
                    <InfoLine label={race.winnerLabel ?? 'Race Winner:'} value={race.winner} strong accent={accent} />
                    {race.winnerTeam && (
                      <InfoLine
                        label={sport === 'gt3' ? 'Team / Car:' : 'Team / Time:'}
                        value={[race.winnerTeam, race.winnerTime].filter(Boolean).join(' · ')}
                      />
                    )}
                    {race.sprintWinner && <InfoLine label={race.sprintLabel ?? 'Sprint Winner:'} value={race.sprintWinner} />}
                    {race.weather && <InfoLine label="Weather:" value={race.weather} />}
                    {race.polePosition && <InfoLine label="Pole Position:" value={race.polePosition} />}
                    {race.fastestLap && (
                      <div className="flex justify-between items-center font-f1-sans text-xs">
                        <span className="uppercase text-[#888899] font-bold tracking-wider text-[10px]">Fastest Lap:</span>
                        <span className="font-mono-f1 text-[11px] text-[#A855F7] font-black">{race.fastestLap} ★</span>
                      </div>
                    )}
                    {race.note && (
                      <span className="font-mono-f1 text-[10px] text-[#888899] italic">{race.note}</span>
                    )}
                    {race.hasResults && (
                      <button
                        onClick={() => setOpenRound(race.round)}
                        className="self-end mt-1 font-f1-sans text-[11px] uppercase tracking-wider font-black text-[#E10600] hover:underline"
                      >
                        Full results &rarr;
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between py-2">
                    <span className="font-f1-sans text-xs uppercase font-bold text-[#888899] tracking-wider">
                      {race.sprint ? 'Scheduled · Sprint weekend' : 'Scheduled Event'}
                    </span>
                    {sport === 'f1' && (
                      <button
                        onClick={onOpenLiveModal}
                        className="font-f1-sans text-[11px] uppercase tracking-wider font-black text-[#E10600] hover:underline"
                      >
                        Track Telemetry &rarr;
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {openRound !== null && (
        <RaceResultsModal
          year={season}
          yearLabel={isSeries(sport) ? undefined : String(season)}
          round={openRound}
          isDark={isDark}
          onClose={() => setOpenRound(null)}
          load={() =>
            isSeries(sport)
              ? loadSeriesResult(sport, season, openRound)
              : isMotoGP
              ? loadMotoGPResultView(season, openRound)
              : loadF1RaceResult(season, openRound, f1Events?.find((e) => e.round === openRound))
          }
        />
      )}
    </div>
  );
};

const InfoLine: React.FC<{ label: string; value?: string | null; strong?: boolean; accent?: string }> = ({
  label,
  value,
  strong,
  accent,
}) => (
  <div className="flex justify-between items-center gap-3 font-f1-sans text-xs">
    <span className="uppercase text-[#888899] font-bold tracking-wider text-[10px] shrink-0">{label}</span>
    <span
      className={strong ? 'font-f1-title font-black text-sm text-right' : 'font-f1-sans font-bold text-xs text-right'}
      style={strong ? { color: accent } : undefined}
    >
      {value ?? '—'}
    </span>
  </div>
);

/** MotoGP results in the shared shape, with team colours borrowed from the standings file. */
function loadMotoGPResultView(year: number, round: number): Promise<RaceResultView> {
  const colors = loadMotoGPStandings(year)
    .then((st) => {
      const map = new Map<string, { bg: string; text: string }>();
      for (const d of st.drivers) if (d.teamColor) map.set(d.team, { bg: d.teamColor, text: d.teamTextColor ?? '#FFFFFF' });
      return map;
    })
    .catch(() => new Map<string, { bg: string; text: string }>());   // colours are optional
  return Promise.all([loadMotoGPRaceResult(year, round), colors]).then(([r, map]) => {
    const row = (x: MotoGPResultRow): RaceResultRow => ({
      pos: x.pos,
      posText: x.pos != null ? String(x.pos) : 'NC',
      number: x.number,
      name: x.name,
      country: x.country,
      team: x.team,
      manufacturer: x.constructor,
      teamColor: map.get(x.team)?.bg ?? null,
      teamTextColor: map.get(x.team)?.text ?? null,
      timeOrGap: x.timeOrGap,
      points: x.points,
      finished: x.status === 'finished',
    });
    return {
      round: r.round,
      name: r.name,
      circuit: r.circuit,
      country: r.country,
      countryName: r.countryName,
      dateStart: r.dateStart,
      dateEnd: r.dateEnd,
      race: r.race.map(row),
      sprint: r.sprint.map(row),
      pole: r.pole,
      fastestLap: r.fastestLap,
    };
  });
}

/** Full race / sprint classification of one round, in a pop-up. Works for any sport: it shows the shared
 *  RaceResultView, and `load` is that sport's loader. */
const RaceResultsModal: React.FC<{
  year: number;
  /** Printed after the dates; when absent, the year of the round's last day (Formula E seasons span two years). */
  yearLabel?: string;
  round: number;
  load: () => Promise<RaceResultView>;
  isDark: boolean;
  onClose: () => void;
}> = ({ year, yearLabel, round, load, isDark, onClose }) => {
  const [result, setResult] = useState<RaceResultView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [session, setSession] = useState<'race' | 'sprint'>('race');

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setSession('race');
    load()
      .then((r) => !cancelled && setResult(r))
      .catch((err: Error) => !cancelled && setError(err.message));
    return () => {
      cancelled = true;
    };
    // `load` is a new function on every render of the page, so it is not a dependency:
    // the year and round are what identify the request.
  }, [year, round]);

  // Escape closes the pop-up.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const rows: RaceResultRow[] = result ? (session === 'race' ? result.race : result.sprint) : [];
  const hasSprint = (result?.sprint.length ?? 0) > 0;
  const grid = 'grid grid-cols-[40px_minmax(0,2.2fr)_minmax(0,2fr)_minmax(0,1.1fr)_44px] gap-2';

  return (
    <div
      className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-start md:items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={result ? `${result.name} results` : 'Race results'}
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-3xl rounded border shadow-2xl overflow-hidden ${
          isDark ? 'bg-[#121217] border-[#2A2A36] text-[#F3F4F6]' : 'bg-[#FFFFFF] border-[#E2E2E8] text-[#111115]'
        }`}
      >
        <div className="h-1 w-full bg-[#E10600]" />
        <div className={`flex justify-between items-start gap-4 p-5 border-b ${isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'}`}>
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="font-f1-title font-black text-xs px-2 py-0.5 bg-[#E10600] text-white rounded-[2px]">
                R{String(round).padStart(2, '0')}
              </span>
              <span className="font-f1-sans text-[11px] uppercase font-bold text-[#888899] tracking-wider">
                {result?.dateStart && result?.dateEnd
                  ? `${formatDates(result.dateStart, result.dateEnd)} ${yearLabel ?? result.dateEnd.slice(0, 4)}`
                  : yearLabel ?? ''}
              </span>
            </div>
            <h2 className="font-f1-title text-2xl md:text-3xl font-black uppercase tracking-tight leading-none">
              {result ? (
                <>
                  <Flag iso2={result.country} title={result.countryName} className="w-7 h-5 mr-2 align-[2px]" />
                  {result.name}
                </>
              ) : error ? (
                'Results unavailable'
              ) : (
                'Loading…'
              )}
            </h2>
            {result && (
              <p className="font-f1-sans text-xs text-[#888899] uppercase font-semibold tracking-wider mt-1">
                {result.circuit}
                {result.note ? ` · ${result.note}` : ''}
              </p>
            )}
          </div>
          <button onClick={onClose} className="text-[#888899] hover:text-[#E10600] text-2xl leading-none" aria-label="Close">
            ×
          </button>
        </div>

        {error && <p className="p-5 font-mono-f1 text-xs text-[#E8C547]">{error}</p>}

        {result && (
          <div className="p-5 flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-x-6 gap-y-1 font-f1-sans text-xs">
                {result.pole && (
                  <span>
                    <span className="uppercase text-[#888899] font-bold tracking-wider text-[10px] mr-2">Pole</span>
                    <span className="font-bold">{result.pole.name}</span>{' '}
                    <span className="font-mono-f1 text-[#888899]">{result.pole.time}</span>
                  </span>
                )}
                {result.fastestLap && (
                  <span>
                    <span className="uppercase text-[#888899] font-bold tracking-wider text-[10px] mr-2">Fastest lap</span>
                    <span className="font-bold">{result.fastestLap.name}</span>{' '}
                    <span className="font-mono-f1 text-[#A855F7] font-black">{result.fastestLap.time} ★</span>
                  </span>
                )}
              </div>
              {hasSprint && (
                <div role="group" aria-label="Race or sprint" className={`flex rounded border overflow-hidden ${isDark ? 'border-[#2A2A36]' : 'border-[#D4D4DC]'}`}>
                  {(['race', 'sprint'] as const).map((s) => (
                    <button
                      key={s}
                      onClick={() => setSession(s)}
                      aria-pressed={session === s}
                      className={`font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-1.5 transition-colors ${
                        session === s
                          ? 'bg-[#E10600] text-white'
                          : isDark
                          ? 'bg-[#121217] text-[#888899] hover:text-white'
                          : 'bg-[#FFFFFF] text-[#666677] hover:text-black'
                      }`}
                    >
                      {result.sessionLabels ? result.sessionLabels[s === 'race' ? 0 : 1] : s === 'race' ? 'Race' : 'Sprint'}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className={`border rounded overflow-hidden ${isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'}`}>
              <div className={`${grid} px-4 py-2.5 font-f1-sans text-[10px] uppercase tracking-[0.18em] font-black ${
                isDark ? 'bg-[#16161D] text-[#888899]' : 'bg-[#F4F4F8] text-[#666677]'
              }`}>
                <div>Pos</div>
                <div>
                  {result.race.some((r) => r.category) ? 'Drivers' : result.race.some((r) => r.manufacturer) ? 'Rider' : 'Driver'}
                </div>
                <div>Team</div>
                <div className="text-right">Time / Gap</div>
                <div className="text-right">Pts</div>
              </div>
              <div className="max-h-[55vh] overflow-y-auto">
                {rows.map((r) => (
                  <div
                    key={`${r.number}-${r.name}`}
                    className={`${grid} px-4 py-2 items-center border-t font-f1-sans text-xs ${
                      isDark ? 'border-[#1C1C24]' : 'border-[#F0F0F4]'
                    } ${r.finished ? '' : 'opacity-55'} ${r.pos === 1 ? (isDark ? 'bg-[#E10600]/10' : 'bg-[#E10600]/5') : ''}`}
                  >
                    <div className="font-f1-title font-black">{r.posText}</div>
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-7 h-5 rounded-[2px] shrink-0 flex items-center justify-center font-mono-f1 text-[10px] font-black"
                        style={{ backgroundColor: r.teamColor ?? '#55555F', color: r.teamTextColor ?? '#FFFFFF' }}
                      >
                        {r.number ?? ''}
                      </span>
                      <span className="font-bold truncate">
                        <Flag iso2={r.country} className="mr-1.5" />
                        {r.name}
                      </span>
                    </div>
                    <div className="text-[#888899] font-semibold truncate">
                      {r.team}
                      {r.manufacturer && <span className="text-[10px]"> · {r.manufacturer}</span>}
                      {r.category && <span className="text-[10px] text-[#E8C547]"> · {r.category}</span>}
                    </div>
                    <div className={`text-right font-mono-f1 ${!r.finished ? 'text-[#E10600] font-black' : r.pos === 1 ? 'font-black text-[#00D2BE]' : ''}`}>
                      {r.timeOrGap}
                    </div>
                    <div className="text-right font-mono-f1 font-black">{r.points || ''}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
