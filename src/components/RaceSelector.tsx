/**
 * Season, then race. Drives the whole telemetry page: the classification,
 * winner card, race stats and the replay all follow the race picked here.
 * Races still to come are listed (so the calendar is complete) but disabled.
 */

import React from 'react';
import { CATALOG_SEASONS, findRace, raceId, racesIn } from '../replay/raceCatalog';
import type { CatalogRace } from '../replay/raceCatalog';
import type { ThemeMode } from '../types';

interface RaceSelectorProps {
  race: CatalogRace;
  onSelect: (race: CatalogRace) => void;
  theme?: ThemeMode;
}

export const RaceSelector: React.FC<RaceSelectorProps> = ({ race, onSelect, theme = 'dark' }) => {
  const isDark = theme === 'dark';
  const races = racesIn(race.year);
  const selectClass = `font-f1-sans text-[11px] uppercase tracking-[0.08em] font-bold px-2.5 py-2 rounded border transition-colors focus:outline-none focus:border-[#E10600] ${
    isDark
      ? 'border-[#2A2A36] bg-[#121217] text-[#D6D6E0] hover:border-[#4A4A56]'
      : 'border-[#D4D4DC] bg-[#FFFFFF] text-[#111115] hover:border-[#A4A4AE]'
  }`;

  const pick = (next: CatalogRace | undefined) => {
    if (next && raceId(next) !== raceId(race)) onSelect(next);
  };

  const pickSeason = (year: number) => {
    const held = racesIn(year).filter((r) => r.held);
    // Land on the season's latest race that has actually been run.
    pick(held[held.length - 1] ?? racesIn(year)[0]);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="race-season">
        Season
      </label>
      <select
        id="race-season"
        value={race.year}
        onChange={(e) => pickSeason(Number(e.target.value))}
        className={selectClass}
      >
        {CATALOG_SEASONS.map((y) => (
          <option key={y} value={y}>
            {y}
          </option>
        ))}
      </select>
      <label className="sr-only" htmlFor="race-round">
        Race
      </label>
      <select
        id="race-round"
        value={raceId(race)}
        onChange={(e) => pick(findRace(e.target.value))}
        className={`${selectClass} max-w-[280px]`}
      >
        {races.map((r) => (
          <option key={raceId(r)} value={raceId(r)} disabled={!r.held}>
            {`R${r.round} · ${r.name.replace(' Grand Prix', ' GP')}${r.predictions ? ' · model' : ''}${
              r.held ? '' : ' · upcoming'
            }`}
          </option>
        ))}
      </select>
    </div>
  );
};
