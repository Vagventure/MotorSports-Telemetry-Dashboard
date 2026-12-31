/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SportId } from '../transitions/SportTransition';
import type { HomeData } from './homeData';

/**
 * Draws a circuit on a canvas: a track seen in 3D with a wall on it, and the cars running round it.
 *
 * Every point of the wall has two homes: its place on the 3D circuit, and its place on a flat chart. `unroll` (0..1)
 * moves the points from the first to the second, which is what peels the lap off the track as you scroll. What the wall
 * and the chart mean is different for each sport:
 *
 *   f1       : speed round the lap
 *   motogp   : lean angle round the lap; on the chart, left leans go up and right leans go down
 *   gt3      : a plain wall that breaks into one bar for every car, as tall as the laps it completed
 *   formulae : a plain wall (a street circuit's barriers) that gives way to lines from grid place to finishing place
 */

export interface SceneView {
  width: number;
  height: number;
  yaw: number; // turn around the vertical axis, radians
  tilt: number; // 0 = straight from above, 1.57 = from the ground
  grow: number; // 0..1, the walls rising when the page opens
  unroll: number; // 0..1
  circuit: { x: number; y: number; r: number }; // where the circuit sits on the canvas, and its size
  chart: { left: number; right: number; top: number; base: number };
  cars: { color: string; s: number; label: string | null; strong: boolean }[];
  carAlpha: number;
  extraAlpha: number; // what only the finished chart has: the second driver's line, the grid-to-finish lines
  cursor: number | null; // 0..1 along the chart: the point being read
  group: string | null; // gt3: the class picked out on the chart
}

const MAX_SPEED = 350;
const MAX_LEAN = 68;
const PLAIN = 0.2; // height of a wall that carries no numbers
export const GRID_ROWS = 20; // places on the Formula E chart
const WALL = 0.42; // height of a full wall, as a share of the circuit's half-width
const LENS = 3.4;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (v: number) => (v < 0.5 ? 4 * v * v * v : 1 - (-2 * v + 2) ** 3 / 2);

type Rgb = [number, number, number];
type Ramp = [number, Rgb][];

