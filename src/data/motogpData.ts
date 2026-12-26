/**
 * MotoGP data for the site.
 *
 * Championship standings are fetched offline by ml/src/motogp/fetch_standings.py (the MotoGP
 * results API refuses requests from a browser) into server/data/motogp/standings_<year>.json.
 * Team colours and rider photos come from the API's teams list, added by the same script.
 * This module reads those files and returns the same shape as the F1 standings
 * (ChampionshipStandings in ../types), so pages can treat both sports alike.
 */

import type { ChampionshipStandings, StandingsTeam } from '../types';
import { API_URL } from './apiUrl';

/** Seasons with a standings file, newest first. */
export const MOTOGP_STANDINGS_SEASONS = [2026, 2025];

/** The file as fetch_standings.py writes it. */
interface MotoGPStandingsFile {
  year: number;
  afterEvent: string;
  riders: {
    pos: number;
    number: number;
    name: string;
    country: string;
    team: string;
    constructor: string;
    points: number;
    wins: number;
    podiums: number;
    /** Official team colour; for a team whose own colour is only a placeholder, its manufacturer's. */
    teamColor: string | null;
    teamTextColor: string | null;
    headshot: string | null;
  }[];
  teams: StandingsTeam[];
  constructors: StandingsTeam[];
}

const cache = new Map<number, Promise<ChampionshipStandings>>();

function splitName(full: string): { firstName: string; lastName: string } {
  const i = full.indexOf(' ');
  return i < 0 ? { firstName: '', lastName: full } : { firstName: full.slice(0, i), lastName: full.slice(i + 1) };
}

export function loadMotoGPStandings(year: number): Promise<ChampionshipStandings> {
  let pending = cache.get(year);
  if (!pending) {
    pending = fetch(`${API_URL}/motogp/standings/${year}`)
      .then((res) => {
        if (!res.ok) throw new Error(`No MotoGP standings for ${year} (${res.status})`);
        return res.json() as Promise<MotoGPStandingsFile>;
      })
      .then((file) => ({
        sport: 'motogp' as const,
        year: file.year,
        // The fetch script writes "(round17)"; tidy it either way.
        afterEvent: file.afterEvent.replace(/\(round(\d)/, '(round $1'),
        drivers: file.riders.map(({ constructor: manufacturer, ...r }) => ({ ...r, manufacturer, ...splitName(r.name) })),
        constructors: file.constructors,
        teams: file.teams,
      }));
    cache.set(year, pending);
    pending.catch(() => cache.delete(year));   // a failed load can be retried
  }
  return pending;
}

/* ------------------------------------------------------------------ */
/* Calendar and race results                                            */
/* ------------------------------------------------------------------ */
/* Written by ml/src/motogp/fetch_results.py:
 *   server/data/motogp/calendar_<year>.json          every Grand Prix, with winners once held
 *   server/data/motogp/results/<year>_R<round>.json  race + sprint classification, pole, fastest lap */

export const MOTOGP_CALENDAR_SEASONS = [2026, 2025];

export interface MotoGPEvent {
  round: number;
  name: string;
  shortName: string;
  /** ISO 2-letter country code. */
  country: string;
  countryName: string;
  circuit: string;
  place: string | null;
  dateStart: string;
  dateEnd: string;
  status: 'finished' | 'upcoming';
  /** Only for finished events. */
  winner?: string | null;
  podium?: string[];
  sprintWinner?: string | null;
  pole?: string | null;
}

export interface MotoGPResultRow {
  /** null when not classified. */
  pos: number | null;
  number: number;
  name: string;
  country: string;
  team: string;
  constructor: string;
  /** Winner's race time, "+4.260", "+1 Lap" or "DNF". */
  timeOrGap: string;
  laps: number;
  points: number;
  status: 'finished' | 'dnf';
}

/** A results file: the event's details plus full classifications (without the calendar's headline fields). */
export interface MotoGPRaceResult extends Omit<MotoGPEvent, 'winner' | 'podium' | 'sprintWinner' | 'pole'> {
  race: MotoGPResultRow[];
  /** Empty when the event had no sprint. */
  sprint: MotoGPResultRow[];
  pole: { name: string; time: string | null } | null;
  fastestLap: { name: string; time: string | null } | null;
  /** Track conditions at the race and the sprint; null where MotoGP published no reading. */
  conditions?: { race: MotoGPConditions | null; sprint: MotoGPConditions | null };
}

/** One session's conditions as MotoGP reports them. Temperatures can be missing (Brazil 2026). */
export interface MotoGPConditions {
  /** "Dry" or "Wet". */
  track: string;
  /** "Clear", "Partly Cloudy", "Heavy Rain", ... */
  weather: string | null;
  airC: number | null;
  trackC: number | null;
  humidityPct: number | null;
}

function getJson<T>(url: string, what: string): Promise<T> {
  return fetch(url).then((res) => {
    if (!res.ok) throw new Error(`No MotoGP ${what} (${res.status})`);
    return res.json() as Promise<T>;
  });
}

export function loadMotoGPCalendar(year: number): Promise<MotoGPEvent[]> {
  return getJson<{ year: number; events: MotoGPEvent[] }>(`${API_URL}/motogp/calendar/${year}`, `calendar for ${year}`).then(
    (file) => file.events
  );
}

export function loadMotoGPRaceResult(year: number, round: number): Promise<MotoGPRaceResult> {
  return getJson<MotoGPRaceResult>(`${API_URL}/motogp/results/${year}/${round}`, `results for ${year} round ${round}`);
}

/* ------------------------------------------------------------------ */
/* Rider line-up                                                        */
/* ------------------------------------------------------------------ */
/* Written by ml/src/motogp/fetch_riders.py into server/data/motogp/riders_<year>.json. */

export const MOTOGP_RIDER_SEASONS = [2026, 2025];

export interface MotoGPRider {
  number: number;
  firstName: string;
  lastName: string;
  /** ISO 2-letter country code. */
  country: string | null;
  countryName: string | null;
  birthDate: string | null;
  birthCity: string | null;
  age: number | null;
  /** First season in Grand Prix racing. */
  since: number | null;
  team: string;
  manufacturer: string | null;
  teamColor: string | null;
  teamTextColor: string | null;
  colorFromManufacturer: boolean;
  photo: string | null;
  /** Official = full season; Substitute / Wildcard = some rounds only. */
  role: 'Official' | 'Substitute' | 'Wildcard' | string;
  championshipPos: number | null;
  points: number;
  wins: number;
  podiums: number;
}

export interface MotoGPRiderLineup {
  year: number;
  /** Full-season riders, in championship order. */
  grid: MotoGPRider[];
  /** Substitutes and wildcards. */
  others: MotoGPRider[];
}

export function loadMotoGPRiders(year: number): Promise<MotoGPRiderLineup> {
  // The server already turns the photo paths into real URLs ("/api/motogp/riders/2025/93-marquez.webp").
  return getJson<MotoGPRiderLineup>(`${API_URL}/motogp/riders/${year}`, `riders for ${year}`);
}
