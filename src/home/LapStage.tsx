/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type { SportId } from '../transitions/SportTransition';
import { createScene, GRID_ROWS, gtLaps, type SceneView } from './circuitScene';
import type { HomeData } from './homeData';
import { SPORTS, sportOf } from './sports';

/**
 * The opening of the page: one canvas that stays on screen while you scroll through three screens' worth of page.
 *
 *   top     : a circuit in 3D with a race running round it (drag to turn it, pick a driver to follow)
 *   middle  : the wall peels off the circuit
 *   bottom  : the same wall as a flat chart that you can drag through
 *
 * All four sports share the stage. It moves on to the next one by itself until the visitor touches something.
 */

const SHOW_MS = 11000; // how long each sport stays before the next one takes over
const LAP_SECONDS_ON_CHART = 24; // how long the chart's marker takes to drive the lap by itself

// Where Suzuka's corners are, as a share of the lap (the slow points in the speed data).
const CORNERS: { name: string; at: number }[] = [
  { name: 'Turn 2', at: 0.144 },
  { name: 'Esses', at: 0.235 },
  { name: 'Degner', at: 0.423 },
  { name: 'Hairpin', at: 0.502 },
  { name: 'Spoon', at: 0.685 },
  { name: 'Chicane', at: 0.938 },
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const span = (v: number, from: number, to: number) => clamp01((v - from) / (to - from));

function lapTime(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(3).padStart(6, '0')}`;
}

const places = (n: number) => (n === 0 ? 'Held position' : `${n > 0 ? 'Gained' : 'Lost'} ${Math.abs(n)} ${Math.abs(n) === 1 ? 'place' : 'places'}`);

// What the followed car's flag says: whatever that sport's data really knows about it
function flag(data: HomeData, sport: SportId, car: { code: string; s: number; speed: number }): string {
  if (sport === 'f1') return `${car.code}  ${car.speed} km/h`;
  if (sport === 'motogp') {
    const { lean, race } = data.motogp;
    const at = Math.floor((((car.s % 1) + 1) % 1) * lean.length);
    return `${race.cars.find((c) => c.code === car.code)!.label}  ${car.speed} km/h  ${Math.abs(lean[at])}°`;
  }
  if (sport === 'gt3') {
    const entry = data.gt3.race.cars.find((c) => c.code === car.code)!;
    return `${entry.label} #${entry.code}  best ${entry.best}`;
  }
  const entry = data.formulae.race.cars.find((c) => c.code === car.code)!;
  return `${entry.label}  P${entry.grid} to P${entry.pos}`;
}

interface Row {
  code: string;
  color: string;
  name: string;
}

interface Props {
  data: HomeData | null | undefined;
  sport: SportId;
  onSport: (sport: SportId) => void;
  children: React.ReactNode;
}

