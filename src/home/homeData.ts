/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import type { SportId } from '../transitions/SportTransition';

/**
 * The home page's own small data file (public/home/home.json, built by scripts/build-home-data.mjs).
 * The page is public and the data API needs a login, so nothing here calls the API.
 */

export interface LapTrace {
  code: string;
  lap: number;
  seconds: number;
  speed: number[];
  gear: number[];
  throttle: number[];
  brake: number[];
}

export interface RaceCar {
  code: string;
  label: string;
  color: string;
  s: number[]; // laps driven x 10000, one value every stepMs
  v?: number[]; // km/h at the same moments, where the sport's data has it
}

export interface GtCar extends RaceCar {
  crew: string;
  car: string;
  team: string;
  group: string; // Pro Cup, Gold Cup, ...
  best: string;
  result: string;
  pos: number | null;
}

export interface ECar extends RaceCar {
  name: string;
  team: string;
  pos: number;
  grid: number;
  result: string;
}

interface Race<Car> {
  stepMs: number;
  rate: number; // how many times faster than real time it is shown
  cars: Car[];
}

type Track = [number, number][];

export interface GameRace {
  round: number;
  event: string;
  field: { code: string; grid?: number; percent?: number }[]; // the favourites first
  real: string[];
}

export interface Game {
  hits: number;
  picks: number;
  colors: Record<string, string>;
  list: GameRace[];
}

export interface HomeData {
  f1: { metres: number; track: Track; laps: LapTrace[]; race: Race<RaceCar> };
  motogp: { metres: number; track: Track; speed: number[]; lean: number[]; race: Race<RaceCar> }; // lean: degrees, left is positive
  gt3: { track: Track; race: Race<GtCar> };
  formulae: { track: Track; race: Race<ECar> };
  games: Record<'f1' | 'motogp' | 'formulae', Game>;
}

const SPORTS: SportId[] = ['f1', 'motogp', 'gt3', 'formulae'];

// undefined while loading, null if the file could not be loaded (the page then simply shows less).
export function useHomeData(): HomeData | null | undefined {
  const [data, setData] = useState<HomeData | null | undefined>(undefined);

  useEffect(() => {
    let left = false;
    fetch('/home/home.json')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(String(response.status)))))
      .then((json: HomeData) => {
        // The file stores each car's distance as steps (smaller to download): add them up once.
        for (const sport of SPORTS) {
          for (const car of json[sport].race.cars) {
            let sum = 0;
            car.s = car.s.map((step) => (sum += step));
          }
        }
        if (!left) setData(json);
      })
      .catch(() => {
        if (!left) setData(null);
      });
    return () => {
      left = true;
    };
  }, []);

  return data;
}
