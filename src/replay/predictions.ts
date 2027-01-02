/**
 * Stored per-lap model predictions for one race.
 *
 * The model is run once per race offline and its output saved as JSON
 * (ml/src/export_predictions.py), so the replay only reads numbers — nothing
 * is computed in the browser. Each prediction for lap N was made from what was
 * known before lap N began; the actual time is in the same file, and it is up
 * to the HUD not to show it until the lap is over.
 */

import type { CatalogRace } from './raceCatalog';
import { raceId } from './raceCatalog';
import { API_URL } from '../data/apiUrl';

export type LapStatus = 'green' | 'yellow' | 'sc' | 'vsc' | 'red' | 'pit_in' | 'pit_out';

export interface LapPrediction {
  lap: number;
  /** Seconds; null when the model had too little history to predict. */
  predicted: number | null;
  actual: number | null;
  status: LapStatus | null;
}

export interface RacePredictions {
  event: string;
  model: string;
  trainedOn: string;
  greenLapMaeSeconds: number | null;
  /** Driver acronym → lap number → prediction. */
  byDriver: Map<string, Map<number, LapPrediction>>;
}

interface PredictionFile {
  event: string;
  model: string;
  trainedOn: string;
  greenLapMaeSeconds: number | null;
  drivers: Record<string, [number, number | null, number | null, LapStatus | null][]>;
}

export async function loadPredictions(
  race: CatalogRace,
  signal?: AbortSignal
): Promise<RacePredictions | null> {
  if (!race.predictions) return null;

  const res = await fetch(`${API_URL}/races/${race.year}/${race.round}/predictions`, { signal });
  if (!res.ok) throw new Error(`Predictions for ${race.name} could not be loaded (${res.status})`);
  const file = (await res.json()) as PredictionFile;

  const byDriver = new Map<string, Map<number, LapPrediction>>();
  for (const [acronym, rows] of Object.entries(file.drivers)) {
    const laps = new Map<number, LapPrediction>();
    for (const [lap, predicted, actual, status] of rows) {
      laps.set(lap, { lap, predicted, actual, status });
    }
    byDriver.set(acronym, laps);
  }

  return {
    event: file.event,
    model: file.model,
    trainedOn: file.trainedOn,
    greenLapMaeSeconds: file.greenLapMaeSeconds,
    byDriver,
  };
}

/** 95.412 → "1:35.412". */
export function formatLapTime(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(3).padStart(6, '0')}`;
}

export const STATUS_LABEL: Record<LapStatus, string> = {
  green: '',
  yellow: 'YEL',
  sc: 'SC',
  vsc: 'VSC',
  red: 'RED',
  pit_in: 'PIT',
  pit_out: 'OUT',
};
