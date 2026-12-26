/**
 * Reconstructed MotoGP race replay. MotoGP publishes no track positions, so ml/src/motogp/simulate_replay.py
 * rebuilds them: every rider crosses each official timing line (finish line and three intermediates) at exactly
 * the real time, and between two lines follows a simulated speed shape (braking for corners, accelerating out).
 * This component only plays back that file (server/data/motogp/replay/<year>_R<round>.json); it renders nothing for
 * races that have none.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ThemeMode } from '../types';
import { API_URL } from '../data/apiUrl';

interface SimRider {
  number: number;
  name: string;
  team: string;
  constructor: string;
  pos: number | null;
  status: 'finished' | 'dnf';
  gridSlot: number | null;
  lapsCompleted: number;
  /** Every real timing-line crossing: [seconds from the start, race distance in m]. */
  crossings: [number, number][];
  /** Race distance in decimetres, sampleHz samples per second, delta-encoded. */
  d: number[];
}

interface SimFile {
  event: string;
  lengthM: number;
  laps: number;
  sampleHz: number;
  sectorStartsM: number[];
  /** Null when the timing sheet's map does not show the speed trap. */
  speedTrapM: number | null;
  trackStepM: number;
  track: [number, number][];
  model: { gripG: number; profileTopKph: number };
  riders: SimRider[];
}

interface Rider extends Omit<SimRider, 'd'> {
  /** Race distance (m) at each sample. */
  s: Float64Array;
  finishTime: number | null;
}

interface MotoGPSimReplayProps {
  year: number;
  round: number;
  colorOf: (riderNumber: number) => string;
  theme?: ThemeMode;
}

const SPEEDS = [1, 2, 5, 10, 30];

function decode(file: SimFile): Rider[] {
  return file.riders.map(({ d, ...r }) => {
    const s = new Float64Array(d.length);
    let acc = 0;
    for (let i = 0; i < d.length; i++) {
      acc += d[i];
      s[i] = acc / 10;
    }
    const last = r.crossings[r.crossings.length - 1];
    const finished = r.status === 'finished' && last && Math.abs(last[1] - file.laps * file.lengthM) < 1;
    return { ...r, s, finishTime: finished ? last[0] : null };
  });
}

/** Race distance at time t, or null once the rider has left the track. */
function distAt(r: Rider, t: number, hz: number): number | null {
  const x = t * hz;
  const i = Math.floor(x);
  if (i < 0) return r.s[0];
  if (i >= r.s.length - 1) return null;
  return r.s[i] + (r.s[i + 1] - r.s[i]) * (x - i);
}

/** Time at which the rider reached race distance s (binary search; the trace never goes backwards). */
function timeAtDist(r: Rider, s: number, hz: number): number | null {
  const a = r.s;
  if (s < a[0] || s > a[a.length - 1]) return null;
  let lo = 0;
  let hi = a.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < s) lo = mid;
    else hi = mid;
  }
  const f = a[hi] === a[lo] ? 0 : (s - a[lo]) / (a[hi] - a[lo]);
  return (lo + f) / hz;
}

