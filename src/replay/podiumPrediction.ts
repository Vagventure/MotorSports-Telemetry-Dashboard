/**
 * The race-result model's stored prediction for one race: each driver's chance
 * of finishing on the podium, highest first. Computed once offline
 * (ml/src/export_podium_predictions.py, a Random Forest trained only on earlier
 * races) and read here; nothing is predicted in the browser.
 */

import type { CatalogRace } from './raceCatalog';
import { raceId } from './raceCatalog';
import { API_URL } from '../data/apiUrl';

export interface PodiumPrediction {
  model: string;
  trainedOn: string;
  /** Highest podium chance first; the first three are the predicted podium. */
  drivers: { code: string; team: string; grid: number; podiumChance: number }[];
}

export async function loadPodiumPrediction(
  race: CatalogRace,
  signal?: AbortSignal
): Promise<PodiumPrediction | null> {
  if (!race.podiumPrediction) return null;
  const res = await fetch(`${API_URL}/races/${race.year}/${race.round}/podium`, { signal });
  if (!res.ok) throw new Error(`Podium prediction for ${race.name} could not be loaded (${res.status})`);
  return (await res.json()) as PodiumPrediction;
}

/**
 * The collaborator's finishing-order and DNF predictions for one race (gradient boosting, trained only
 * on earlier races), stored by ml/src/export_finish_dnf_predictions.py.
 */
export interface FinishPrediction {
  model: string;
  /** "predicted after qualifying, with the real grid as an input" */
  finishingOrder: string;
  dnf: string;
  trainedOn: string;
  expectedRetirements: number;
  /** In predicted finishing order. */
  drivers: { code: string; team: string; grid: number | null; predictedFinish: number; dnfProbability: number }[];
}

export async function loadFinishPrediction(race: CatalogRace, signal?: AbortSignal): Promise<FinishPrediction | null> {
  if (!race.finishPrediction) return null;
  const res = await fetch(`${API_URL}/races/${race.year}/${race.round}/finish`, { signal });
  if (!res.ok) throw new Error(`Finish prediction for ${race.name} could not be loaded (${res.status})`);
  return (await res.json()) as FinishPrediction;
}
