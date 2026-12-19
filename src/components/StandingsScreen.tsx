import React, { useEffect, useState } from 'react';
import { F1_STANDINGS_SEASONS, loadF1Standings } from '../data/f1Data';
import { MOTOGP_STANDINGS_SEASONS, loadMotoGPStandings } from '../data/motogpData';
import { SERIES, loadSeriesStandings } from '../data/seriesData';
import { largeHeadshot } from '../replay/raceSummary';
import { ChampionshipStandings, Driver, StandingsDriver, ThemeMode } from '../types';

export type StandingsSport = ChampionshipStandings['sport'];

/** Everything that differs between sports: where the data comes from, and the words used. */
const SPORTS: Record<
  StandingsSport,
  {
    seasons: number[];
    load: (year: number) => Promise<ChampionshipStandings>;
    blurb: string;
    person: string;      // "Driver" / "Rider"
    vehicle: string;     // "car" / "bike"
    /** How to print a season (Formula E: "2025-26"). */
    seasonLabel?: (season: number) => string;
    /** The second table's name, and whether a separate teams' table exists alongside it. */
    constructorsLabel?: string;
    /** Header of the drivers table's second column. */
    teamColumn?: string;
  }
> = {
  f1: {
    seasons: F1_STANDINGS_SEASONS,
    load: loadF1Standings,
    blurb: 'Official FIA Formula 1 World Championship points, podium counts, and constructor classification.',
    person: 'Driver',
    vehicle: 'car',
  },
  motogp: {
    seasons: MOTOGP_STANDINGS_SEASONS,
    load: loadMotoGPStandings,
    blurb: 'FIM MotoGP World Championship: riders, teams and constructors.',
    person: 'Rider',
    vehicle: 'bike',
    teamColumn: 'Team',
  },
  formulae: {
    seasons: SERIES.formulae.seasons,
    load: (s) => loadSeriesStandings('formulae', s),
    blurb: SERIES.formulae.standingsBlurb,
    person: 'Driver',
    vehicle: 'car',
    seasonLabel: SERIES.formulae.seasonLabel,
    constructorsLabel: 'Manufacturers',
    teamColumn: 'Team',
  },
  gt3: {
    seasons: SERIES.gt3.seasons,
    load: (s) => loadSeriesStandings('gt3', s),
    blurb: SERIES.gt3.standingsBlurb,
    person: 'Driver',
    vehicle: 'car',
    constructorsLabel: 'Teams',
    teamColumn: 'Team · Car',
  },
};

interface StandingsScreenProps {
  onSelectDriver: (driver: Driver) => void;
  onOpenLiveModal: () => void;
  theme?: ThemeMode;
  /** Which championship to show. Defaults to F1. */
  sport?: StandingsSport;
}

