/**
 * Builds public/home/home.json, the small data file behind the home page.
 *
 *   node scripts/build-home-data.mjs
 *
 * The home page is public, but the full race data needs a login. So the page never calls the data API: this script
 * copies one small slice out of server/data (which is not in git) into a file that anyone may read.
 *
 *   f1       : the 2026 Japanese GP's fastest lap (Antonelli) and Russell's best lap, sampled at equal distances.
 *            (Not Piastri, who finished second: his speed feed froze for parts of his best lap.)
 *              plus how far round the lap every car is, twice a second, for the first three laps
 *   motogp   : the 2026 Czech GP, from the replay that ml/src/motogp rebuilds out of the official timing, plus the
 *              lean angle that the bike needs for that speed and that corner radius
 *   gt3      : the 2026 24 Hours of Spa. Only results exist, no positions: every car laps at the pace of its best lap
 *   formulae : Monaco, 17 May 2026. Only results exist: the field goes from the real grid order to the real gaps
 *   games    : each race's grid (and for F1 the model's podium chances) and the real top three
 */
import fs from 'node:fs';
import path from 'node:path';

const DATA = path.resolve(import.meta.dirname, '../server/data');
const OUT = path.resolve(import.meta.dirname, '../public/home/home.json');
const read = (file) => JSON.parse(fs.readFileSync(path.join(DATA, file), 'utf8'));
const undelta = (list) => { let sum = 0; return list.map((d) => (sum += d)); };

const RACE = '2026_R3';
const N = 480; // samples around the lap
const meta = read(`replay/${RACE}/meta.json`);
const numberOf = (code) => meta.drivers.find((d) => d.code === code).n;

const cache = {};
function load(n) {
  if (cache[n]) return cache[n];
  const pos = read(`replay/${RACE}/pos_${n}.json`);
  const car = read(`replay/${RACE}/car_${n}.json`);
  return (cache[n] = { pos: { t: undelta(pos.t), x: undelta(pos.x), y: undelta(pos.y) }, car: { ...car, t: undelta(car.t) } });
}

// Value of a column at time ms, on a straight line between the two samples around it.
function at(t, v, ms) {
  let lo = 0, hi = t.length - 1;
  if (ms <= t[0]) return v[0];
  if (ms >= t[hi]) return v[hi];
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= ms) lo = mid; else hi = mid; }
  return v[lo] + ((v[hi] - v[lo]) * (ms - t[lo])) / (t[hi] - t[lo]);
}
// The same for steps (gears, brake on/off): the last value, never a mix of two.
function stepAt(t, v, ms) {
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= ms) lo = mid; else hi = mid; }
  return v[lo];
}
// Smooth curve through the position samples (they are about 20 m apart at full speed).
function smooth(t, v, ms) {
  let lo = 0, hi = t.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (t[mid] <= ms) lo = mid; else hi = mid; }
  const a = v[Math.max(0, lo - 1)], b = v[lo], c = v[hi], d = v[Math.min(t.length - 1, hi + 1)];
  const u = Math.min(1, Math.max(0, (ms - t[lo]) / (t[hi] - t[lo] || 1)));
  return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3);
}

function bestLap(code) {
  const n = numberOf(code);
  return meta.laps.filter((l) => l[0] === n && l[3]).sort((a, b) => a[3] - b[3])[0];
}

/* ---- the reference line: the fastest lap, resampled at equal distances ---- */
const ref = bestLap('ANT');
const refData = load(ref[0]);
const fine = [];
for (let ms = 0; ms <= ref[3] * 1000; ms += 20) {
  fine.push({ ms, x: smooth(refData.pos.t, refData.pos.x, ref[2] + ms), y: smooth(refData.pos.t, refData.pos.y, ref[2] + ms) });
}
let total = 0;
fine.forEach((p, i) => { if (i) total += Math.hypot(p.x - fine[i - 1].x, p.y - fine[i - 1].y); p.d = total; });
const line = [];
for (let i = 0, k = 0; i < N; i++) {
  const d = (i / N) * total;
  while (k < fine.length - 2 && fine[k + 1].d < d) k++;
  const u = (d - fine[k].d) / (fine[k + 1].d - fine[k].d || 1);
  const mix = (key) => fine[k][key] + (fine[k + 1][key] - fine[k][key]) * u;
  line.push({ x: mix('x'), y: mix('y'), ms: mix('ms') });
}

