/**
 * Loads a race from an offline replay pack instead of OpenF1.
 *
 * A pack is built once from F1's timing feed via FastF1
 * (ml/src/export_replay_pack.py) and served as static files next to the app,
 * so loading a race makes no OpenF1 calls at all: no rate limit, no live-session
 * lock, no multi-megabyte API downloads that can be cut off. It produces the
 * same `ReplaySession` as the OpenF1 loader, so everything downstream (the
 * track tracing, the sampler, the HUD) is unchanged.
 *
 * Same two tiers as the OpenF1 path: one small metadata file, then each
 * driver's position trace in turn so cars appear as they arrive, and car
 * telemetry only for drivers pinned to the HUD.
 */

import type { LoadCallbacks } from './loadSession';
import type { CatalogRace } from './raceCatalog';
import { raceId } from './raceCatalog';
import type {
  DriverCarData,
  DriverMeta,
  DriverPath,
  IntervalTrack,
  LapMarker,
  PositionTrack,
  ReplaySession,
  StintInfo,
  WeatherSample,
} from './types';
import { API_URL } from '../data/apiUrl';

const FALLBACK_COLOR = '#9AA0AE';

interface PackMeta {
  version: number;
  year: number;
  round: number;
  event: string;
  circuit: string;
  country: string;
  epochUtc: string;
  durationMs: number;
  totalLaps: number;
  drivers: {
    n: number;
    code: string;
    name: string;
    team: string;
    color: string | null;
    headshot: string | null;
  }[];
  order: number[];
  retiredAt: Record<string, number>;
  laps: [number, number, number | null, number | null, 0 | 1][];
  stints: [number, number, number, string][];
  weather: [number, number | null, number | null, number | null, number | null, number | null, 0 | 1][];
  positions: Record<string, [number, number][]>;
  intervals: Record<string, [number, number | null, number | null][]>;
  posFiles: number[];
  carFiles: number[];
}

/** Running sum: the packs store each value as the change from the previous one. */
function undelta<T extends Int32Array | Uint32Array>(d: number[], out: T): T {
  let acc = 0;
  for (let i = 0; i < d.length; i++) {
    acc += d[i];
    out[i] = acc;
  }
  return out;
}

