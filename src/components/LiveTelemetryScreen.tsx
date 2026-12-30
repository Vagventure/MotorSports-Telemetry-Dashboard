import React, { useEffect, useMemo, useState } from 'react';
import { ThemeMode } from '../types';
import { RaceReplayPanel } from './RaceReplay/RaceReplayPanel';
import { RaceSelector } from './RaceSelector';
import { DEFAULT_RACE, raceId } from '../replay/raceCatalog';
import type { CatalogRace } from '../replay/raceCatalog';
import { largeHeadshot, loadRaceSummary } from '../replay/raceSummary';
import type { QualifyingDriver, RaceSummary, WinnerPaceLap } from '../replay/raceSummary';
import { formatLapTime } from '../replay/predictions';

interface LiveTelemetryScreenProps {
  onOpenLiveModal: () => void;
  /** Opens the race conditions (weather) window. */
  onOpenWeather?: () => void;
  activeSubTab?: string;
  onSubTabChange?: (tab: string) => void;
  theme?: ThemeMode;
}

/**
 * Everything on this page follows the race picked in the classification
 * header: the summary (classification, winner, fastest lap, speed trap, the
 * winner's pace) comes from a static per-race file built offline from FastF1,
 * and the replay below loads the same race from OpenF1.
 */
export const LiveTelemetryScreen: React.FC<LiveTelemetryScreenProps> = ({
  onOpenLiveModal,
  onOpenWeather,
  theme = 'dark'
}) => {
  const [race, setRace] = useState<CatalogRace>(DEFAULT_RACE);
  const [summary, setSummary] = useState<RaceSummary | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [table, setTable] = useState<'race' | 'qualifying'>('race');

  const isDark = theme === 'dark';
  const id = raceId(race);

  useEffect(() => {
    let cancelled = false;
    setSummaryError(null);
    if (!race.summary) {
      setSummary(null);
      setSummaryError(`No results stored for the ${race.year} ${race.name} yet.`);
      return;
    }
    setLoadingId(id);
    loadRaceSummary(race)
      .then((s) => {
        if (!cancelled) setSummary(s);
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setSummary(null);
          setSummaryError(err.message);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingId(null);
      });
    return () => {
      cancelled = true;
    };
  }, [id, race]);

  // While the next race's file is in flight the previous one stays on screen, dimmed.
  const stale = loadingId !== null;
  const winner = summary?.winner ?? null;
  const fastest = summary?.fastestLap ?? null;
  const winnerColor = winner?.teamColor ?? '#E10600';
  const headshot = largeHeadshot(winner?.headshotUrl ?? null);

  return (
    <div className="max-w-[1600px] mx-auto min-h-screen flex flex-col gap-8 pb-12">
      {/* Header Banner */}
      <div className={`flex flex-col sm:flex-row sm:items-end justify-between border-b pb-5 gap-4 ${
        isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'
      }`}>
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="bg-[#E10600] text-white font-f1-sans text-[10px] font-black uppercase tracking-[0.25em] px-2 py-0.5 rounded-[2px]">
              LIVE TELEMETRY
            </span>
            <span className="text-[10px] uppercase tracking-[0.25em] font-f1-sans font-bold text-[#888899]">
              {race.circuit} // {summary && !stale ? `${summary.scheduledLaps} Laps // ` : ''}
              {race.year} Round {race.round}
            </span>
          </div>
          <h1 className="font-f1-title text-4xl md:text-6xl font-black tracking-tight leading-none uppercase">
            RACE <span className="text-[#E10600]">TELEMETRY</span> & TIMING
          </h1>
          <p className="font-f1-sans text-sm text-[#888899] mt-2 max-w-2xl">
            Race results, the winner's tyre and fuel story, and a full replay of the{' '}
            {race.year} {race.name}.
          </p>
        </div>

        <div className="flex items-center gap-3 self-start sm:self-auto font-f1-sans text-xs">
          {onOpenWeather && (
            <button
              onClick={onOpenWeather}
              className={`flex items-center gap-2 px-4 py-2 uppercase tracking-wider font-bold rounded border transition-all ${
                isDark
                  ? 'bg-[#181820] border-[#30303C] text-white hover:border-[#E10600]'
                  : 'bg-[#FFFFFF] border-[#D4D4DC] text-[#111115] hover:border-[#E10600]'
              }`}
            >
              <span className="material-symbols-outlined text-[16px]">wb_sunny</span>
              Race conditions
            </button>
          )}
          <button
            onClick={onOpenLiveModal}
            className={`px-4 py-2 uppercase tracking-wider font-bold rounded border transition-all ${
              isDark
                ? 'bg-[#181820] border-[#30303C] text-white hover:border-[#E10600]'
                : 'bg-[#FFFFFF] border-[#D4D4DC] text-[#111115] hover:border-[#E10600]'
            }`}
          >
            Cockpit HUD
          </button>
        </div>
      </div>

      {summaryError && (
        <p className="font-mono-f1 text-xs text-[#E8C547]">{summaryError}</p>
      )}

      {/* Top Grid: Winner Card + Race Pace Card */}
      <div className={`grid grid-cols-1 lg:grid-cols-12 gap-8 transition-opacity ${stale ? 'opacity-50' : ''}`}>
        {/* Left: Winner, drawn in the winning team's colour */}
        <section
          className={`lg:col-span-7 relative h-[420px] sm:h-[460px] lg:h-[500px] border rounded overflow-hidden group shadow-lg ${
            isDark ? 'border-[#22222A]' : 'border-[#DCDCDE]'
          }`}
          style={{
            background: `radial-gradient(120% 90% at 85% 20%, ${winnerColor}AA 0%, ${winnerColor}33 45%, #0A0A0C 80%)`,
          }}
        >
          {winner && (
            <span className="absolute right-6 top-4 font-f1-title font-black text-[180px] sm:text-[240px] leading-none text-white/[0.06] select-none pointer-events-none">
              {winner.number}
            </span>
          )}
          {headshot && (
            <img
              key={headshot}
              src={headshot}
              alt={winner ? `${winner.firstName} ${winner.lastName}` : ''}
              className="absolute right-0 bottom-0 h-[88%] object-contain object-bottom group-hover:scale-[1.03] transition-transform duration-700 origin-bottom"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0C] via-[#0A0A0C]/40 to-transparent"></div>

          <div className="absolute bottom-6 left-6 right-6 z-10 text-white">
            <div className="flex flex-wrap items-center gap-3 mb-2">
              <span className="bg-[#E10600] text-white font-f1-sans text-xs uppercase tracking-[0.25em] font-black px-3 py-1 rounded-[2px] shadow-[0_0_12px_rgba(225,6,0,0.6)]">
                P01 WINNER
              </span>
              <span className="font-f1-sans text-[11px] text-white/80 uppercase font-bold tracking-[0.2em]">
                {race.name} {race.year}
              </span>
            </div>

            <h2 className="font-f1-title text-4xl sm:text-6xl font-black text-white uppercase tracking-tight leading-none mb-1 drop-shadow-md">
              {winner ? (
                <>
                  {winner.firstName} <span className="text-[#E10600]">{winner.lastName}</span>
                </>
              ) : (
                <span className="text-white/40">—</span>
              )}
            </h2>
            {winner && (
              <p className="font-f1-sans text-[11px] uppercase tracking-[0.2em] font-bold text-white/70 mb-3">
                {winner.team} · {winner.timeRet}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-white/20">
              {fastest && (
                <div className="flex gap-2 items-center font-mono-f1 text-xs">
                  {fastest.sectors.map((s, i) => (
                    <span
                      key={i}
                      className={`px-2.5 py-1 font-black rounded-[2px] ${
                        fastest.sectorIsBest[i]
                          ? 'bg-[#A855F7] text-white shadow-[0_0_8px_#A855F7]'
                          : 'bg-[#00D2BE] text-black'
                      }`}
                      title={fastest.sectorIsBest[i] ? 'Quickest anyone went through this sector all race' : undefined}
                    >
                      S{i + 1} {s != null ? s.toFixed(3) : '—'}
                      {fastest.sectorIsBest[i] ? ' ★' : ''}
                    </span>
                  ))}
                </div>
              )}
              <span className="font-f1-sans text-[11px] uppercase tracking-[0.2em] text-white/80 font-bold ml-auto">
                {fastest
                  ? `Fastest Lap: ${formatLapTime(fastest.time)} · ${fastest.code} L${fastest.lap}`
                  : 'Fastest Lap: —'}
              </span>
            </div>
          </div>
        </section>

        {/* Right: the winner's race, lap by lap */}
        <section className={`lg:col-span-5 border rounded p-6 sm:p-8 flex flex-col justify-between relative shadow-sm ${
          isDark ? 'bg-[#121217] border-[#22222A]' : 'bg-[#FFFFFF] border-[#E2E2E8]'
        }`}>
          <div className={`flex justify-between items-baseline pb-3 border-b ${
            isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'
          }`}>
            <div>
              <span className="text-[10px] uppercase tracking-[0.25em] font-f1-sans font-black text-[#E10600] block mb-0.5">
                TELEMETRY ANALYTICS
              </span>
              <h3 className="font-f1-title font-black text-2xl uppercase tracking-tight">
                Winner's Race Pace
              </h3>
            </div>
            {winner && (
              <div className="flex items-center gap-2 font-mono-f1 text-xs font-bold" style={{ color: winnerColor }}>
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: winnerColor }}></span>
                <span>CAR #{winner.number} · {winner.code}</span>
              </div>
            )}
          </div>

          <PaceChart laps={summary?.winnerPace ?? []} isDark={isDark} />

          {/* Bottom Indicators */}
          <div className={`grid grid-cols-2 gap-4 mt-auto pt-4 border-t ${
            isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'
          }`}>
            <div className={`p-3.5 rounded border ${
              isDark ? 'bg-[#181820] border-[#2A2A36]' : 'bg-[#F4F4F8] border-[#E2E2E8]'
            }`}>
              <div className="font-f1-sans text-[10px] text-[#888899] uppercase tracking-[0.2em] font-bold mb-0.5">
                Fastest Lap{fastest ? ` · ${fastest.code}` : ''}
              </div>
              <div className="font-mono-f1 text-xl font-black text-[#E10600] tracking-tight">
                {fastest ? formatLapTime(fastest.time) : '—'}
              </div>
            </div>

            <div className={`p-3.5 rounded border ${
              isDark ? 'bg-[#181820] border-[#2A2A36]' : 'bg-[#F4F4F8] border-[#E2E2E8]'
            }`}>
              <div className="font-f1-sans text-[10px] text-[#888899] uppercase tracking-[0.2em] font-bold mb-0.5">
                Speed Trap Peak{summary?.speedTrap ? ` · ${summary.speedTrap.code}` : ''}
              </div>
              <div className="font-mono-f1 text-xl font-black tracking-tight">
                {summary?.speedTrap?.kph ?? '—'} <span className="text-xs font-bold text-[#888899]">KM/H</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Final Classification Table */}
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap justify-between items-end gap-3">
          <div className="flex items-center gap-3">
            <span className="w-2.5 h-2.5 bg-[#E10600] rounded-[2px]"></span>
            <h3 className="font-f1-title text-3xl font-black uppercase tracking-tight">
              {table === 'race' ? 'Grand Prix Classification' : 'Qualifying Classification'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Race / qualifying toggle */}
            <div
              role="group"
              aria-label="Show race or qualifying results"
              className={`flex rounded border overflow-hidden ${isDark ? 'border-[#2A2A36]' : 'border-[#D4D4DC]'}`}
            >
              {(['race', 'qualifying'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setTable(t)}
                  aria-pressed={table === t}
                  className={`font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-2 transition-colors ${
                    table === t
                      ? 'bg-[#E10600] text-white'
                      : isDark
                      ? 'bg-[#121217] text-[#888899] hover:text-white'
                      : 'bg-[#FFFFFF] text-[#666677] hover:text-black'
                  }`}
                >
                  {t === 'race' ? 'Race' : 'Qualifying'}
                </button>
              ))}
            </div>
            <RaceSelector race={race} onSelect={setRace} theme={theme} />
          </div>
        </div>

        <div className={`border rounded overflow-hidden shadow-sm transition-opacity ${stale ? 'opacity-50' : ''} ${
          isDark ? 'bg-[#121217] border-[#22222A]' : 'bg-[#FFFFFF] border-[#E2E2E8]'
        }`}>
          {table === 'qualifying' ? (
            summary ? (
              <QualifyingTable summary={summary} isDark={isDark} />
            ) : (
              !summaryError && <div className="px-6 py-8 font-mono-f1 text-xs text-[#888899]">Loading results…</div>
            )
          ) : (
          <>
          {/* Header Row */}
          <div className={`grid grid-cols-12 gap-2 px-6 py-3 border-b font-f1-sans text-[11px] uppercase tracking-[0.2em] font-black ${
            isDark
              ? 'bg-[#16161D] border-[#22222A] text-[#888899]'
              : 'bg-[#F4F4F8] border-[#E2E2E8] text-[#666677]'
          }`}>
            <div className="col-span-1">POS</div>
            <div className="col-span-4">Driver</div>
            <div className="col-span-3">Constructor</div>
            <div className="col-span-2 text-right">Time / Gap</div>
            <div className="col-span-2 text-right">PTS</div>
          </div>

          {!summary && !summaryError && (
            <div className="px-6 py-8 font-mono-f1 text-xs text-[#888899]">Loading results…</div>
          )}

          {/* Rows */}
          {summary?.classification.map((row) => {
            const isWinner = row.pos === 1;
            const isDNF = row.status === 'dnf' || row.status === 'dsq' || row.status === 'dns';

            return (
              <div
                key={row.code}
                className={`grid grid-cols-12 gap-2 px-6 items-center transition-all border-b ${
                  isDark ? 'border-[#1C1C24]' : 'border-[#F0F0F4]'
                } ${
                  isWinner
                    ? isDark
                      ? 'py-4 bg-[#E10600]/10 hover:bg-[#E10600]/15'
                      : 'py-4 bg-[#E10600]/5 hover:bg-[#E10600]/10'
                    : isDNF
                    ? isDark
                      ? 'py-3 opacity-50 hover:opacity-100 hover:bg-[#181820]'
                      : 'py-3 opacity-50 hover:opacity-100 hover:bg-[#F4F4F8]'
                    : isDark
                    ? 'py-3.5 hover:bg-[#181820]'
                    : 'py-3.5 hover:bg-[#F8F8FA]'
                }`}
              >
                {/* Pos */}
                <div className="col-span-1">
                  <span
                    className={`inline-flex items-center justify-center font-f1-title font-black rounded-[2px] ${
                      isWinner
                        ? 'w-7 h-7 bg-[#E10600] text-white text-base shadow-[0_0_8px_rgba(225,6,0,0.5)]'
                        : row.pos == null
                        ? 'min-w-7 h-7 bg-transparent text-[#888899] text-xs'
                        : isDark
                        ? 'w-7 h-7 bg-[#1C1C26] text-white text-sm'
                        : 'w-7 h-7 bg-[#EAEAEE] text-black text-sm'
                    }`}
                  >
                    {row.pos ?? row.posText}
                  </span>
                </div>

                {/* Driver */}
                <div
                  className={`col-span-4 flex items-center gap-2.5 font-f1-title font-black uppercase tracking-tight ${
                    isWinner
                      ? 'text-lg text-[#E10600]'
                      : isDNF
                      ? 'text-sm text-[#888899]'
                      : 'text-base'
                  }`}
                >
                  <span
                    className="w-1 h-4 rounded-[1px] shrink-0"
                    style={{ backgroundColor: row.teamColor ?? '#888899' }}
                  ></span>
                  <span className={`truncate ${isDNF ? 'line-through' : ''}`}>{row.lastName}</span>
                </div>

                {/* Team */}
                <div className="col-span-3 font-f1-sans text-xs uppercase font-bold tracking-wider text-[#888899] truncate">
                  {row.team}
                </div>

                {/* Time/Ret */}
                <div
                  className={`col-span-2 text-right font-mono-f1 text-xs ${
                    isWinner
                      ? 'font-black text-[#00D2BE]'
                      : isDNF
                      ? 'text-[#E10600] font-black'
                      : 'font-semibold text-[#888899]'
                  }`}
                >
                  {row.timeRet}
                </div>

                {/* PTS */}
                <div className="col-span-2 text-right font-mono-f1">
                  <span
                    className={`font-black ${
                      isWinner
                        ? 'text-xl text-[#E10600]'
                        : isDNF
                        ? 'text-sm text-[#888899]'
                        : 'text-base font-bold'
                    }`}
                  >
                    {row.pts}
                  </span>
                  <span className="text-[10px] text-[#888899] ml-1 uppercase font-bold">PTS</span>
                </div>
              </div>
            );
          })}
          </>
          )}
        </div>
      </section>

      {/* Replay of the same race, from its real OpenF1 traces */}
      <RaceReplayPanel race={race} />
    </div>
  );
};

