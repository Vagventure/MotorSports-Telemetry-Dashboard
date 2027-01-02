/**
 * The races the replay can be pointed at, and how a picked race becomes an
 * OpenF1 session key.
 *
 * The list itself is generated offline from FastF1's schedule
 * (ml/src/export_race_catalog.py) so the selector works without a network
 * call — including while OpenF1 is locked during a live session. Session keys
 * are not stored: they are looked up from OpenF1 by year and race start time
 * the first time a race is loaded, which keeps the generated list free of IDs
 * that would have to be copied in by hand.
 */

import { of1 } from './openf1';
import type { Of1Session } from './types';
import { RACE_CATALOG } from './raceCatalog.generated';

export interface CatalogRace {
  year: number;
  round: number;
  name: string;
  circuit: string;
  country: string;
  /** Scheduled start of the Grand Prix itself (not the sprint), UTC. */
  raceStartUtc: string;
  sprint: boolean;
  /** False for races still to come; they are listed but cannot be loaded. */
  held: boolean;
  /** A race summary (classification, winner, fastest lap) exists in server/data/races/<year>_R<round>.json. */
  summary: boolean;
  /** Stored model predictions exist in server/data/predictions/<year>_R<round>.json. */
  predictions: boolean;
  /**
   * An offline replay pack exists in server/data/replay/<year>_R<round>/ (built from
   * FastF1), so the replay loads without any OpenF1 calls.
   */
  replayPack: boolean;
  /**
   * A stored race-result prediction (predicted podium) exists in
   * server/data/podium/<year>_R<round>.json, from ml/src/export_podium_predictions.py.
   */
  podiumPrediction: boolean;
  /**
   * Stored finishing-order and DNF predictions exist in server/data/finish/<year>_R<round>.json,
   * from ml/src/export_finish_dnf_predictions.py.
   */
  finishPrediction: boolean;
}

export { RACE_CATALOG };

export const CATALOG_SEASONS: number[] = [...new Set(RACE_CATALOG.map((r) => r.year))].sort(
  (a, b) => b - a
);

export function racesIn(year: number): CatalogRace[] {
  return RACE_CATALOG.filter((r) => r.year === year).sort((a, b) => a.round - b.round);
}

export function raceId(r: Pick<CatalogRace, 'year' | 'round'>): string {
  return `${r.year}_R${r.round}`;
}

export function findRace(id: string): CatalogRace | undefined {
  return RACE_CATALOG.find((r) => raceId(r) === id);
}

/** The race the replay opens on: the latest held race with stored predictions. */
export const DEFAULT_RACE: CatalogRace = (() => {
  const held = RACE_CATALOG.filter((r) => r.held);
  const withPredictions = held.filter((r) => r.predictions);
  const pool = withPredictions.length > 0 ? withPredictions : held;
  return pool.reduce((a, b) => (Date.parse(b.raceStartUtc) > Date.parse(a.raceStartUtc) ? b : a));
})();

/** A race session starts within this window of the schedule's start time. */
const MATCH_WINDOW_MS = 36 * 3600_000;

const sessionsByYear = new Map<number, Promise<Of1Session[]>>();

/**
 * Finds the OpenF1 key of a race's Grand Prix session. One request per season,
 * cached for the page's lifetime; a failed lookup is not cached so it can be
 * retried once OpenF1 is reachable again.
 */
export async function resolveSessionKey(race: CatalogRace, signal?: AbortSignal): Promise<number> {
  let pending = sessionsByYear.get(race.year);
  if (!pending) {
    pending = of1<Of1Session>('sessions', { year: race.year, session_name: 'Race' }, signal);
    sessionsByYear.set(race.year, pending);
    pending.catch(() => sessionsByYear.delete(race.year));
  }
  const sessions = await pending;

  const target = Date.parse(race.raceStartUtc);
  let best: Of1Session | null = null;
  let bestDiff = Infinity;
  for (const s of sessions) {
    const diff = Math.abs(Date.parse(s.date_start) - target);
    if (diff < bestDiff) {
      best = s;
      bestDiff = diff;
    }
  }
  if (!best || bestDiff > MATCH_WINDOW_MS) {
    throw new Error(`OpenF1 has no race session for the ${race.year} ${race.name} yet`);
  }
  return best.session_key;
}