function base(race: CatalogRace): string {
  return `${API_URL}/races/${race.year}/${race.round}/replay`;
}

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Replay file ${url} could not be loaded (${res.status})`);
  return (await res.json()) as T;
}

export async function loadReplayPack(
  race: CatalogRace,
  cb: LoadCallbacks,
  signal: AbortSignal
): Promise<ReplaySession> {
  cb.onProgress({ phase: 'metadata', loaded: 0, total: 1, message: 'Race data (offline pack)' });
  const meta = await getJson<PackMeta>(`${base(race)}/meta`, signal);
  const epochMs = Date.parse(meta.epochUtc);

  const drivers = new Map<number, DriverMeta>();
  for (const d of meta.drivers) {
    drivers.set(d.n, {
      driverNumber: d.n,
      acronym: d.code,
      fullName: d.name,
      teamName: d.team,
      color: d.color ?? FALLBACK_COLOR,
      headshotUrl: d.headshot,
    });
  }

  const positions = new Map<number, PositionTrack>();
  for (const [num, rows] of Object.entries(meta.positions)) {
    const n = rows.length;
    const t = new Uint32Array(n);
    const position = new Uint8Array(n);
    rows.forEach(([ms, p], i) => {
      t[i] = Math.max(0, ms);
      position[i] = p;
    });
    positions.set(Number(num), { driverNumber: Number(num), n, t, position });
  }

  const intervals = new Map<number, IntervalTrack>();
  for (const [num, rows] of Object.entries(meta.intervals)) {
    const n = rows.length;
    const t = new Uint32Array(n);
    const interval = new Float32Array(n);
    const gapToLeader = new Float32Array(n);
    rows.forEach(([ms, iv, gl], i) => {
      t[i] = Math.max(0, ms);
      interval[i] = iv ?? NaN;
      gapToLeader[i] = gl ?? NaN;
    });
    intervals.set(Number(num), { driverNumber: Number(num), n, t, interval, gapToLeader });
  }

  const laps: LapMarker[] = meta.laps.map(([driverNumber, lapNumber, t, durationSec, pitOut]) => ({
    driverNumber,
    lapNumber,
    t,
    durationSec,
    isPitOutLap: pitOut === 1,
  }));

  const stints: StintInfo[] = meta.stints.map(([driverNumber, lapStart, lapEnd, compound]) => ({
    driverNumber,
    lapStart,
    lapEnd,
    compound,
  }));

  const weather: WeatherSample[] = meta.weather
    .map(([t, airTemp, trackTemp, humidity, windSpeed, windDirection, rain]) => ({
      t,
      airTemp,
      trackTemp,
      humidity,
      windSpeed,
      windDirection,
      rainfall: rain,
    }))
    .filter((w) => w.t >= 0);

  const replay: ReplaySession = {
    // The replay only reads names and the year from this; there is no OpenF1 session behind a pack.
    session: {
      session_key: 0,
      meeting_key: 0,
      session_name: 'Race',
      session_type: 'Race',
      date_start: meta.epochUtc,
      date_end: new Date(epochMs + meta.durationMs).toISOString(),
      circuit_short_name: meta.circuit,
      country_name: meta.country,
      location: meta.circuit,
      year: meta.year,
    },
    epochMs,
    durationMs: meta.durationMs,
    drivers,
    driverOrder: meta.order,
    paths: new Map(),
    carData: new Map(),
    positions,
    intervals,
    laps,
    totalLaps: meta.totalLaps,
    stints,
    weather,
    raceControl: [],
    // The pack knows who retired and when, so this is not guessed from gaps in the trace.
    retirements: new Map(Object.entries(meta.retiredAt).map(([k, v]) => [Number(k), v])),
  };

  const order = meta.order.filter((n) => meta.posFiles.includes(n));
  for (let i = 0; i < order.length; i++) {
    if (signal.aborted) throw new Error('aborted');
    const num = order[i];
    cb.onProgress({
      phase: 'paths',
      loaded: i,
      total: order.length,
      message: `Positions · ${drivers.get(num)?.acronym ?? num}`,
    });
    const raw = await getJson<{ t: number[]; x: number[]; y: number[] }>(`${base(race)}/positions/${num}`, signal);
    const n = raw.t.length;
    const path: DriverPath = {
      driverNumber: num,
      n,
      t: undelta(raw.t, new Uint32Array(n)),
      x: undelta(raw.x, new Int32Array(n)),
      y: undelta(raw.y, new Int32Array(n)),
    };
    if (n > 0) {
      replay.paths.set(num, path);
      cb.onDriverPath(num, replay);
    }
  }

  cb.onProgress({ phase: 'ready', loaded: order.length, total: order.length, message: 'Ready' });
  return replay;
}

/** One driver's car telemetry from the pack. Safe to call repeatedly. */
export async function loadPackCarData(
  race: CatalogRace,
  replay: ReplaySession,
  driverNumber: number,
  signal: AbortSignal
): Promise<DriverCarData | null> {
  const existing = replay.carData.get(driverNumber);
  if (existing) return existing;

  const raw = await getJson<{
    t: number[];
    speed: number[];
    gear: number[];
    throttle: number[];
    brake: number[];
    drs: number[];
  }>(`${base(race)}/telemetry/${driverNumber}`, signal);
  if (signal.aborted) return null;

  const n = raw.t.length;
  if (n === 0) return null;
  const packed: DriverCarData = {
    driverNumber,
    n,
    t: undelta(raw.t, new Uint32Array(n)),
    speed: Uint16Array.from(raw.speed),
    rpm: new Uint16Array(n),
    gear: Int8Array.from(raw.gear),
    throttle: Uint8Array.from(raw.throttle),
    brake: Uint8Array.from(raw.brake),
    drs: Uint8Array.from(raw.drs),
  };
  replay.carData.set(driverNumber, packed);
  return packed;
}
