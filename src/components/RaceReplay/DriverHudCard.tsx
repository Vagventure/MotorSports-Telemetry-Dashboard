/**
 * A pinned driver's telemetry card.
 *
 * Speed, gear, DRS and the throttle/brake bars come straight off the clock at
 * frame rate and are written into the DOM through refs. Running them through
 * React state would re-render three cards sixty times a second for values that
 * are pure output. The gap lines are different — they depend on the whole
 * running order, so they arrive as a prop from the panel's throttled sampler.
 *
 * The model strip under the telemetry reads stored predictions. It changes once
 * a lap, so it is plain React state that the clock subscription only sets when
 * the lap count actually moves.
 */

import React, { useEffect, useRef, useState } from 'react';
import type { RaceClock } from '../../replay/useRaceReplay';
import type { RaceStateSampler, NeighbourGap } from '../../replay/raceState';
import type { DriverMeta } from '../../replay/types';
import { STATUS_LABEL, formatLapTime } from '../../replay/predictions';
import type { LapPrediction } from '../../replay/predictions';

interface DriverHudCardProps {
  meta: DriverMeta;
  sampler: RaceStateSampler;
  clock: RaceClock;
  ahead: NeighbourGap | null;
  behind: NeighbourGap | null;
  /** False until this driver's car_data has been fetched. */
  hasTelemetry: boolean;
  /**
   * This driver's stored per-lap predictions. `undefined` when the race has no
   * predictions at all (the strip is hidden); `null` when it has, but not for
   * this driver.
   */
  predictions?: Map<number, LapPrediction> | null;
  onUnpin: (driverNumber: number) => void;
}

/** "Ahead (NOR): +3.04s (168.7m)", or "Ahead: N/A" for the car in front. */
function gapLine(label: string, gap: NeighbourGap | null, sign: '+' | '-'): string {
  if (!gap) return `${label}: N/A`;
  const secs = gap.seconds == null ? null : `${sign}${Math.abs(gap.seconds).toFixed(2)}s`;
  const metres = gap.metres == null ? null : `(${gap.metres.toFixed(1)}m)`;
  const value = [secs, metres].filter(Boolean).join(' ') || '—';
  return `${label} (${gap.acronym}): ${value}`;
}

export const DriverHudCard: React.FC<DriverHudCardProps> = ({
  meta,
  sampler,
  clock,
  ahead,
  behind,
  hasTelemetry,
  predictions,
  onUnpin,
}) => {
  const [laps, setLaps] = useState({ current: 0, completed: 0 });
  const speedRef = useRef<HTMLSpanElement>(null);
  const gearRef = useRef<HTMLSpanElement>(null);
  const drsRef = useRef<HTMLSpanElement>(null);
  const thrRef = useRef<HTMLDivElement>(null);
  const brkRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return clock.subscribe((timeMs) => {
      const current = sampler.lapFor(meta.driverNumber, timeMs);
      const completed = sampler.lapsCompleted(meta.driverNumber, timeMs);
      setLaps((prev) =>
        prev.current === current && prev.completed === completed ? prev : { current, completed }
      );

      const sample = sampler.telemetryFor(meta.driverNumber, timeMs);

      if (speedRef.current) {
        speedRef.current.textContent = sample ? `${sample.speed} km/h` : '—';
      }
      if (gearRef.current) {
        gearRef.current.textContent = sample && sample.gear > 0 ? String(sample.gear) : '—';
      }
      if (drsRef.current) {
        const state = sample?.drs ?? 'off';
        drsRef.current.textContent = state === 'on' ? 'ON' : state === 'eligible' ? 'RDY' : 'OFF';
        drsRef.current.style.color =
          state === 'on' ? '#00E701' : state === 'eligible' ? '#E8C547' : '#7A7A88';
      }
      if (thrRef.current) {
        thrRef.current.style.height = `${sample?.throttle ?? 0}%`;
      }
      if (brkRef.current) {
        brkRef.current.style.height = `${sample?.brake ?? 0}%`;
      }
    });
  }, [clock, sampler, meta.driverNumber]);

  return (
    <div
      className="border-2 bg-[#0D0D12] rounded-[3px] overflow-hidden shadow-sm"
      style={{ borderColor: meta.color }}
    >
      <button
        onClick={() => onUnpin(meta.driverNumber)}
        className="w-full flex items-center justify-between px-2 py-1 text-left"
        style={{ backgroundColor: meta.color }}
        title={`Unpin ${meta.fullName}`}
      >
        <span className="font-f1-sans text-[11px] font-black uppercase tracking-[0.12em] text-black/85">
          Driver: {meta.acronym}
        </span>
        <span className="font-f1-sans text-[11px] font-black text-black/60 leading-none">×</span>
      </button>

      <div className="flex gap-2 p-2">
        <div className="flex-1 min-w-0 font-mono-f1 text-[11px] leading-[1.55] text-[#D6D6E0]">
          <div>
            Speed: <span ref={speedRef}>—</span>
          </div>
          <div>
            Gear: <span ref={gearRef}>—</span>
          </div>
          <div>
            DRS: <span ref={drsRef} style={{ color: '#7A7A88' }}>OFF</span>
          </div>
          <div className="text-[10px] text-[#9A9AA8] truncate" title={gapLine('Ahead', ahead, '+')}>
            {gapLine('Ahead', ahead, '+')}
          </div>
          <div className="text-[10px] text-[#9A9AA8] truncate" title={gapLine('Behind', behind, '-')}>
            {gapLine('Behind', behind, '-')}
          </div>
          {!hasTelemetry && (
            <div className="text-[10px] text-[#6A6A78] italic">loading telemetry…</div>
          )}
        </div>

        <div className="flex gap-1 items-end shrink-0">
          <Bar label="THR" barRef={thrRef} color="#00E701" />
          <Bar label="BRK" barRef={brkRef} color="#C9C9D4" />
        </div>
      </div>

      {predictions !== undefined && (
        <ModelStrip predictions={predictions} current={laps.current} completed={laps.completed} />
      )}
    </div>
  );
};