// How far round the lap (0..1) a point is. `near` keeps it on the right piece of track where Suzuka crosses over itself.
function progress(x, y, near, back = 0.02, ahead = 0.06) {
  let best = Infinity, result = near ?? 0;
  for (let i = 0; i < N; i++) {
    if (near != null) { const gap = ((i / N - near + 1.5) % 1) - 0.5; if (gap < -back || gap > ahead) continue; }
    const a = line[i], b = line[(i + 1) % N];
    const dx = b.x - a.x, dy = b.y - a.y;
    const u = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const off = Math.hypot(x - a.x - dx * u, y - a.y - dy * u);
    if (off < best) { best = off; result = (i + u) / N; }
  }
  return result % 1;
}

function lapTrace(code) {
  const [n, lap, start, seconds] = bestLap(code);
  const { pos, car } = load(n);
  // time -> distance for this driver, measured along the same reference line
  const trail = [];
  let near = 0, whole = 0;
  for (let ms = 0; ms <= seconds * 1000; ms += 50) {
    const s = progress(smooth(pos.t, pos.x, start + ms), smooth(pos.t, pos.y, start + ms), near);
    if (s - near < -0.5) whole++;
    if (s - near > 0.5) whole--;
    near = s;
    trail.push({ ms, s: Math.max(trail.at(-1)?.s ?? -1, s + whole) });
  }
  const trace = { code, lap, seconds, ms: [], speed: [], gear: [], throttle: [], brake: [] };
  for (let i = 0, k = 0; i < N; i++) {
    const s = i / N;
    while (k < trail.length - 2 && trail[k + 1].s < s) k++;
    const u = Math.min(1, Math.max(0, (s - trail[k].s) / (trail[k + 1].s - trail[k].s || 1)));
    const ms = trail[k].ms + 50 * u;
    trace.ms.push(Math.round(ms));
    trace.speed.push(Math.round(at(car.t, car.speed, start + ms)));
    trace.gear.push(stepAt(car.t, car.gear, start + ms));
    trace.throttle.push(Math.round(at(car.t, car.throttle, start + ms)));
    trace.brake.push(stepAt(car.t, car.brake, start + ms) ? 1 : 0);
  }
  return trace;
}

/* ---- the first three laps, every car ---- */
const STEP = 500;
const END = Math.min(...meta.laps.filter((l) => l[1] === 4).map((l) => l[2])); // when the leader starts lap 4
const cars = [];
for (const d of meta.drivers) {
  const { pos, car } = load(d.n);
  const s = [], v = [];
  let near = null, whole = 0;
  for (let ms = 0; ms <= END; ms += STEP) {
    const p = progress(smooth(pos.t, pos.x, ms), smooth(pos.t, pos.y, ms), near);
    if (near == null) whole = p > 0.5 ? -1 : 0; // the grid is just before the line
    else if (p - near < -0.5) whole++;
    else if (p - near > 0.5) whole--;
    near = p;
    s.push(Math.max(s.at(-1) ?? -99999, Math.round((p + whole) * 10000)));
    v.push(Math.round(at(car.t, car.speed, ms)));
  }
  cars.push({ code: d.code, label: lastName(d.name), color: d.color, s: s.map((x, i) => (i ? x - s[i - 1] : x)), v });
}

/* ---- the outline of a circuit that has no lap of its own here (GT3 and Formula E), from an F1 lap of the same track ---- */
function outline(pack) {
  const m = read(`replay/${pack}/meta.json`);
  const [n, , start, seconds] = m.laps.filter((l) => l[3]).sort((a, b) => a[3] - b[3])[0];
  const raw = read(`replay/${pack}/pos_${n}.json`);
  const t = undelta(raw.t), x = undelta(raw.x), y = undelta(raw.y);
  const points = [];
  for (let ms = 0; ms <= seconds * 1000; ms += 20) points.push([smooth(t, x, start + ms), smooth(t, y, start + ms)]);
  return evenly(points);
}
// N points at equal distances along a list of points
function evenly(points) {
  let sum = 0;
  const d = points.map((p, i) => (i ? (sum += Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1])) : 0));
  return Array.from({ length: N }, (_, i) => [at(d, points.map((p) => p[0]), (i / N) * sum), at(d, points.map((p) => p[1]), (i / N) * sum)]);
}
// Centre a track and scale it so its longer half is 1000
function fit(points) {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const mx = (Math.min(...xs) + Math.max(...xs)) / 2, my = (Math.min(...ys) + Math.max(...ys)) / 2;
  const half = Math.max(Math.max(...xs) - mx, Math.max(...ys) - my);
  return points.map((p) => [Math.round(((p[0] - mx) / half) * 1000), Math.round(((p[1] - my) / half) * 1000)]);
}
const steps = (list) => list.map((x, i) => (i ? x - list[i - 1] : x));
function lastName(name) {
  return name.trim().split(/\s+/).slice(1).join(' ') || name;
}