// Low is a dark ember, high is almost white, with the sport's own colour in the middle.
const SPEED_RAMP: Ramp = [
  [0.2, [92, 10, 8]],
  [0.54, [225, 6, 0]],
  [0.77, [255, 92, 66]],
  [0.93, [255, 226, 214]],
];
const LEAN_RAMP: Ramp = [
  [0.02, [14, 30, 92]],
  [0.45, [43, 107, 255]],
  [0.72, [96, 160, 255]],
  [0.92, [226, 238, 255]],
];
function onRamp(ramp: Ramp, value: number): Rgb {
  let i = 0;
  while (i < ramp.length - 2 && value > ramp[i + 1][0]) i++;
  const [from, a] = ramp[i];
  const [to, b] = ramp[i + 1];
  const u = clamp01((value - from) / (to - from));
  return a.map((c, k) => Math.round(c + (b[k] - c) * u)) as Rgb;
}
const hex = (color: string): Rgb => [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as Rgb;

/** Laps completed by each car at Spa, as a share of the winner's. A car that was not classified gets a stub. */
export function gtLaps(result: string, winner: number): number | null {
  if (result === 'Not classified') return null;
  const down = /^\+(\d+) Laps?$/.exec(result);
  return winner - (down ? Number(down[1]) : 0);
}

interface Wall {
  onTrack: number[]; // 0..1, height on the circuit
  onChart: number[]; // -1..1, height on the chart
  trackRgb: Rgb[];
  chartRgb: Rgb[];
  signed: boolean; // the chart's zero line is in the middle
}

function wallOf(data: HomeData, sport: SportId, n: number): Wall {
  if (sport === 'f1') {
    const heights = data.f1.laps[0].speed.map((v) => v / MAX_SPEED);
    const rgb = heights.map((h) => onRamp(SPEED_RAMP, h));
    return { onTrack: heights, onChart: heights, trackRgb: rgb, chartRgb: rgb, signed: false };
  }
  if (sport === 'motogp') {
    const lean = data.motogp.lean.map((v) => v / MAX_LEAN);
    const rgb = lean.map((v) => onRamp(LEAN_RAMP, Math.abs(v)));
    return { onTrack: lean.map((v) => 0.04 + Math.abs(v) * 0.9), onChart: lean, trackRgb: rgb, chartRgb: rgb, signed: true };
  }
  const plain = new Array<number>(n).fill(PLAIN);
  if (sport === 'gt3') {
    const cars = data.gt3.race.cars;
    const own = plain.map((_, i) => cars[Math.floor((i / n) * cars.length)]);
    return {
      onTrack: plain,
      onChart: own.map((car) => (gtLaps(car.result, 541) ?? 16) / 541),
      trackRgb: plain.map(() => hex('#F08A12')),
      chartRgb: own.map((car) => hex(car.color)),
      signed: false,
    };
  }
  const green = plain.map(() => hex('#17B57C'));
  return { onTrack: plain, onChart: plain.map(() => 0), trackRgb: green, chartRgb: green, signed: false };
}

export function createScene(data: HomeData, sport: SportId) {
  const track = data[sport].track;
  const n = track.length;
  const wall = wallOf(data, sport, n);
  const groups = sport === 'gt3' ? data.gt3.race.cars.map((car) => car.group) : null;

  // Reused every frame, so drawing makes no garbage.
  const bx = new Float32Array(n + 1);
  const by = new Float32Array(n + 1);
  const tx = new Float32Array(n + 1);
  const ty = new Float32Array(n + 1);
  const depth = new Float32Array(n + 1);
  const moved = new Float32Array(n + 1);
  const order = Array.from({ length: n }, (_, i) => i);
  const spot = { x: 0, y: 0, z: 0, f: 1 };

  function project(view: SceneView, x: number, y: number, h: number) {
    const cos = Math.cos(view.yaw);
    const sin = Math.sin(view.yaw);
    const rx = x * cos - y * sin;
    const ry = x * sin + y * cos;
    const z = ry * Math.sin(view.tilt) + h * Math.cos(view.tilt);
    const f = LENS / (LENS - z);
    spot.x = view.circuit.x + rx * f * view.circuit.r;
    spot.y = view.circuit.y + (ry * Math.cos(view.tilt) - h * Math.sin(view.tilt)) * f * view.circuit.r;
    spot.z = z;
    spot.f = f;
    return spot;
  }

  // A place on the track, 0..1 round the lap.
  function onTrack(s: number): [number, number] {
    const at = (((s % 1) + 1) % 1) * n;
    const i = Math.floor(at) % n;
    const j = (i + 1) % n;
    const u = at - Math.floor(at);
    const a = track[i];
    const b = track[j];
    return [(a[0] + (b[0] - a[0]) * u) / 1000, -(a[1] + (b[1] - a[1]) * u) / 1000];
  }

  function draw(ctx: CanvasRenderingContext2D, view: SceneView) {
    const { chart } = view;
    const zero = wall.signed ? (chart.top + chart.base) / 2 : chart.base;
    const tall = zero - chart.top;
    ctx.clearRect(0, 0, view.width, view.height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    for (let i = 0; i <= n; i++) {
      const k = i % n;
      const rise = ease(clamp01(view.grow * 1.7 - 0.7 * (i / n)));
      const p = track[k];
      const ground = project(view, p[0] / 1000, -p[1] / 1000, 0);
      const gx = ground.x;
      const gy = ground.y;
      depth[i] = ground.z;
      const top = project(view, p[0] / 1000, -p[1] / 1000, wall.onTrack[k] * WALL * rise);

      // The start of the lap leaves the circuit first, the end follows.
      const u = ease(clamp01(view.unroll * 1.5 - 0.5 * (i / n)));
      const cx = chart.left + (i / n) * (chart.right - chart.left);
      const cy = zero - wall.onChart[k] * tall;
      bx[i] = gx + (cx - gx) * u;
      by[i] = gy + (zero - gy) * u;
      tx[i] = top.x + (cx - top.x) * u;
      ty[i] = top.y + (cy - top.y) * u;
      moved[i] = u;
    }

    // The tarmac
    ctx.beginPath();
    for (let i = 0; i <= n; i++) ctx.lineTo(bx[i], by[i]);
    ctx.strokeStyle = '#26262e';
    ctx.lineWidth = Math.max(4, view.circuit.r * 0.022) * (1 - view.unroll * 0.8);
    if (sport !== 'formulae' || view.unroll < 0.9) ctx.stroke();

    // The wall, far pieces first so near ones cover them
    if (view.unroll < 1) order.sort((a, b) => depth[a] - depth[b]);
    const melt = sport === 'formulae' ? 1 - clamp01((view.unroll - 0.55) / 0.35) : 1;
    for (const i of order) {
      const car = groups ? Math.floor((i / n) * groups.length) : 0;
      // One bar per car: leave out the piece that would join a bar to the next one
      if (groups && view.unroll > 0.9 && Math.floor(((i + 1) / n) * groups.length) !== car) continue;
      const a = wall.trackRgb[i];
      const b = wall.chartRgb[i];
      const m = moved[i];
      const rgb = a === b ? a.join(',') : a.map((c, k) => Math.round(c + (b[k] - c) * m)).join(',');
      const dim = groups && view.group && view.unroll > 0.5 && groups[car] !== view.group ? 0.15 : 1;
      const solid = groups ? 0.5 + 0.35 * m : 0.5;
      ctx.globalAlpha = melt * dim;
      if (melt === 0) break;
      // Strong at the top edge, fading to nothing at the ground
      const fade = ctx.createLinearGradient(tx[i], ty[i], bx[i], by[i] + (by[i] === ty[i] ? 0.01 : 0));
      fade.addColorStop(0, `rgba(${rgb},${solid})`);
      fade.addColorStop(1, `rgba(${rgb},${groups ? 0.03 + 0.4 * m : 0.03})`);
      ctx.fillStyle = fade;
      ctx.beginPath();
      ctx.moveTo(bx[i], by[i]);
      ctx.lineTo(bx[i + 1], by[i + 1]);
      ctx.lineTo(tx[i + 1], ty[i + 1]);
      ctx.lineTo(tx[i], ty[i]);
      ctx.fill();
      ctx.strokeStyle = `rgb(${rgb})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tx[i], ty[i]);
      ctx.lineTo(tx[i + 1], ty[i + 1]);
      ctx.stroke();
    }

    ctx.globalAlpha = 1;

    if (view.extraAlpha > 0) {
      ctx.globalAlpha = view.extraAlpha;
      if (sport === 'f1') drawRival(ctx, view);
      if (sport === 'motogp') drawZero(ctx, view, zero);
      if (sport === 'formulae') drawPlaces(ctx, view);
      ctx.globalAlpha = 1;
    }

    if (view.carAlpha > 0) drawCars(ctx, view);

    if (view.cursor != null && sport !== 'formulae') {
      let x = chart.left + view.cursor * (chart.right - chart.left);
      let y: number;
      if (groups) {
        // The middle of the bar being read
        const car = Math.min(groups.length - 1, Math.floor(view.cursor * groups.length));
        x = chart.left + ((car + 0.42) / groups.length) * (chart.right - chart.left);
        y = zero - wall.onChart[Math.ceil(((car + 0.2) / groups.length) * n)] * tall;
      } else {
        const at = view.cursor * (n - 1);
        const i = Math.floor(at);
        const v = wall.onChart;
        x = chart.left + (at / n) * (chart.right - chart.left);
        y = zero - (v[i] + ((v[i + 1] ?? v[i]) - v[i]) * (at - i)) * tall;
      }
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x, chart.top - 12);
      ctx.lineTo(x, groups ? y : chart.base);
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, 7);
      ctx.fill();
    }
  }

  // F1: the second driver, as a line over the flat chart
  function drawRival(ctx: CanvasRenderingContext2D, { chart }: SceneView) {
    const rival = data.f1.laps[1];
    ctx.strokeStyle = data.games.f1.colors[rival.code] ?? '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      ctx.lineTo(chart.left + (i / n) * (chart.right - chart.left), chart.base - (rival.speed[i] / MAX_SPEED) * (chart.base - chart.top));
    }
    ctx.stroke();
  }

  // MotoGP: upright is the line in the middle
  function drawZero(ctx: CanvasRenderingContext2D, { chart }: SceneView, zero: number) {
    ctx.strokeStyle = '#4a4a58';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(chart.left, zero);
    ctx.lineTo(chart.right, zero);
    ctx.stroke();
    ctx.font = '600 14px "Titillium Web", sans-serif';
    ctx.fillStyle = '#b4b4c0';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('Leaning left', chart.left, chart.top - 4);
    ctx.fillText('Leaning right', chart.left, chart.base + 4);
  }

  // Formula E: from the place on the grid to the place at the flag
  function drawPlaces(ctx: CanvasRenderingContext2D, view: SceneView) {
    const { chart } = view;
    const cars = data.formulae.race.cars;
    const wide = view.width >= 900;
    const row = (chart.base - chart.top) / GRID_ROWS;
    const y = (place: number) => chart.top + (place - 0.5) * row;
    const from = chart.left + (wide ? 64 : 44);
    const to = chart.right - (wide ? 190 : 104);
    const picked = view.cursor == null ? -1 : Math.min(cars.length - 1, Math.floor(view.cursor * cars.length));
    const reach = from + (to - from) * view.extraAlpha; // the lines run out from the grid
    ctx.textBaseline = 'middle';
    // The picked driver last, on top
    const list = cars.map((_, i) => i).sort((a, b) => Number(a === picked) - Number(b === picked));
    for (const i of list) {
      const car = cars[i];
      const strong = i === picked;
      ctx.globalAlpha = view.extraAlpha * (picked < 0 || strong ? 1 : 0.65);
      ctx.strokeStyle = strong ? '#ffffff' : car.grid > car.pos ? '#17B57C' : '#5a5a68';
      ctx.lineWidth = strong ? 4 : 2;
      const middle = (from + to) / 2;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, reach + 4, view.height);
      ctx.clip();
      ctx.beginPath();
      ctx.moveTo(from, y(car.grid));
      ctx.bezierCurveTo(middle, y(car.grid), middle, y(car.pos), to, y(car.pos));
      ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = view.extraAlpha;
      ctx.fillStyle = strong ? '#ffffff' : '#b4b4c0';
      ctx.font = `${strong ? 700 : 600} ${Math.min(16, Math.max(12, row * 0.72))}px "Titillium Web", sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(`P${car.grid}`, from - 10, y(car.grid));
      ctx.textAlign = 'left';
      ctx.fillText(`P${car.pos}  ${wide ? car.label : car.code}`, to + 10, y(car.pos));
    }
  }

  function drawCars(ctx: CanvasRenderingContext2D, view: SceneView) {
    ctx.globalAlpha = view.carAlpha;
    if (sport === 'gt3') drawBeams(ctx, view);
    for (const car of view.cars) {
      // The tail: where the car was a moment ago
      ctx.strokeStyle = car.color;
      ctx.lineWidth = car.strong ? 5 : 3.5;
      ctx.beginPath();
      for (let k = 0; k <= 6; k++) {
        const [x, y] = onTrack(car.s - (0.018 * k) / 6);
        const p = project(view, x, y, 0);
        ctx.lineTo(p.x, p.y);
      }
      ctx.globalAlpha = view.carAlpha * 0.55;
      ctx.stroke();
      ctx.globalAlpha = view.carAlpha;

      const [x, y] = onTrack(car.s);
      const p = project(view, x, y, 0);
      const radius = (car.strong ? 9 : 6) * p.f;
      ctx.fillStyle = car.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, radius, 0, 7);
      ctx.fill();
      ctx.lineWidth = car.strong ? 2.5 : 1.25;
      ctx.strokeStyle = car.strong ? '#ffffff' : '#0A0A0C';
      ctx.stroke();
    }

    // The followed car carries a flag, drawn last so nothing covers it
    const lead = view.cars.find((car) => car.label);
    if (lead?.label) {
      const [x, y] = onTrack(lead.s);
      const foot = project(view, x, y, 0);
      const fx = foot.x;
      const fy = foot.y;
      const head = project(view, x, y, WALL * 1.35);
      const hx = Math.min(Math.max(head.x, 9), view.width - 9); // the flag never leaves the screen
      const hy = Math.max(head.y, view.width >= 900 ? 94 : 146); // and never covers the sport tabs
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(fx, fy);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.font = '700 15px "Titillium Web", sans-serif';
      const w = ctx.measureText(lead.label).width + 18;
      const left = Math.min(Math.max(hx - 1, 8), view.width - w - 8);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(left, hy - 26, w, 26);
      ctx.fillStyle = '#0A0A0C';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'left';
      ctx.fillText(lead.label, left + 9, hy - 12);
    }
    ctx.globalAlpha = 1;
  }

  // GT3 races through the night: every car lights the road ahead of it
  function drawBeams(ctx: CanvasRenderingContext2D, view: SceneView) {
    ctx.strokeStyle = 'rgba(255,236,190,0.2)';
    for (const width of [15, 7]) {
      ctx.lineWidth = width;
      for (const car of view.cars) {
        ctx.beginPath();
        for (let k = 0; k <= 3; k++) {
          const [x, y] = onTrack(car.s + (0.016 * k) / 3);
          const p = project(view, x, y, 0);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
    }
  }

  // The angle from which the circuit is widest and lowest, so it fits between the header and the driver list
  let facing = 0;
  let lowest = Infinity;
  for (let angle = -1.6; angle < 1.6; angle += 0.05) {
    const depths = track.map(([x, y]) => x * Math.sin(angle) - y * Math.cos(angle));
    const spread = Math.max(...depths) - Math.min(...depths);
    if (spread < lowest) {
      lowest = spread;
      facing = angle;
    }
  }

  return { draw, facing };
}