function clock(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

/** "Marc Marquez" -> "M. Marquez" (both Marquez brothers race, so surnames alone are ambiguous). */
const shortName = (name: string) => {
  const parts = name.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0][0]}. ${parts.slice(1).join(' ')}` : name;
};

export const MotoGPSimReplay: React.FC<MotoGPSimReplayProps> = ({ year, round, colorOf, theme = 'dark' }) => {
  const isDark = theme === 'dark';
  const [file, setFile] = useState<SimFile | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(5);
  const lastFrame = useRef<number | null>(null);

  useEffect(() => {
    let live = true;
    setFile(null);
    setPlaying(false);
    setT(0);
    fetch(`${API_URL}/motogp/replay/${year}/${round}`)
      .then((res) => (res.ok && (res.headers.get('content-type') ?? '').includes('json') ? res.json() : null))
      .then((f) => live && setFile(f))
      .catch(() => live && setFile(null));
    return () => {
      live = false;
    };
  }, [year, round]);

  const riders = useMemo(() => (file ? decode(file) : []), [file]);
  const hz = file?.sampleHz ?? 4;
  const duration = useMemo(() => Math.max(0, ...riders.map((r) => (r.s.length - 1) / hz)), [riders, hz]);

  // Playback clock.
  useEffect(() => {
    if (!playing) {
      lastFrame.current = null;
      return;
    }
    let id = 0;
    const tick = (now: number) => {
      if (lastFrame.current != null) {
        const dt = ((now - lastFrame.current) / 1000) * speed;
        setT((prev) => {
          const next = prev + dt;
          if (next >= duration) {
            setPlaying(false);
            return duration;
          }
          return next;
        });
      }
      lastFrame.current = now;
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, speed, duration]);

  // Track drawing: north up, metres as SVG units.
  const view = useMemo(() => {
    if (!file) return null;
    const xs = file.track.map((p) => p[0]);
    const ys = file.track.map((p) => -p[1]);
    const pad = 60;
    const minX = Math.min(...xs) - pad;
    const minY = Math.min(...ys) - pad;
    const w = Math.max(...xs) - minX + pad;
    const h = Math.max(...ys) - minY + pad;
    const path = file.track.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${(-p[1]).toFixed(1)}`).join(' ') + ' Z';
    return { box: `${minX} ${minY} ${w} ${h}`, path, size: Math.max(w, h) };
  }, [file]);

  if (!file || !view) return null;

  const L = file.lengthM;
  const n = file.track.length;
  const xyAt = (s: number): [number, number] => {
    const u = ((((s % L) + L) % L) / file.trackStepM) % n;
    const i = Math.floor(u);
    const f = u - i;
    const a = file.track[i];
    const b = file.track[(i + 1) % n];
    return [a[0] + (b[0] - a[0]) * f, -(a[1] + (b[1] - a[1]) * f)];
  };

  // Everyone's state now.
  const now = riders.map((r) => {
    const s = distAt(r, t, hz);
    const done = r.finishTime != null && t >= r.finishTime;
    const out = s == null && !done;
    const ahead = s != null ? distAt(r, t + 0.5, hz) : null;
    const kph = s != null && ahead != null ? ((ahead - s) / 0.5) * 3.6 : null;
    return { r, s, done, out, kph };
  });
  const order = [...now].sort((a, b) => {
    const rank = (x: typeof a) => (x.done ? 0 : x.out ? 2 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.done && b.done) return (a.r.finishTime ?? 0) - (b.r.finishTime ?? 0);
    if (a.out && b.out) return b.r.lapsCompleted - a.r.lapsCompleted;
    return (b.s ?? 0) - (a.s ?? 0);
  });
  const leader = order.find((x) => x.s != null && !x.out);
  const leaderLap = leader?.s != null ? Math.min(file.laps, Math.max(1, Math.floor(leader.s / L) + 1)) : file.laps;
  const winnerDone = order[0]?.done;
  const reference = order[0]?.r;
  const gapOf = (x: (typeof now)[number]): string => {
    if (x.out) return 'OUT';
    if (x === order[0]) return x.done ? 'WINNER' : 'LEADER';
    if (x.done && x.r.finishTime != null && reference?.finishTime != null) {
      return `+${(x.r.finishTime - reference.finishTime).toFixed(1)}`;
    }
    if (x.s == null || !reference) return '';
    const tl = timeAtDist(reference, x.s, hz);
    if (tl == null) return '';
    return `+${(t - tl).toFixed(1)}`;
  };

  const card = isDark ? 'bg-[#121217] border-[#22222A]' : 'bg-[#FFFFFF] border-[#E2E2E8]';
  const muted = isDark ? 'text-[#888899]' : 'text-[#666677]';
  const btn = `font-f1-sans text-[11px] uppercase tracking-[0.12em] font-black px-3 py-2 rounded border transition-colors ${
    isDark ? 'border-[#2A2A36] bg-[#181820] text-white hover:border-[#E10600]' : 'border-[#D4D4DC] bg-white text-[#111115] hover:border-[#E10600]'
  }`;
  const dot = view.size / 70;
  const markers: [string, number][] = [
    ['i1', file.sectorStartsM[1]],
    ['i2', file.sectorStartsM[2]],
    ['i3', file.sectorStartsM[3]],
  ];
  const [fx, fy] = xyAt(0);
  const trap = file.speedTrapM != null ? xyAt(file.speedTrapM) : null;

  return (
    <section className={`border rounded shadow-sm flex flex-col ${card}`}>
      <div className={`flex flex-wrap justify-between items-end gap-3 px-6 pt-5 pb-4 border-b ${isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'}`}>
        <div>
          <span className="text-[10px] uppercase tracking-[0.25em] font-f1-sans font-black text-[#E10600] block mb-0.5">
            Reconstructed Replay · Beta
          </span>
          <h3 className="font-f1-title font-black text-2xl uppercase tracking-tight">Race Simulation</h3>
          <p className={`font-f1-sans text-xs mt-1 max-w-2xl ${muted}`}>
            Every rider crosses each official timing line at the real time. Between the lines, positions are simulated
            from a braking and acceleration model of the circuit, so passes between two lines are approximate.
          </p>
        </div>
        <div className="font-mono-f1 text-right">
          <div className="text-2xl font-black">
            {winnerDone ? 'FINISHED' : `LAP ${leaderLap}/${file.laps}`}
          </div>
          <div className={`text-xs ${muted}`}>
            {clock(t)} / {clock(duration)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-0">
        {/* Track */}
        <div className="xl:col-span-8 p-4">
          <svg viewBox={view.box} className="w-full h-[380px] sm:h-[460px]" role="img" aria-label={`${file.event} track with rider positions`}>
            <path d={view.path} fill="none" stroke={isDark ? '#2A2A36' : '#D4D4DC'} strokeWidth={view.size / 45} strokeLinejoin="round" />
            <path d={view.path} fill="none" stroke={isDark ? '#4A4A58' : '#A4A4AE'} strokeWidth={view.size / 300} strokeLinejoin="round" />
            <rect x={fx - dot * 0.6} y={fy - dot * 0.6} width={dot * 1.2} height={dot * 1.2} fill="#FFFFFF" stroke="#000" strokeWidth={dot / 6} />
            <text x={fx + dot * 1.2} y={fy - dot * 1.2} fontSize={dot * 1.4} fill={isDark ? '#D6D6E0' : '#333344'} className="font-mono-f1">
              Finish
            </text>
            {trap && <circle cx={trap[0]} cy={trap[1]} r={dot * 0.45} fill="#E8C547" />}
            {markers.map(([label, s]) => {
              const [x, y] = xyAt(s);
              return (
                <g key={label}>
                  <circle cx={x} cy={y} r={dot * 0.45} fill="#E10600" />
                  <text x={x + dot * 0.9} y={y + dot * 0.5} fontSize={dot * 1.3} fill="#E10600" className="font-mono-f1">
                    {label}
                  </text>
                </g>
              );
            })}
            {[...now]
              .filter((x) => x.s != null)
              .sort((a, b) => (a.s ?? 0) - (b.s ?? 0))
              .map((x) => {
                const [cx, cy] = xyAt(x.s as number);
                const isLeader = x === leader;
                return (
                  <g key={x.r.number} opacity={x.done ? 0.45 : 1}>
                    <circle cx={cx} cy={cy} r={dot} fill={colorOf(x.r.number)} stroke={isLeader ? '#FFFFFF' : '#0A0A0C'} strokeWidth={dot / 4} />
                    <text x={cx} y={cy + dot * 0.38} textAnchor="middle" fontSize={dot * 1.05} fontWeight={900} fill="#FFFFFF" className="font-mono-f1">
                      {x.r.number}
                    </text>
                  </g>
                );
              })}
          </svg>

          {/* Controls */}
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <button className={btn} onClick={() => (t >= duration ? (setT(0), setPlaying(true)) : setPlaying((p) => !p))}>
              {playing ? 'Pause' : t >= duration ? 'Replay' : 'Play'}
            </button>
            <div className={`flex rounded border overflow-hidden ${isDark ? 'border-[#2A2A36]' : 'border-[#D4D4DC]'}`} role="group" aria-label="Playback speed">
              {SPEEDS.map((sp) => (
                <button
                  key={sp}
                  onClick={() => setSpeed(sp)}
                  aria-pressed={speed === sp}
                  className={`font-mono-f1 text-[11px] font-black px-2.5 py-2 ${
                    speed === sp ? 'bg-[#E10600] text-white' : isDark ? 'bg-[#121217] text-[#888899] hover:text-white' : 'bg-white text-[#666677]'
                  }`}
                >
                  {sp}×
                </button>
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={duration}
              step={0.25}
              value={t}
              onChange={(e) => setT(Number(e.target.value))}
              aria-label="Race time"
              className="flex-1 min-w-[160px] accent-[#E10600]"
            />
          </div>
        </div>

        {/* Running order */}
        <div className={`xl:col-span-4 border-t xl:border-t-0 xl:border-l ${isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'}`}>
          <div className={`grid grid-cols-[24px_minmax(0,1fr)_62px_44px] gap-2 px-4 py-2 font-f1-sans text-[10px] uppercase tracking-[0.18em] font-black ${muted}`}>
            <span>Pos</span>
            <span>Rider</span>
            <span className="text-right">Gap</span>
            <span className="text-right" title="Simulated speed">km/h</span>
          </div>
          <div className="max-h-[480px] overflow-y-auto pb-2">
            {order.map((x, i) => (
              <div
                key={x.r.number}
                className={`grid grid-cols-[24px_minmax(0,1fr)_62px_44px] gap-2 px-4 py-1 items-center font-mono-f1 text-[11px] ${x.out ? 'opacity-40' : ''}`}
              >
                <span className="font-black">{x.out ? '—' : i + 1}</span>
                <span className="flex items-center gap-2 min-w-0">
                  <span className="w-1 h-4 rounded-[1px] shrink-0" style={{ backgroundColor: colorOf(x.r.number) }} />
                  <span className={`w-6 shrink-0 ${muted}`}>{x.r.number}</span>
                  <span className="font-bold uppercase truncate" title={x.r.name}>
                    {shortName(x.r.name)}
                  </span>
                </span>
                <span className="text-right">{gapOf(x)}</span>
                <span className={`text-right ${muted}`}>{x.kph != null && !x.done ? Math.round(x.kph) : ''}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      <p className={`px-6 py-3 border-t font-f1-sans text-[10px] ${muted} ${isDark ? 'border-[#22222A]' : 'border-[#E2E2E8]'}`}>
        Built from MotoGP's official sector times (Analysis sheet), the starting grid and the OpenStreetMap track
        line. Speed model calibrated on this race: {file.model.gripG.toFixed(2)} g cornering grip. Retirements leave the
        track a few seconds after their last timing line; where exactly they stopped is not in the timing data.
      </p>
    </section>
  );
};