const QUALI_GRID = 'grid grid-cols-[44px_minmax(0,2fr)_minmax(0,1.5fr)_1fr_1fr_1fr_0.8fr] gap-2';

/**
 * Qualifying order with each driver's Q1, Q2 and Q3 time. The time that decided
 * a driver's position (their last segment) is bold; the quickest time of each
 * segment is purple, as on F1's own timing screens.
 */
const QualifyingTable: React.FC<{ summary: RaceSummary; isDark: boolean }> = ({ summary, isDark }) => {
  const rows = summary.qualifying;
  const fastest = (key: 'q1' | 'q2' | 'q3') => {
    const times = rows.map((r) => r[key]).filter((t): t is number => t != null);
    return times.length ? Math.min(...times) : null;
  };
  const best = { q1: fastest('q1'), q2: fastest('q2'), q3: fastest('q3') };
  const deciding = (r: QualifyingDriver) => (r.q3 != null ? 'q3' : r.q2 != null ? 'q2' : 'q1');

  const timeCell = (r: QualifyingDriver, key: 'q1' | 'q2' | 'q3') => {
    const t = r[key];
    if (t == null) return <span className="text-[#55555F]">—</span>;
    const purple = best[key] != null && Math.abs(t - (best[key] as number)) < 0.0005;
    const bold = deciding(r) === key;
    return (
      <span className={`${purple ? 'text-[#A855F7] font-black' : bold ? 'font-bold' : 'text-[#888899]'}`}>
        {formatLapTime(t)}
      </span>
    );
  };

  return (
    <>
      <div className={`${QUALI_GRID} px-6 py-3 border-b font-f1-sans text-[11px] uppercase tracking-[0.2em] font-black ${
        isDark ? 'bg-[#16161D] border-[#22222A] text-[#888899]' : 'bg-[#F4F4F8] border-[#E2E2E8] text-[#666677]'
      }`}>
        <div>POS</div>
        <div>Driver</div>
        <div>Constructor</div>
        <div className="text-right">Q1</div>
        <div className="text-right">Q2</div>
        <div className="text-right">Q3</div>
        <div
          className="text-right"
          title="Gap to the quickest time in the session the driver was knocked out in (Q3 for the top ten)"
        >
          Gap
        </div>
      </div>

      {rows.map((r) => {
        const isPole = r.pos === 1;
        // Compared within the segment that decided the position: a Q1 lap against the Q3 pole would
        // mostly measure how much faster the track got in between.
        const segment = deciding(r);
        const own = r[segment];
        const gap = own != null && best[segment] != null ? own - (best[segment] as number) : r.gapToPole;
        return (
          <div
            key={r.code}
            className={`${QUALI_GRID} px-6 items-center border-b ${isDark ? 'border-[#1C1C24]' : 'border-[#F0F0F4]'} ${
              isPole
                ? isDark ? 'py-4 bg-[#E10600]/10' : 'py-4 bg-[#E10600]/5'
                : isDark ? 'py-3 hover:bg-[#181820]' : 'py-3 hover:bg-[#F8F8FA]'
            }`}
          >
            <div>
              <span
                className={`inline-flex items-center justify-center w-7 h-7 font-f1-title font-black rounded-[2px] ${
                  isPole
                    ? 'bg-[#E10600] text-white text-base shadow-[0_0_8px_rgba(225,6,0,0.5)]'
                    : isDark ? 'bg-[#1C1C26] text-white text-sm' : 'bg-[#EAEAEE] text-black text-sm'
                }`}
              >
                {r.pos ?? '—'}
              </span>
            </div>
            <div className={`flex items-center gap-2.5 font-f1-title font-black uppercase tracking-tight min-w-0 ${
              isPole ? 'text-lg text-[#E10600]' : 'text-base'
            }`}>
              <span className="w-1 h-4 rounded-[1px] shrink-0" style={{ backgroundColor: r.teamColor ?? '#888899' }}></span>
              <span className="truncate">{r.lastName}</span>
            </div>
            <div className="font-f1-sans text-xs uppercase font-bold tracking-wider text-[#888899] truncate">
              {r.team ?? ''}
            </div>
            <div className="text-right font-mono-f1 text-xs">{timeCell(r, 'q1')}</div>
            <div className="text-right font-mono-f1 text-xs">{timeCell(r, 'q2')}</div>
            <div className="text-right font-mono-f1 text-xs">{timeCell(r, 'q3')}</div>
            <div className={`text-right font-mono-f1 text-xs ${isPole ? 'font-black text-[#00D2BE]' : 'text-[#888899]'}`}>
              {isPole
                ? r.best != null ? formatLapTime(r.best) : 'POLE'
                : gap != null ? `+${gap.toFixed(3)}` : '—'}
            </div>
          </div>
        );
      })}

      {summary.qualifyingSource !== 'fastf1' && (
        <p className="px-6 py-3 font-mono-f1 text-[11px] text-[#888899]">
          {summary.qualifyingSource === 'dataset'
            ? 'Session times for this qualifying are not in the local F1 data; positions come from the lap dataset, without Q1/Q2/Q3 times.'
            : 'The official positions in the source data were inconsistent for this session, so the order is rebuilt from the session each driver reached and their times. A qualifying disqualification would not show here.'}
        </p>
      )}
    </>
  );
};

