/**
 * Per-race summary for the telemetry page: classification, winner, fastest
 * lap, speed trap and the winner's lap-by-lap pace.
 *
 * Built offline from FastF1 (ml/src/export_race_summaries.py) and served as a
 * static file, so the page shows real results for any race even while OpenF1
 * is unreachable.
 */

import type { CatalogRace } from './raceCatalog';
import { raceId } from './raceCatalog';
import { API_URL } from '../data/apiUrl';

export interface ClassifiedDriver {
  /** null when not classified (DNF before 90%, DSQ, DNS). */
  pos: number | null;
  posText: string;
  code: string;
  number: string;
  firstName: string;
  lastName: string;
  team: string;
  teamColor: string | null;
  /** Winner's race time, gap, "+1 Lap", "DNF", "DSQ" or "DNS". */
  timeRet: string;
  pts: number;
  status: 'finished' | 'lapped' | 'dnf' | 'dsq' | 'dns';
  laps: number | null;
  headshotUrl: string | null;
}

export interface QualifyingDriver {
  pos: number | null;
  code: string;
  number: string | null;
  firstName: string | null;
  lastName: string;
  team: string | null;
  teamColor: string | null;
  /** Seconds; null when the driver did not reach (or set a time in) that segment. */
  q1: number | null;
  q2: number | null;
  q3: number | null;
  /** The driver's time in the last segment they reached, which decides their position. */
  best: number | null;
  gapToPole: number | null;
}

/**
 * Where the qualifying table came from: "fastf1" = official Q1/Q2/Q3 times;
 * "fastf1-rebuilt" = the same times, with the order rebuilt because FastF1's
 * positions were inconsistent; "dataset" = position and best time only.
 */
export type QualifyingSource = 'fastf1' | 'fastf1-rebuilt' | 'dataset';

export interface WinnerPaceLap {
  lap: number;
  time: number | null;
  compound: string | null;
  tyreLife: number | null;
  fuelKg: number | null;
  /** FastF1 track status digits seen during the lap ("1" = green only). */
  trackStatus: string;
}

export interface RaceConditions {
  /** Averages over the race. */
  airC: number | null;
  trackC: number | null;
  trackMinC: number | null;
  trackMaxC: number | null;
  humidityPct: number | null;
  pressureMbar: number | null;
  windKph: number | null;
  /** Share of the readings (about one a minute) with rain falling. */
  rainPct: number | null;
  readings: number;
}

export interface RaceSummary {
  year: number;
  round: number;
  event: string;
  officialName: string;
  circuit: string;
  country: string;
  date: string;
  scheduledLaps: number;
  airTempC: number | null;
  trackTempC: number | null;
  wet: boolean;
  /** Weather while the race ran, from F1's weather station (export_race_summaries.py). */
  conditions?: RaceConditions | null;
  winner: ClassifiedDriver;
  fastestLap: {
    code: string;
    lap: number;
    time: number;
    sectors: (number | null)[];
    sectorIsBest: boolean[];
  } | null;
  speedTrap: { code: string; kph: number; lap: number } | null;
  classification: ClassifiedDriver[];
  qualifying: QualifyingDriver[];
  qualifyingSource: QualifyingSource;
  winnerPace: WinnerPaceLap[];
}

type RawSummary = Omit<RaceSummary, 'winnerPace'> & {
  winnerPace: [number, number | null, string | null, number | null, number | null, string][];
};

const cache = new Map<string, Promise<RaceSummary>>();

export function loadRaceSummary(race: CatalogRace): Promise<RaceSummary> {
  const id = raceId(race);
  let pending = cache.get(id);
  if (!pending) {
    pending = fetch(`${API_URL}/races/${race.year}/${race.round}`)
      .then((res) => {
        if (!res.ok) throw new Error(`No summary for the ${race.year} ${race.name} (${res.status})`);
        return res.json() as Promise<RawSummary>;
      })
      .then((raw) => ({
        ...raw,
        winnerPace: raw.winnerPace.map(([lap, time, compound, tyreLife, fuelKg, trackStatus]) => ({
          lap,
          time,
          compound,
          tyreLife,
          fuelKg,
          trackStatus,
        })),
      }));
    cache.set(id, pending);
    // A failed load is not cached, so it can be retried.
    pending.catch(() => cache.delete(id));
  }
  return pending;
}

/** The F1 media service serves the same headshot at larger sizes. */
export function largeHeadshot(url: string | null): string | null {
  return url ? url.replace('transform/1col/', 'transform/4col/') : null;
}