export default function LapStage({ data, sport, onSport, children }: Props) {
  const wrapRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<HTMLDivElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const speedRef = useRef<HTMLSpanElement>(null);
  const rivalSpeedRef = useRef<HTMLSpanElement>(null);
  const gearRef = useRef<HTMLSpanElement>(null);
  const throttleRef = useRef<HTMLSpanElement>(null);
  const brakeRef = useRef<HTMLSpanElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const bikeRef = useRef<SVGGElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const waitRef = useRef<HTMLSpanElement>(null);

  const reduced = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches, []);
  const [playing, setPlaying] = useState(!reduced);
  const [follow, setFollow] = useState<string | null>(null); // null = whoever is leading
  const [rows, setRows] = useState<Row[]>([]);
  const [lapNow, setLapNow] = useState(1);
  const [touched, setTouched] = useState(false); // the visitor took over: stop changing sport by itself
  const [picked, setPicked] = useState(0); // the car being read on the GT3 and Formula E charts
  const [group, setGroup] = useState<string | null>(null);
  const info = sportOf(sport);

  // The animation loop reads these, so changing them does not restart it.
  const live = useRef({ playing, follow, sport, touched, group, onSport });
  live.current = { playing, follow, sport, touched, group, onSport };
  const lapPos = useRef({ at: 0.06, auto: !reduced });

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const ctx = canvas?.getContext('2d');
    if (!data || !canvas || !wrap || !ctx) return;

    const scenes = Object.fromEntries(SPORTS.map(({ id }) => [id, createScene(data, id)])) as Record<SportId, ReturnType<typeof createScene>>;
    const [lap, rival] = data.f1.laps;
    let on: SportId | null = null;
    let waited = 0;

    let frame = 0;
    let previous = 0;
    let onScreen = true;
    let raceMs = 0;
    let grow = 0;
    let yaw = 0; // turned by dragging
    let sway = 0; // turns gently from side to side by itself
    let spin = 0; // left over from a drag, fades out
    let tableAt = -1e9;
    let width = 0;
    let height = 0;
    let shown = '';

    const resize = () => {
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(64, now - (previous || now));
      previous = now;
      if (!onScreen || width === 0) return;

      const box = wrap.getBoundingClientRect();
      const scrolled = clamp01(-box.top / Math.max(1, box.height - window.innerHeight));
      const id = live.current.sport;
      const { cars, stepMs, rate } = data[id].race;
      const endMs = (cars[0].s.length - 1) * stepMs;
      if (id !== on) {
        // A new sport: its circuit rises and its race starts again
        on = id;
        waited = 0;
        grow = reduced ? 1 : 0;
        raceMs = reduced ? endMs / 2 : 0;
        tableAt = -1e9;
        shown = '';
        yaw = 0;
        sway = 0;
      }
      if (live.current.playing && !live.current.touched && !reduced && scrolled < 0.03) {
        waited += dt;
        if (waited > SHOW_MS) {
          waited = 0;
          const next = (SPORTS.findIndex((s) => s.id === id) + 1) % SPORTS.length;
          live.current.onSport(SPORTS[next].id);
        }
      }
      if (waitRef.current) waitRef.current.style.transform = `scaleX(${live.current.touched || reduced ? 1 : waited / SHOW_MS})`;
      const unroll = reduced ? (scrolled > 0.3 ? 1 : 0) : span(scrolled, 0.08, 0.62);

      if (live.current.playing) {
        raceMs += dt * rate;
        if (raceMs > endMs) raceMs = 0;
        sway += dt * 0.00025;
      }
      grow = Math.min(1, grow + dt / 1800);
      yaw += spin;
      spin *= 0.93;

      /* ---- the cars ---- */
      const at = raceMs / stepMs;
      const i = Math.min(Math.floor(at), cars[0].s.length - 2);
      const u = at - i;
      const now22 = cars.map((car) => ({
        code: car.code,
        color: car.color,
        s: (car.s[i] + (car.s[i + 1] - car.s[i]) * u) / 10000,
        name: id === 'f1' || id === 'formulae' ? car.code : `${car.code} ${car.label}`,
        speed: car.v ? Math.round(car.v[i] + (car.v[i + 1] - car.v[i]) * u) : 0,
        label: null as string | null,
        strong: false,
      }));
      now22.sort((a, b) => b.s - a.s);
      const lead = now22.find((car) => car.code === live.current.follow) ?? now22[0];
      const cramped = width < 900 && height < 740; // a short phone: the flag would cover the headline
      lead.label = cramped ? null : flag(data, id, lead);
      lead.strong = true;
      if (now - tableAt > 250 && unroll < 0.4) {
        tableAt = now;
        const top = now22.slice(0, 6);
        if (!top.includes(lead)) top[5] = lead;
        setRows(top.map(({ code, color, name }) => ({ code, color, name })));
        setLapNow(Math.max(1, Math.min(3, Math.floor(now22[0].s) + 1)));
      }

      /* ---- the lap on the chart ---- */
      const pos = lapPos.current;
      if (pos.auto && scrolled > 0.6) pos.at = (pos.at + dt / 1000 / LAP_SECONDS_ON_CHART) % 1;

      const wide = width >= 900;
      const side = wide ? Math.max(48, (width - 1360) / 2) : 20;
      const view: SceneView = {
        width,
        height,
        yaw: scenes[id].facing + Math.sin(sway) * 0.28 + yaw + unroll * 0.5,
        group: live.current.group,
        tilt: 0.84,
        grow,
        unroll,
        circuit: wide
          ? { x: width * 0.63, y: height * 0.43, r: Math.min(width * 0.295, height * 0.5) }
          : { x: width * 0.5, y: Math.max(190, height - 552), r: width * 0.44 },
        chart: {
          left: side,
          right: width - side,
          top: height * (wide ? 0.36 : 0.5),
          base: height * (wide ? 0.82 : 0.86),
        },
        cars: now22.reverse(), // the leaders are drawn last, on top
        carAlpha: (1 - span(unroll, 0, 0.18)) * Math.min(1, grow * 1.6) * Math.min(1, raceMs / 900 + (reduced ? 1 : 0), (endMs - raceMs) / (500 * rate)),
        extraAlpha: id === 'formulae' ? span(unroll, 0.7, 1) : span(unroll, 0.94, 1),
        cursor: unroll > 0.96 ? pos.at : null,
      };
      scenes[id].draw(ctx, view);

      /* ---- the text over the canvas ---- */
      const heroAlpha = 1 - span(scrolled, 0.04, 0.2);
      const chartAlpha = span(scrolled, 0.56, 0.68);
      if (heroRef.current) {
        heroRef.current.style.opacity = String(heroAlpha);
        heroRef.current.style.transform = `translateY(${(1 - heroAlpha) * -40}px)`;
        heroRef.current.inert = heroAlpha < 0.1; // faded text must not catch clicks or the Tab key
      }
      // On a phone the page header has scrolled away by now, so the tabs move up into its place
      if (tabsRef.current) tabsRef.current.style.transform = wide ? '' : `translateY(${-60 * span(scrolled, 0.1, 0.3)}px)`;
      if (chartRef.current) {
        chartRef.current.style.opacity = String(chartAlpha);
        chartRef.current.inert = chartAlpha < 0.1;
      }

      /* ---- the numbers beside the chart ---- */
      if (id === 'gt3' || id === 'formulae') {
        const k = Math.min(cars.length - 1, Math.floor(pos.at * cars.length));
        if (String(k) !== shown) {
          shown = String(k);
          setPicked(k);
          if (sliderRef.current) sliderRef.current.value = shown;
        }
        return;
      }
      const k = Math.round(pos.at * (data[id].track.length - 1));
      if (String(k) === shown || !speedRef.current) return;
      shown = String(k);
      const metres = Math.round((pos.at * data[id].metres) / 10) * 10;
      let spoken: string;
      if (id === 'f1') {
        speedRef.current.textContent = String(lap.speed[k]);
        rivalSpeedRef.current!.textContent = String(rival.speed[k]);
        gearRef.current!.textContent = String(lap.gear[k]);
        throttleRef.current!.style.transform = `scaleX(${lap.throttle[k] / 100})`;
        brakeRef.current!.style.transform = `scaleX(${lap.brake[k]})`;
        spoken = `${lap.speed[k]} kilometres per hour`;
      } else {
        const lean = data.motogp.lean[k];
        speedRef.current.textContent = `${Math.abs(lean)}°`;
        rivalSpeedRef.current!.textContent = String(data.motogp.speed[k]);
        gearRef.current!.textContent = Math.abs(lean) < 5 ? 'Upright' : lean > 0 ? 'Left' : 'Right';
        bikeRef.current!.style.transform = `rotate(${-lean}deg)`; // seen from behind, so left is left
        spoken = `${gearRef.current!.textContent}, ${Math.abs(lean)} degrees at ${data.motogp.speed[k]} kilometres per hour`;
      }
      dotRef.current!.setAttribute('cx', String(data[id].track[k][0]));
      dotRef.current!.setAttribute('cy', String(-data[id].track[k][1]));
      if (sliderRef.current) {
        sliderRef.current.value = String(Math.round(pos.at * 1000));
        sliderRef.current.setAttribute('aria-valuetext', `${metres} metres, ${spoken}`);
      }
    };

    /* ---- drag to turn the circuit ---- */
    let dragX: number | null = null;
    const down = (e: PointerEvent) => {
      dragX = e.clientX;
      setTouched(true);
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (dragX == null) return;
      const step = (dragX - e.clientX) * 0.005;
      yaw += step;
      spin = step * 0.4;
      dragX = e.clientX;
    };
    const up = () => {
      dragX = null;
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    const sizes = new ResizeObserver(resize);
    sizes.observe(canvas);
    const seen = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
    });
    seen.observe(wrap);
    resize();
    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      seen.disconnect();
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
    };
  }, [data, reduced]);

  const setLap = (value: number) => {
    lapPos.current = { at: clamp01(value), auto: false };
  };

  const choose = (id: SportId) => {
    setTouched(true);
    onSport(id);
  };
  // Another sport has other drivers
  useEffect(() => {
    setFollow(null);
    setGroup(null);
  }, [sport]);

  const outline = useMemo(() => data?.[sport].track.map(([x, y]) => `${x},${-y}`).join(' '), [data, sport]);
  const rivalColor = data?.games.f1.colors[data.f1.laps[1].code];
  const gt = data?.gt3.race.cars[Math.min(picked, data.gt3.race.cars.length - 1)];
  const ev = data?.formulae.race.cars[Math.min(picked, data.formulae.race.cars.length - 1)];
  const groups = useMemo(() => [...new Set(data?.gt3.race.cars.map((car) => car.group))], [data]);
  const leans = useMemo(() => {
    if (!data) return [];
    const { lean, speed } = data.motogp;
    const at = (list: number[], value: number) => list.indexOf(value) / (list.length - 1);
    return [
      { name: 'Deepest left', at: at(lean, Math.max(...lean)) },
      { name: 'Deepest right', at: at(lean, Math.min(...lean)) },
      { name: 'Top speed', at: at(speed, Math.max(...speed)) },
    ];
  }, [data]);
  // The Formula E chart is read by its rows, not from left to right
  const pickRow = (e: React.PointerEvent<HTMLElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const count = data!.formulae.race.cars.length;
    const row = Math.floor(((e.clientY - box.top) / box.height) * GRID_ROWS);
    setLap((Math.min(count - 1, Math.max(0, row)) + 0.5) / count);
  };
  const discrete = sport === 'gt3' || sport === 'formulae' ? (data?.[sport].race.cars.length ?? 1) : 0;
  const map = (
    <svg viewBox="-1080 -1080 2160 2160" className="home-map">
      <polygon points={outline} fill="none" stroke="#5a5a68" strokeWidth="34" strokeLinejoin="round" />
      <circle ref={dotRef} r="75" fill="#fff" />
    </svg>
  );

  return (
    <section ref={wrapRef} className="home-stage" aria-label="A race from each championship, drawn from its data" style={{ '--accent': info.color } as React.CSSProperties}>
      <div className="home-stage-pin">
        <canvas ref={canvasRef} className="home-canvas" aria-hidden="true" />

        <div ref={tabsRef} className="home-tabs" role="group" aria-label="Championship on show">
          {SPORTS.map((s) => (
            <button key={s.id} type="button" aria-pressed={s.id === sport} aria-label={s.name} onClick={() => choose(s.id)}>
              {s.short}
              {s.id === sport && <span ref={waitRef} style={{ background: s.color }} />}
            </button>
          ))}
        </div>

        <div ref={heroRef} className="home-hero">
          {children}

          {data && (
            <div className="home-board">
              <p className="home-board-title">
                <span>{info.event}</span>
                <span className="tabular-nums">{info.laps ? `Lap ${lapNow} of ${info.laps}` : info.distance}</span>
              </p>
              <ol>
                {rows.map((row) => (
                  <motion.li key={`${sport}${row.code}`} layout={!reduced} transition={{ type: 'spring', stiffness: 420, damping: 36 }}>
                    <button
                      type="button"
                      aria-pressed={follow === row.code}
                      aria-label={`Follow ${row.name}`}
                      onClick={() => {
                        setTouched(true);
                        setFollow((current) => (current === row.code ? null : row.code));
                      }}
                    >
                      <span className="home-board-bar" style={{ background: row.color }} />
                      <span className="home-board-code">{row.name}</span>
                    </button>
                  </motion.li>
                ))}
              </ol>
              <div className="home-board-foot">
                <button type="button" className="home-pause" onClick={() => setPlaying((on) => !on)}>
                  <span className="material-symbols-outlined" aria-hidden="true">
                    {playing ? 'pause' : 'play_arrow'}
                  </span>
                  {playing ? 'Pause' : 'Play'}
                </button>
                <span>{info.source}</span>
              </div>
            </div>
          )}
        </div>

        {data && (
          <div ref={chartRef} className="home-chart" style={{ opacity: 0 }}>
            <div className="home-chart-head">
              {sport === 'f1' && (
                <>
                  <div>
                    <h2 className="home-h2">One lap, unrolled</h2>
                    <p className="home-text">
                      The wall you just saw is Kimi Antonelli’s speed on the fastest lap of the race, {lapTime(data.f1.laps[0].seconds)}.
                      The <span style={{ color: rivalColor }}>teal line</span> is his team-mate George Russell’s best,{' '}
                      {lapTime(data.f1.laps[1].seconds)}. Drag through it.
                    </p>
                  </div>
                  <div className="home-readout" aria-hidden="true">
                    {map}
                    <p className="home-speed">
                      <span ref={speedRef}>0</span>
                      <small>
                        km/h
                        <br />
                        <span style={{ color: rivalColor }}>
                          <span ref={rivalSpeedRef}>0</span> Russell
                        </span>
                      </small>
                    </p>
                    <dl className="home-pedals">
                      <div>
                        <dt>Gear</dt>
                        <dd>
                          <span ref={gearRef}>0</span>
                        </dd>
                      </div>
                      <div>
                        <dt>Throttle</dt>
                        <dd className="home-pedal">
                          <span ref={throttleRef} style={{ background: '#2FBF71' }} />
                        </dd>
                      </div>
                      <div>
                        <dt>Brake</dt>
                        <dd className="home-pedal">
                          <span ref={brakeRef} style={{ background: '#E10600' }} />
                        </dd>
                      </div>
                    </dl>
                  </div>
                </>
              )}

              {sport === 'motogp' && (
                <>
                  <div>
                    <h2 className="home-h2">How far they lean</h2>
                    <p className="home-text">
                      A bike turns by falling into the corner. This is the angle one lap of Brno asks for, worked out from the speed and the
                      radius of every bend. Drag through it.
                    </p>
                  </div>
                  <div className="home-readout" aria-hidden="true">
                    {map}
                    <svg viewBox="-130 -128 260 140" className="home-bike">
                      <line x1="-126" x2="126" y1="1" y2="1" stroke="#5a5a68" strokeWidth="2" />
                      <g ref={bikeRef}>
                        <rect x="-9" y="-50" width="18" height="50" rx="9" fill="#5a5a68" />
                        <path d="M-15 -42 L15 -42 L20 -66 L-20 -66 Z" fill="#2B6BFF" />
                        <path d="M-20 -64 L20 -64 L30 -90 L18 -100 L-18 -100 L-30 -90 Z" fill="#f5f5f7" />
                        <circle cy="-111" r="13" fill="#2B6BFF" />
                      </g>
                    </svg>
                    <p className="home-speed">
                      <span ref={speedRef}>0°</span>
                      <small>
                        <span ref={gearRef}>Upright</span>
                        <br />
                        <span ref={rivalSpeedRef}>0</span> km/h
                      </small>
                    </p>
                  </div>
                </>
              )}

              {sport === 'gt3' && (
                <>
                  <div>
                    <h2 className="home-h2">{data.gt3.race.cars.length} cars, 24 hours</h2>
                    <p className="home-text">
                      One bar for each car at Spa, as tall as the laps it completed. Pro crews and amateurs share the track, each in their own
                      class. Move along the field to meet them.
                    </p>
                  </div>
                  <div className="home-card" aria-hidden="true">
                    <p className="home-card-title">
                      <span style={{ background: gt!.color }} />#{gt!.code} {gt!.car}
                    </p>
                    <p>{gt!.crew}</p>
                    <p className="home-card-facts">
                      <span>{gt!.group}</span>
                      <span>{gtLaps(gt!.result, 541) == null ? 'Not classified' : `P${gt!.pos}, ${gtLaps(gt!.result, 541)} laps`}</span>
                      <span>Best lap {gt!.best}</span>
                    </p>
                  </div>
                </>
              )}

              {sport === 'formulae' && (
                <>
                  <div>
                    <h2 className="home-h2">From eighth to first</h2>
                    <p className="home-text">
                      Where each driver started in Monaco, and where they finished. <span style={{ color: '#17B57C' }}>Green lines</span> gained
                      places. Oliver Rowland won from P8, on streets where passing is meant to be hard.
                    </p>
                  </div>
                  <div className="home-card" aria-hidden="true">
                    <p className="home-card-title">
                      <span style={{ background: ev!.color }} />
                      {ev!.name}
                    </p>
                    <p>{ev!.team}</p>
                    <p className="home-card-facts">
                      <span>
                        P{ev!.grid} to P{ev!.pos}
                      </span>
                      <span>{places(ev!.grid - ev!.pos)}</span>
                    </p>
                  </div>
                </>
              )}
            </div>

            <div
              className="home-scrub"
              onPointerDown={(e) => sport === 'formulae' && pickRow(e)}
              onPointerMove={(e) => sport === 'formulae' && e.pointerType === 'mouse' && pickRow(e)}
            >
              <input
                key={sport}
                ref={sliderRef}
                type="range"
                min={0}
                max={discrete ? discrete - 1 : 1000}
                defaultValue={discrete ? 0 : 60}
                style={sport === 'formulae' ? { pointerEvents: 'none' } : undefined}
                aria-label={{ f1: 'Position on the lap', motogp: 'Position on the lap', gt3: 'Car', formulae: 'Driver' }[sport]}
                aria-valuetext={
                  sport === 'gt3'
                    ? `Number ${gt!.code}, ${gt!.car}, ${gt!.group}, ${gt!.result}`
                    : sport === 'formulae'
                      ? `${ev!.name}, started ${ev!.grid}, finished ${ev!.pos}`
                      : undefined
                }
                onInput={(e) => {
                  const value = Number(e.currentTarget.value);
                  setLap(discrete ? (value + 0.5) / discrete : value / 1000);
                }}
                onPointerMove={(e) => {
                  // A mouse reads the chart just by moving over it. Touch has to drag, so scrolling still works.
                  if (e.pointerType !== 'mouse') return;
                  const box = e.currentTarget.getBoundingClientRect();
                  setLap(Math.min(0.9999, (e.clientX - box.left) / box.width));
                }}
              />
            </div>

            {sport === 'f1' && (
              <div className="home-corners">
                {CORNERS.map((corner) => (
                  <button key={corner.name} type="button" style={{ left: `${corner.at * 100}%` }} onClick={() => setLap(corner.at)}>
                    {corner.name}
                  </button>
                ))}
              </div>
            )}
            {sport === 'motogp' && (
              <div className="home-classes">
                {leans.map(({ name, at }) => (
                  <button key={name} type="button" onClick={() => setLap(at)}>
                    {name}
                  </button>
                ))}
              </div>
            )}
            {sport === 'gt3' && (
              <div className="home-classes" role="group" aria-label="Show one class">
                {groups.map((name) => (
                  <button key={name} type="button" aria-pressed={group === name} onClick={() => setGroup((now) => (now === name ? null : name))}>
                    {name.replace(' Cup', '')}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
