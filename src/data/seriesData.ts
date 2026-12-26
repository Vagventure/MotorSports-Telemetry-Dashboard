/**
 * Formula E and GT World Challenge Europe: standings, calendars and race results only (neither series publishes the
 * lap-by-lap timing a replay or telemetry page would need).
 *
 * The files are fetched offline from the series' official results pages (ml/src/formulae/fetch_formulae.py,
 * ml/src/gt3/fetch_gtwc.py) and are written already in the shapes the pages use: ChampionshipStandings for the
 * standings and RaceResultView for one round's results. This module only reads them.
 */

import type { ChampionshipStandings, RaceResultView } from '../types';
import { API_URL } from './apiUrl';

export type SeriesSport = 'formulae' | 'gt3';

export interface SeriesInfo {
  /** Folder under public/. */
  dir: string;
  /** Newest first. Formula E uses its own season numbers (12 = 2025-26); GT3 uses years. */
  seasons: number[];
  seasonLabel: (season: number) => string;
  /** Short tag and full name for page headers. */
  tag: string;
  championship: string;
  standingsBlurb: string;
  calendarBlurb: string;
  /** What the second standings table is called (Formula E: manufacturers; GT3 has only teams). */
  constructorsLabel: string;
}

const FE_LABELS: Record<number, string> = { 12: '2025-26', 11: '2024-25' };

export const SERIES: Record<SeriesSport, SeriesInfo> = {
  formulae: {
    dir: 'formulae',
    seasons: [12, 11],
    seasonLabel: (s) => FE_LABELS[s] ?? `Season ${s}`,
    tag: 'ABB FIA Formula E',
    championship: 'ABB FIA Formula E World Championship',
    standingsBlurb: "Formula E World Championship: drivers', teams' and manufacturers' standings.",
    calendarBlurb: 'Every E-Prix of the season, with the winner and the full race classification.',
    constructorsLabel: 'Manufacturers',
  },
  gt3: {
    dir: 'gt3',
    seasons: [2026, 2025],
    seasonLabel: (s) => String(s),
    tag: 'SRO GT World Challenge',
    championship: 'GT World Challenge Europe',
    standingsBlurb:
      "GT World Challenge Europe (GT3): overall and class (Gold, Silver, Bronze Cup) drivers' and teams' standings, Endurance and Sprint Cup combined.",
    calendarBlurb:
      'Every round of the season: Endurance Cup races and Sprint Cup double-headers, with the full classification of each race.',
    constructorsLabel: 'Teams',
  },
};

/** One round of a calendar file. */
export interface SeriesEvent {
  round: number;
  name: string;
  circuit: string;
  /** ISO 2-letter code for the flag, when known. */
  country: string | null;
  countryName: string;
  dateStart: string | null;
  dateEnd: string | null;
  status: 'finished' | 'upcoming';
  hasResults: boolean;
  winner?: string;
  winnerTeam?: string;
  /** Formula E: the winner's race time. GT3: the winning car. */
  winnerTime?: string;
  /** GT3 Sprint Cup rounds: the winners of Race 2. */
  secondWinner?: string;
  /** GT3: "Endurance Cup" or "Sprint Cup". */
  note?: string | null;
  /** Weather headline, e.g. "19°C · dry" (series_weather.py). */
  weather?: string | null;
}

function getJson<T>(url: string, what: string): Promise<T> {
  return fetch(url).then((res) => {
    if (!res.ok) throw new Error(`No ${what} (${res.status})`);
    return res.json() as Promise<T>;
  });
}

export function loadSeriesStandings(sport: SeriesSport, season: number): Promise<ChampionshipStandings> {
  return getJson(`${API_URL}/series/${SERIES[sport].dir}/standings/${season}`, `standings for ${SERIES[sport].seasonLabel(season)}`);
}

export function loadSeriesCalendar(sport: SeriesSport, season: number): Promise<SeriesEvent[]> {
  return getJson<{ events: SeriesEvent[] }>(
    `${API_URL}/series/${SERIES[sport].dir}/calendar/${season}`,
    `calendar for ${SERIES[sport].seasonLabel(season)}`
  ).then((f) => f.events);
}

export function loadSeriesResult(sport: SeriesSport, season: number, round: number): Promise<RaceResultView> {
  return getJson(`${API_URL}/series/${SERIES[sport].dir}/results/${season}/${round}`, `results for round ${round}`);
}