/**
 * Predicted vs actual lap time. The lap in progress shows only its prediction;
 * the actual time and the error appear once the lap is finished, so the replay
 * never shows a lap time before the car has set it.
 */
const ModelStrip: React.FC<{
  predictions: Map<number, LapPrediction> | null;
  current: number;
  completed: number;
}> = ({ predictions, current, completed }) => {
  const header = (
    <div className="grid grid-cols-[30px_1fr_1fr_38px] gap-x-1 text-[8px] font-f1-sans font-bold tracking-[0.14em] text-[#6A6A78]">
      <span>MODEL</span>
      <span className="text-right">PRED</span>
      <span className="text-right">ACTUAL</span>
      <span className="text-right" title="actual minus predicted: positive = slower than predicted">
        Δ
      </span>
    </div>
  );

  let body: React.ReactNode;
  if (!predictions) {
    body = <div className="text-[#6A6A78] italic">no predictions for this driver</div>;
  } else if (current === 0) {
    body = <div className="text-[#6A6A78] italic">waiting for lights out</div>;
  } else {
    const live = current > completed ? predictions.get(current) : undefined;
    const last = completed > 0 ? predictions.get(completed) : undefined;
    body = (
      <>
        {current > completed && <ModelRow lap={current} p={live} finished={false} />}
        {completed > 0 && <ModelRow lap={completed} p={last} finished />}
      </>
    );
  }

  return (
    <div className="border-t border-[#22222A] px-2 py-1.5 font-mono-f1 text-[10px] leading-[1.5] text-[#D6D6E0]">
      {header}
      {body}
    </div>
  );
};

const ModelRow: React.FC<{ lap: number; p: LapPrediction | undefined; finished: boolean }> = ({
  lap,
  p,
  finished,
}) => {
  const predicted = p?.predicted ?? null;
  const actual = finished ? p?.actual ?? null : null;
  const delta = predicted != null && actual != null ? actual - predicted : null;
  // The model only ever learned green-flag racing laps; on anything else its
  // number is a guess at a lap that was never going to be normal.
  const tag = finished && p?.status && p.status !== 'green' ? STATUS_LABEL[p.status] : '';

  return (
    <div className={`grid grid-cols-[30px_1fr_1fr_38px] gap-x-1 ${finished ? 'text-[#9A9AA8]' : ''}`}>
      <span className="text-[#7A7A88]">L{lap}</span>
      <span className="text-right">{predicted != null ? formatLapTime(predicted) : '—'}</span>
      <span className="text-right">{finished ? (actual != null ? formatLapTime(actual) : '—') : '…'}</span>
      <span className="text-right" style={{ color: tag ? '#7A7A88' : deltaColor(delta) }}>
        {tag || (delta != null ? `${delta > 0 ? '+' : ''}${delta.toFixed(2)}` : '')}
      </span>
    </div>
  );
};

function deltaColor(delta: number | null): string {
  if (delta == null) return '#7A7A88';
  const a = Math.abs(delta);
  return a <= 0.5 ? '#00E701' : a <= 1 ? '#E8C547' : '#FF5A4F';
}

const Bar: React.FC<{
  label: string;
  barRef: React.RefObject<HTMLDivElement>;
  color: string;
}> = ({ label, barRef, color }) => (
  <div className="flex flex-col items-center gap-0.5">
    <div className="w-3.5 h-[58px] bg-[#1C1C24] border border-[#2A2A36] relative">
      <div
        ref={barRef}
        className="absolute bottom-0 left-0 right-0"
        style={{ height: '0%', backgroundColor: color }}
      />
    </div>
    <span className="font-f1-sans text-[8px] font-bold tracking-wider text-[#7A7A88]">{label}</span>
  </div>
);