export const StandingsScreen: React.FC<StandingsScreenProps> = ({
  onSelectDriver,
  onOpenLiveModal,
  theme = 'dark',
  sport = 'f1',
}) => {
  const config = SPORTS[sport];
  const [showFullDrivers, setShowFullDrivers] = useState(false);
  const [selectedSeason, setSelectedSeason] = useState<number>(config.seasons[0]);
  const [standings, setStandings] = useState<ChampionshipStandings | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // MotoGP has a separate teams' championship next to the constructors'.
  const [teamTable, setTeamTable] = useState<'constructors' | 'teams'>('constructors');
  // GT3: which championship (the overall one, or a class: Gold, Silver, Bronze Cup).
  const [classKey, setClassKey] = useState<string>('overall');

  // A different sport starts again from its latest season.
  useEffect(() => {
    setSelectedSeason(SPORTS[sport].seasons[0]);
    setStandings(null);
    setTeamTable('constructors');
    setClassKey('overall');
  }, [sport]);

  // Real standings for the chosen sport and season (public/<sport>/standings_<year>.json).
  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    SPORTS[sport].load(selectedSeason)
      .then((s) => {
        if (!cancelled) setStandings(s);
      })
      .catch((err: Error) => {
        if (!cancelled) setLoadError(err.message);
      });
    return () => {
      cancelled = true;
    };
  }, [sport, selectedSeason]);

  const isDark = theme === 'dark';
  // While another season (or sport) loads, the previous one stays on screen, dimmed.
  const stale = standings !== null && (standings.year !== selectedSeason || standings.sport !== sport);
  const classes = standings?.classes ?? [];
  const selectedClass = classes.find((c) => c.key === classKey) ?? null;
  const drivers = (selectedClass ? selectedClass.drivers : standings?.drivers) ?? [];
  const hasTeams = !selectedClass && (standings?.teams?.length ?? 0) > 0;
  const constructors =
    (selectedClass
      ? selectedClass.constructors
      : teamTable === 'teams' && hasTeams
      ? standings?.teams
      : standings?.constructors) ?? [];
  const displayedDrivers = showFullDrivers ? drivers : drivers.slice(0, 7);

  // The driver pop-up uses the app's older Driver shape; build one from the standings row.
  const toDriver = (d: StandingsDriver): Driver => ({
    id: d.code ?? String(d.number),
    rank: d.pos,
    number: d.number,
    carNumber: d.number,
    firstName: d.firstName,
    lastName: d.lastName,
    code: d.code ?? '',
    team: d.team,
    teamColor: d.teamColor ?? '#888899',
    points: d.points,
    wins: d.wins,
    podiums: d.podiums,
    country: '',
    flagUrl: '',
    portraitUrl: largeHeadshot(d.headshot ?? null) ?? '',
    bio: `${d.name} ${sport === 'motogp' ? 'rides' : 'drives'} ${config.vehicle} #${d.number} for ${d.team}${
      d.manufacturer ? ` (${d.manufacturer})` : ''
    }: P${d.pos} in the ${standings?.year} championship with ${d.points} points, ${d.wins} ${d.wins === 1 ? 'win' : 'wins'} and ${d.podiums} ${d.podiums === 1 ? 'podium' : 'podiums'}, after the ${standings?.afterEvent}.`,
  });

  return (
    <div className="max-w-[1500px] mx-auto pb-8">
      {/* Page Title & F1 Header */}
      <div className={`flex flex-col sm:flex-row sm:items-end justify-between mb-8 pb-5 border-b gap-4 ${
        isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'
      }`}>
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="bg-[#E10600] text-white font-f1-sans text-[10px] font-black uppercase tracking-[0.25em] px-2 py-0.5 rounded-[2px]">
              Season {config.seasonLabel ? config.seasonLabel(selectedSeason) : selectedSeason}
            </span>
            <span className="text-[10px] uppercase tracking-[0.25em] font-f1-sans font-bold text-[#888899]">
              {standings && !stale ? `After ${standings.afterEvent}` : 'Loading…'}
            </span>
          </div>
          <h1 className="font-f1-title text-4xl md:text-6xl font-black tracking-tight leading-none uppercase">
            WORLD <span className="text-[#E10600]">STANDINGS</span>
          </h1>
          <p className="font-f1-sans text-sm text-[#888899] mt-2 max-w-xl">
            {config.blurb}
          </p>
        </div>

        {/* Season selector */}
        <div className="flex items-center gap-2 self-start sm:self-auto font-f1-sans text-xs">
          <span className="uppercase tracking-[0.2em] font-bold text-[#888899]">Season:</span>
          {config.seasons.map((season) => (
            <button
              key={season}
              onClick={() => setSelectedSeason(season)}
              className={`font-f1-sans text-xs uppercase tracking-wider font-bold px-3.5 py-1.5 rounded transition-all ${
                selectedSeason === season
                  ? 'bg-[#E10600] text-white shadow-[0_2px_8px_rgba(225,6,0,0.35)]'
                  : isDark
                  ? 'bg-[#181820] text-[#9A9AA8] border border-[#2A2A36] hover:border-[#E10600]'
                  : 'bg-[#FFFFFF] text-[#555566] border border-[#D4D4DC] hover:border-[#E10600]'
              }`}
            >
              {config.seasonLabel ? config.seasonLabel(season) : season}
            </button>
          ))}
        </div>
      </div>

      {loadError && <p className="font-mono-f1 text-xs text-[#E8C547] mb-4">{loadError}</p>}

      {/* GT3: the overall championship or one of the class championships */}
      {classes.length > 0 && (
        <div role="group" aria-label="Championship" className="flex flex-wrap items-center gap-2 mb-6">
          <span className="font-f1-sans text-xs uppercase tracking-[0.2em] font-bold text-[#888899] mr-1">Championship:</span>
          {[{ key: 'overall', label: 'Overall' }, ...classes.map((c) => ({ key: c.key, label: c.label }))].map((c) => (
            <button
              key={c.key}
              onClick={() => setClassKey(c.key)}
              aria-pressed={c.key === 'overall' ? !selectedClass : classKey === c.key}
              className={`font-f1-sans text-xs uppercase tracking-wider font-bold px-3.5 py-1.5 rounded transition-all ${
                (c.key === 'overall' ? !selectedClass : classKey === c.key)
                  ? 'bg-[#E10600] text-white shadow-[0_2px_8px_rgba(225,6,0,0.35)]'
                  : isDark
                  ? 'bg-[#181820] text-[#9A9AA8] border border-[#2A2A36] hover:border-[#E10600]'
                  : 'bg-[#FFFFFF] text-[#555566] border border-[#D4D4DC] hover:border-[#E10600]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}

      {/* Split View Layout */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 gap-8 transition-opacity ${stale ? 'opacity-50' : ''}`}>
        {/* Left: Drivers Championship Table (8 cols) */}
        <div className="lg:col-span-8 flex flex-col gap-4">
          <div className="flex flex-wrap justify-between items-center gap-2 pb-2">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 bg-[#E10600] rounded-[2px]"></span>
              <h2 className="font-f1-title text-2xl font-black uppercase tracking-tight">
                {selectedClass ? `${selectedClass.label} ${config.person}s` : `${config.person}s Championship`}
              </h2>
            </div>
            <button
              onClick={() => setShowFullDrivers(!showFullDrivers)}
              className="font-f1-sans text-xs uppercase tracking-[0.15em] text-[#E10600] hover:text-[#FF1801] transition-colors flex items-center gap-1 cursor-pointer font-black"
            >
              <span>{showFullDrivers ? 'Show Top 7' : `View All ${drivers.length} ${config.person}s`}</span>
              <span className="material-symbols-outlined text-sm">
                {showFullDrivers ? 'expand_less' : 'expand_more'}
              </span>
            </button>
          </div>

          <div className={`border rounded overflow-hidden flex flex-col shadow-sm transition-colors ${
            isDark ? 'bg-[#121217] border-[#22222A]' : 'bg-[#FFFFFF] border-[#E2E2E8]'
          }`}>
            {/* Table Header Row */}
            <div className={`grid grid-cols-12 gap-2 px-6 py-3.5 border-b font-f1-sans text-[11px] uppercase tracking-[0.2em] font-black ${
              isDark
                ? 'bg-[#16161D] border-[#22222A] text-[#888899]'
                : 'bg-[#F4F4F8] border-[#E2E2E8] text-[#666677]'
            }`}>
              <div className="col-span-2 sm:col-span-1 text-center">POS</div>
              <div className="col-span-7 sm:col-span-7 pl-2">{config.person} & {config.teamColumn ?? 'Constructor'}</div>
              <div className="col-span-2 text-center hidden sm:block">Wins</div>
              <div className="col-span-3 sm:col-span-2 text-right pr-2">Points</div>
            </div>

            {/* Drivers List */}
            {displayedDrivers.map((driver) => {
              const isP1 = driver.pos === 1;
              const isP2 = driver.pos === 2;
              const isP3 = driver.pos === 3;
              const teamColor = driver.teamColor ?? '#888899';

              return (
                <div
                  key={`${driver.pos}-${driver.name}`}
                  onClick={() => onSelectDriver(toDriver(driver))}
                  className={`grid grid-cols-12 gap-2 px-6 items-center transition-all cursor-pointer group relative border-b ${
                    isDark ? 'border-[#1C1C24]' : 'border-[#F0F0F4]'
                  } ${
                    isP1
                      ? isDark
                        ? 'py-4.5 bg-[#E10600]/10 hover:bg-[#E10600]/15'
                        : 'py-4.5 bg-[#E10600]/5 hover:bg-[#E10600]/10'
                      : isDark
                      ? 'py-3.5 hover:bg-[#181820]'
                      : 'py-3.5 hover:bg-[#F8F8FA]'
                  }`}
                >
                  {/* Left Red Racing Indicator on hover or P1 */}
                  {isP1 ? (
                    <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-[#E10600]"></div>
                  ) : (
                    <div className="absolute left-0 top-0 bottom-0 w-1 bg-transparent group-hover:bg-[#E10600] transition-colors"></div>
                  )}

                  {/* POS Column with F1 Badge */}
                  <div className="col-span-2 sm:col-span-1 text-center">
                    <span
                      className={`inline-flex items-center justify-center font-f1-title font-black rounded-[2px] ${
                        isP1
                          ? 'w-8 h-8 bg-[#E10600] text-white text-lg shadow-[0_0_10px_rgba(225,6,0,0.5)]'
                          : isP2
                          ? 'w-7 h-7 bg-[#C0C0C0] text-black text-base'
                          : isP3
                          ? 'w-7 h-7 bg-[#CD7F32] text-white text-base'
                          : isDark
                          ? 'w-7 h-7 bg-[#1E1E28] text-[#9A9AA8] text-base group-hover:text-white'
                          : 'w-7 h-7 bg-[#EAEAEE] text-[#555566] text-base group-hover:text-black'
                      }`}
                    >
                      {driver.pos}
                    </span>
                  </div>

                  {/* Driver Info Column */}
                  <div className="col-span-7 sm:col-span-7 pl-2 flex items-center gap-3.5">
                    {/* Car number in the team colour */}
                    <div
                      className="w-8 h-6 rounded-[2px] shrink-0 flex items-center justify-center font-mono-f1 text-[11px] font-black shadow-sm"
                      style={{ backgroundColor: teamColor, color: driver.teamTextColor ?? '#FFFFFF' }}
                      title={driver.number ? `${config.vehicle === 'car' ? 'Car' : 'Bike'} #${driver.number}` : driver.name}
                    >
                      {/* Formula E's standings carry no car numbers: show the driver's three-letter code instead. */}
                      {driver.number || driver.code || driver.lastName.slice(0, 3).toUpperCase()}
                    </div>

                    <div className="min-w-0">
                      <div className="font-f1-title text-base sm:text-lg font-black tracking-tight uppercase group-hover:text-[#E10600] transition-colors truncate">
                        {driver.firstName}{' '}
                        <span className="text-[#E10600]">{driver.lastName}</span>
                      </div>
                      <div className="flex items-center gap-2 font-f1-sans text-[11px] text-[#888899] font-bold uppercase tracking-wider">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: teamColor }}
                        ></span>
                        <span className="truncate">
                          {driver.team}
                          {driver.manufacturer ? ` · ${driver.manufacturer}` : ''}
                          {driver.country ? ` · ${driver.country}` : ''}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Wins Column */}
                  <div className="col-span-2 text-center hidden sm:block font-mono-f1 text-sm font-bold">
                    {driver.wins > 0 ? (
                      <span className="text-[#E10600] font-black">{driver.wins} W</span>
                    ) : (
                      <span className="text-[#666677]">-</span>
                    )}
                  </div>

                  {/* Points Column */}
                  <div className="col-span-3 sm:col-span-2 text-right pr-2 font-mono-f1">
                    <span
                      className={`font-black ${
                        isP1
                          ? 'text-2xl text-[#E10600]'
                          : isDark
                          ? 'text-lg text-white'
                          : 'text-lg text-[#111115]'
                      }`}
                    >
                      {driver.points}
                    </span>
                    <span className="text-[10px] text-[#888899] font-bold ml-1 uppercase">PTS</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Quick Action Helper Banner */}
          <div className={`flex items-center justify-between p-4 rounded border font-f1-sans text-xs ${
            isDark
              ? 'bg-[#15151C] border-[#22222A] text-[#9A9AA8]'
              : 'bg-[#F0F0F4] border-[#E2E2E8] text-[#555566]'
          }`}>
            <span>
              {sport === 'motogp'
                ? 'Select any rider above to see their season stats.'
                : sport === 'f1'
                ? 'Select any driver above to review verified career stats and speed telemetry.'
                : `Standings after ${standings?.afterEvent ?? 'the latest round'}. Full results are under Race Calendar.`}
            </span>
            {(sport === 'f1' || sport === 'motogp') && (
            <button
              onClick={onOpenLiveModal}
              className="text-[#E10600] hover:underline font-black uppercase tracking-wider text-[11px] flex items-center gap-1"
            >
              <span>{sport === 'motogp' ? 'Race Timing' : 'Live Simulator'}</span>
              <span>&rarr;</span>
            </button>
            )}
          </div>
        </div>

        {/* Right: Constructors Championship (4 cols) */}
        <div className="lg:col-span-4 flex flex-col gap-4">
          <div className="flex flex-wrap justify-between items-center gap-2 pb-2">
            <div className="flex items-center gap-3">
              <span className="w-2.5 h-2.5 bg-[#E10600] rounded-[2px]"></span>
              <h2 className="font-f1-title text-2xl font-black uppercase tracking-tight">
                {selectedClass
                  ? `${selectedClass.label} Teams`
                  : teamTable === 'teams' && hasTeams
                  ? 'Teams'
                  : config.constructorsLabel ?? 'Constructors'}
              </h2>
            </div>
            {hasTeams ? (
              <div
                role="group"
                aria-label="Constructors or teams championship"
                className={`flex rounded border overflow-hidden ${isDark ? 'border-[#2A2A36]' : 'border-[#D4D4DC]'}`}
              >
                {(['constructors', 'teams'] as const).map((t) => (
                  <button
                    key={t}
                    onClick={() => setTeamTable(t)}
                    aria-pressed={teamTable === t}
                    className={`font-f1-sans text-[10px] uppercase tracking-[0.12em] font-black px-2.5 py-1.5 transition-colors ${
                      teamTable === t
                        ? 'bg-[#E10600] text-white'
                        : isDark
                        ? 'bg-[#121217] text-[#888899] hover:text-white'
                        : 'bg-[#FFFFFF] text-[#666677] hover:text-black'
                    }`}
                  >
                    {t === 'constructors' ? config.constructorsLabel ?? 'Constructors' : 'Teams'}
                  </button>
                ))}
              </div>
            ) : (
              <span className="font-f1-sans text-xs text-[#888899] uppercase tracking-[0.2em] font-bold">
                {constructors.length} Teams
              </span>
            )}
          </div>

          <div className={`border rounded p-4 flex flex-col gap-3 shadow-sm ${
            isDark ? 'bg-[#121217] border-[#22222A]' : 'bg-[#FFFFFF] border-[#E2E2E8]'
          }`}>
            {constructors.map((team) => {
              const isP1Team = team.pos === 1;

              return (
                <div
                  key={team.name}
                  className={`flex items-center justify-between p-3 rounded transition-all relative overflow-hidden group ${
                    isP1Team
                      ? isDark
                        ? 'bg-[#E10600]/10 border border-[#E10600]/40'
                        : 'bg-[#E10600]/5 border border-[#E10600]/30'
                      : isDark
                      ? 'bg-[#181820] border border-[#22222A] hover:border-[#E10600]/40'
                      : 'bg-[#F8F8FA] border border-[#EAEAEF] hover:border-[#E10600]/40'
                  }`}
                >
                  {/* Left Accent Bar using Team Color */}
                  <div
                    className="absolute left-0 top-0 bottom-0 w-1.5"
                    style={{ backgroundColor: team.color ?? '#888899' }}
                  ></div>

                  <div className="flex items-center gap-3 pl-2">
                    <div className="font-f1-title text-lg font-black text-[#888899] w-6">
                      {team.pos}
                    </div>
                    <div>
                      <div className="font-f1-title font-black text-base uppercase tracking-tight group-hover:text-[#E10600] transition-colors">
                        {team.name}
                      </div>
                      <div className="font-f1-sans text-[10px] text-[#888899] uppercase font-bold tracking-wider">
                        {[
                          team.wins ? `${team.wins} ${team.wins === 1 ? 'win' : 'wins'}` : '',
                          (team.drivers ?? []).map((n) => n.split(' ').slice(-1)[0]).join(' / '),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    </div>
                  </div>

                  <div className="text-right font-mono-f1">
                    <span
                      className={`font-black ${
                        isP1Team ? 'text-xl text-[#E10600]' : 'text-base font-bold'
                      }`}
                    >
                      {team.points}
                    </span>
                    <span className="text-[9px] text-[#888899] ml-1 uppercase font-bold">PTS</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* MotoGP: the title fight, from the standings (MotoGP has no telemetry stream to show) */}
          {(sport === 'motogp' || sport === 'formulae') && standings && standings.drivers.length > 1 && (() => {
            const [leader, second] = [...standings.drivers].sort((a, b) => a.pos - b.pos);
            const lead = leader.points - second.points;
            return (
              <div className={`p-4 rounded border ${
                isDark ? 'bg-[#15151C] border-[#22222A]' : 'bg-[#F0F0F4] border-[#E2E2E8]'
              }`}>
                <div className="flex justify-between items-center mb-1.5 font-f1-sans text-xs">
                  <span className="font-black uppercase tracking-[0.18em] text-[10px] text-[#E10600]">
                    Title Fight
                  </span>
                  <span className="font-mono-f1 text-[11px] text-[#00D2BE] font-bold">
                    {lead > 0 ? `+${lead} PTS` : 'TIED'}
                  </span>
                </div>
                <div className="font-f1-sans text-[11px] font-bold uppercase tracking-wider mb-2">
                  {leader.lastName} leads {second.lastName}
                </div>
                <div className="h-1.5 w-full bg-black/20 rounded-full overflow-hidden" title={`${second.lastName} has ${second.points} of ${leader.points} points`}>
                  <div
                    className="h-full bg-[#E10600] rounded-full"
                    style={{ width: `${leader.points ? (second.points / leader.points) * 100 : 0}%` }}
                  ></div>
                </div>
                <div className="flex justify-between items-center mt-2.5 text-[10px] font-f1-sans text-[#888899] uppercase tracking-wider font-bold gap-3">
                  <span className="truncate">After {standings.afterEvent}</span>
                  <span className="shrink-0">{leader.points} – {second.points}</span>
                </div>
              </div>
            );
          })()}

          {/* Telemetry Latency Status */}
          {sport === 'f1' && (
          <div className={`p-4 rounded border ${
            isDark ? 'bg-[#15151C] border-[#22222A]' : 'bg-[#F0F0F4] border-[#E2E2E8]'
          }`}>
            <div className="flex justify-between items-center mb-1.5 font-f1-sans text-xs">
              <span className="font-black uppercase tracking-[0.18em] text-[10px] text-[#E10600]">
                Telemetry Stream
              </span>
              <span className="font-mono-f1 text-[11px] text-[#00D2BE] font-bold">99.9% LIVE</span>
            </div>
            <div className="h-1.5 w-full bg-black/20 rounded-full overflow-hidden">
              <div className="h-full bg-[#E10600] w-3/4 rounded-full"></div>
            </div>
            <div className="flex justify-between items-center mt-2.5 text-[10px] font-f1-sans text-[#888899] uppercase tracking-wider font-bold">
              <span>Monaco Harbor Sector</span>
              <span>12ms Latency</span>
            </div>
          </div>
          )}
        </div>
      </div>
    </div>
  );
};