const COMPOUND_COLORS: Record<string, string> = {
  SOFT: '#E10600',
  MEDIUM: '#FFD12E',
  HARD: '#E8E8EE',
  INTERMEDIATE: '#43B02A',
  WET: '#0067AD',
};

/**
 * Laps run with no safety car, VSC or red flag at any point. Lap 1 is a
 * standing start, which says nothing about tyre wear, so it is left out too.
 */
function isRacingLap(l: WinnerPaceLap): boolean {
  return l.lap > 1 && l.time != null && !/[4567]/.test(l.trackStatus);
}

/**
 * The winner's lap times (faster = higher), one coloured run per tyre stint,
 * with the estimated fuel load fading underneath. Pit and neutralised laps are
 * left out so tyre wear and fuel burn are what the line shows.
 */
const PaceChart: React.FC<{ laps: WinnerPaceLap[]; isDark: boolean }> = ({ laps, isDark }) => {
  const chart = useMemo(() => {
    const racing = laps.filter(isRacingLap);
    if (racing.length < 3 || laps.length === 0) return null;

    const sorted = racing.map((l) => l.time as number).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    // In/out laps and laps behind traffic sit well above the median; cap them out.
    const kept = racing.filter((l) => (l.time as number) <= median * 1.07);
    if (kept.length < 3) return null;

    const times = kept.map((l) => l.time as number);
    const lo = Math.min(...times);
    const hi = Math.max(...times);
    const span = Math.max(0.5, hi - lo);
    const maxLap = laps[laps.length - 1].lap;
    const x = (lap: number) => ((lap - 1) / Math.max(1, maxLap - 1)) * 100;
    const y = (t: number) => 4 + ((t - lo) / span) * 52;

    // Split into stints wherever the compound changes or tyre age resets.
    const stints: { compound: string; laps: WinnerPaceLap[] }[] = [];
    let prev: WinnerPaceLap | null = null;
    for (const l of laps) {
      const newStint =
        !prev || l.compound !== prev.compound || (l.tyreLife != null && prev.tyreLife != null && l.tyreLife < prev.tyreLife);
      if (newStint) stints.push({ compound: l.compound ?? 'UNKNOWN', laps: [] });
      stints[stints.length - 1].laps.push(l);
      prev = l;
    }

    const keptSet = new Set(kept.map((l) => l.lap));
    const fuel = laps.filter((l) => l.fuelKg != null);
    const fuelMax = Math.max(1, ...fuel.map((l) => l.fuelKg as number));

    return {
      lo,
      hi,
      stints: stints.map((s) => ({
        compound: s.compound,
        from: s.laps[0].lap,
        to: s.laps[s.laps.length - 1].lap,
        points: s.laps
          .filter((l) => keptSet.has(l.lap))
          .map((l) => `${x(l.lap).toFixed(2)},${y(l.time as number).toFixed(2)}`)
          .join(' '),
      })),
      fuelPath: fuel.map((l) => `${x(l.lap).toFixed(2)},${(60 - ((l.fuelKg as number) / fuelMax) * 20).toFixed(2)}`).join(' '),
      fuelStart: fuel.length ? fuel[0].fuelKg : null,
      fuelEnd: fuel.length ? fuel[fuel.length - 1].fuelKg : null,
      maxLap,
    };
  }, [laps]);

  if (!chart) {
    return (
      <div className="flex-grow flex items-center justify-center my-4 h-48 font-mono-f1 text-xs text-[#888899]">
        No lap data for this race.
      </div>
    );
  }

  return (
    <div className="flex-grow flex flex-col gap-3 my-4">
      <div className="flex justify-between font-f1-sans text-[11px] uppercase tracking-wider font-bold">
        <span className="text-[#888899]">
          Lap time <span className="font-normal text-[10px]">(higher = faster)</span>
        </span>
        <span className="font-mono-f1 text-[#888899] normal-case">
          {formatLapTime(chart.lo)} – {formatLapTime(chart.hi)}
        </span>
      </div>

      <svg className="w-full h-44 overflow-visible" preserveAspectRatio="none" viewBox="0 0 100 62">
        {[4, 30, 56].map((gy) => (
          <line
            key={gy}
            x1="0"
            x2="100"
            y1={gy}
            y2={gy}
            stroke={isDark ? '#FFFFFF' : '#000000'}
            strokeOpacity="0.12"
            strokeDasharray="1.5 1.5"
            strokeWidth="0.3"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        <polyline
          points={chart.fuelPath}
          fill="none"
          stroke={isDark ? '#6A6A78' : '#A4A4AE'}
          strokeWidth="1.5"
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
        />
        {chart.stints.map((s, i) => (
          <polyline
            key={i}
            points={s.points}
            fill="none"
            stroke={COMPOUND_COLORS[s.compound] ?? '#888899'}
            strokeWidth="2.5"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>

      <div className="flex flex-wrap items-center gap-2 font-mono-f1 text-[10px]">
        {chart.stints.map((s, i) => (
          <span
            key={i}
            className={`flex items-center gap-1.5 px-2 py-0.5 rounded-[2px] border ${
              isDark ? 'border-[#2A2A36]' : 'border-[#E2E2E8]'
            }`}
          >
            <span className="w-2 h-2 rounded-full" style={{ backgroundColor: COMPOUND_COLORS[s.compound] ?? '#888899' }}></span>
            {s.compound} L{s.from}–{s.to}
          </span>
        ))}
        {chart.fuelStart != null && (
          <span className="text-[#888899] ml-auto">
            - - fuel est. {chart.fuelStart.toFixed(0)} → {chart.fuelEnd?.toFixed(1)} kg
          </span>
        )}
      </div>
    </div>
  );
};