/* ---- MotoGP ---- */
function motogp() {
  const m = read('motogp/replay/2026_R9.json');
  const people = read('motogp/riders_2026.json');
  const colorOf = (n) => [...people.grid, ...people.others].find((r) => r.number === n)?.teamColor ?? '#9AA0AE';
  const count = m.track.length, L = m.lengthM;
  // Lean: tan(angle) = v^2 / (g x corner radius), with the corner measured over about 50 m so GPS wobble does not count
  const wrap = (i) => ((i % count) + count) % count;
  const reach = 6;
  const bend = m.track.map((p, i) => {
    const a = m.track[wrap(i - reach)], b = m.track[wrap(i + reach)];
    let turn = Math.atan2(b[1] - p[1], b[0] - p[0]) - Math.atan2(p[1] - a[1], p[0] - a[0]);
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    return turn / (reach * m.trackStepM);
  });
  const calm = bend.map((_, i) => { let q = 0; for (let k = -3; k <= 3; k++) q += bend[wrap(i + k)]; return q / 7; });
  const angle = calm.map((k, i) => (Math.atan(((m.profileKph[i] / 3.6) ** 2 * k) / 9.81) * 180) / Math.PI);
  const pick = (list, i) => list[Math.min(count - 1, Math.round((i / N) * count))];

  const cars = [];
  const end = 3 * 115 * m.sampleHz; // about three laps
  for (const r of m.riders) {
    const d = undelta(r.d);
    const s = [], v = [];
    for (let i = 0; i <= end; i += 2) {
      if (i >= d.length - 4) { s.push(s.at(-1)); v.push(0); continue; }
      s.push(Math.round((d[i] / 10 / L) * 10000));
      const a = Math.max(0, i - 2);
      v.push(Math.round((((d[i + 2] - d[a]) / 10) / ((i + 2 - a) / m.sampleHz)) * 3.6));
    }
    cars.push({ code: String(r.number), label: lastName(r.name), color: colorOf(r.number), s: steps(s), v });
  }
  return {
    metres: L, track: fit(evenly(m.track)),
    speed: Array.from({ length: N }, (_, i) => Math.round(pick(m.profileKph, i))),
    lean: Array.from({ length: N }, (_, i) => Math.round(pick(angle, i))),
    race: { stepMs: 500, rate: 3, cars },
  };
}

/* ---- GT3 ---- */
const seconds = (text) => text.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
function gt3() {
  const r = read('gt3/results/2026_R4.json');
  const cars = r.race.map((c, i) => {
    const lap = seconds(c.bestLap);
    const s = [];
    for (let ms = 0; ms <= 420000; ms += 1000) s.push(Math.round((ms / 1000 / lap - i * 0.0075) * 10000)); // set off in finishing order
    return {
      code: String(c.number), label: c.manufacturer.split(/[ -]/)[0], color: c.teamColor, s: steps(s),
      crew: c.name, car: c.manufacturer, team: c.team, group: c.category, best: c.bestLap, bestSeconds: lap,
      result: c.pos ? (i ? c.timeOrGap : `Won, ${c.timeOrGap}`) : 'Not classified', pos: c.pos ?? null,
    };
  });
  return { track: fit(outline('2026_R10')), race: { stepMs: 1000, rate: 7, cars } };
}

/* ---- Formula E ---- */
function formulae() {
  const r = read('formulae/results/12_R10.json');
  const done = r.race.filter((c) => c.pos);
  const gap = (c) => (c.pos === 1 ? 0 : seconds(c.timeOrGap.replace('+', '')));
  const most = Math.max(...done.map(gap));
  const T = 60000;
  const cars = done.map((c) => {
    const s = [];
    for (let ms = 0; ms <= T; ms += 500) {
      const u = Math.min(1, ms / (T * 0.9));
      const e = u * u * (3 - 2 * u);
      const behind = c.grid * 0.007 * (1 - e) + (gap(c) / most) * 0.5 * e;
      s.push(Math.round((ms / 11000 - behind) * 10000));
    }
    return { code: c.code, label: lastName(c.name), name: c.name, team: c.team, color: c.teamColor, s: steps(s), pos: c.pos, grid: c.grid, result: c.timeOrGap };
  });
  return { track: fit(outline('2025_R8')), race: { stepMs: 500, rate: 1, cars } };
}

/* ---- pick-the-podium games ---- */
const games = {};
{
  const list = [];
  let hits = 0, picks = 0;
  for (const file of fs.readdirSync(path.join(DATA, 'podium'))) {
    const p = read(`podium/${file}`);
    const real = read(`races/${file}`).classification.filter((x) => x.pos).sort((a, b) => a.pos - b.pos).slice(0, 3).map((x) => x.code);
    hits += p.drivers.slice(0, 3).filter((d) => real.includes(d.code)).length;
    picks += 3;
    if (p.year !== 2026) continue;
    list.push({ round: p.round, event: p.event.replace(' Grand Prix', ''), field: p.drivers.map((d) => ({ code: d.code, grid: d.grid, percent: Math.round(d.podiumChance * 100) })), real });
  }
  games.f1 = { hits, picks, list, colors: Object.fromEntries(meta.drivers.map((d) => [d.code, d.color])) };
}
function gridGame(races, colors) {
  // The rival is the grid itself: "the front three stay in front"
  let hits = 0, picks = 0;
  const list = [];
  for (const { round, event, cars } of races) {
    const field = cars.filter((c) => c.grid).sort((a, b) => a.grid - b.grid);
    const real = cars.filter((c) => c.pos >= 1 && c.pos <= 3).sort((a, b) => a.pos - b.pos).map((c) => c.code);
    if (real.length < 3) continue;
    hits += field.slice(0, 3).filter((c) => real.includes(c.code)).length;
    picks += 3;
    // Only races whose podium started in the first ten can be played: the list always shows ten
    if (real.every((code) => field.slice(0, 10).some((c) => c.code === code))) list.push({ round, event, field: field.map((c) => ({ code: c.code, grid: c.grid })), real });
  }
  return { hits, picks, list, colors };
}
{
  const people = read('motogp/riders_2026.json');
  const colors = {};
  const races = fs.readdirSync(path.join(DATA, 'motogp/replay')).filter((f) => f.startsWith('2026')).map((f) => {
    const m = read(`motogp/replay/${f}`);
    return { round: m.round, event: m.event.replace(/Grand Prix (of (the )?|de )/, ''), cars: m.riders.map((r) => {
      const code = /Marquez/.test(r.name) ? `${r.name[0]}. Marquez` : lastName(r.name);
      colors[code] = [...people.grid, ...people.others].find((p) => p.number === r.number)?.teamColor ?? '#9AA0AE';
      return { code, grid: r.gridSlot, pos: r.pos };
    }) };
  });
  games.motogp = gridGame(races, colors);
  const fe = {};
  const eraces = fs.readdirSync(path.join(DATA, 'formulae/results')).filter((f) => f.startsWith('12_')).map((f) => {
    const r = read(`formulae/results/${f}`);
    return { round: r.round, event: r.name.replace(' E-Prix', ''), cars: r.race.map((c) => ((fe[c.code] = c.teamColor), { code: c.code, grid: c.grid, pos: c.pos })) };
  });
  games.formulae = gridGame(eraces, fe);
}
for (const game of Object.values(games)) {
  game.list.sort((a, b) => a.round - b.round);
  // Every race lists the same number of drivers: a longer list for some races would give an outsider's podium away.
  const rows = Math.max(...game.list.flatMap((g) => g.real.map((code) => g.field.findIndex((c) => c.code === code) + 1)));
  for (const g of game.list) g.field = g.field.slice(0, rows);
  // Two races at one place in a season: tell them apart
  for (const g of game.list) if (game.list.filter((o) => o.event === g.event).length > 1) g.same = true;
  for (const g of game.list) if (g.same) { g.event += ` (round ${g.round})`; delete g.same; }
}

const out = {
  f1: { metres: Math.round(total / 10), track: fit(line.map((p) => [p.x, p.y])), laps: [lapTrace('ANT'), lapTrace('RUS')], race: { stepMs: STEP, rate: 3, cars } },
  motogp: motogp(), gt3: gt3(), formulae: formulae(), games,
};
fs.writeFileSync(OUT, JSON.stringify(out));
console.log(`${OUT}: ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
for (const [k, g] of Object.entries(games)) console.log(k, `favourites right ${g.hits}/${g.picks}, ${g.list.length} playable races, ${g.list[0].field.length} rows`);
