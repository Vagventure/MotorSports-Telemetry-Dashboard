/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { SportId } from '../transitions/SportTransition';

/** The four championships, as the home page shows them. */
export interface Sport {
  id: SportId;
  name: string;
  short: string;
  note: string;
  image: string;
  width: number; // the image's own size, so the page does not jump while it loads
  height: number;
  scale: string; // how wide the vehicle is in its lane (a bike is shorter than a car)
  color: string;
  ground: string;
  event: string; // the race shown at the top of the page
  distance: string;
  laps?: number;
  source: string; // how true the moving picture is
}

export const SPORTS: Sport[] = [
  {
    id: 'f1', name: 'Formula 1', short: 'F1', note: 'Race replays, standings, calendar and predictions',
    image: '/home/f1.webp', width: 1438, height: 248, scale: 'min(62vw, 1000px)', color: '#E10600', ground: '#1B0605',
    event: 'Japanese Grand Prix 2026', distance: '53 laps', laps: 53,
    source: 'Real car positions. The wall is speed.',
  },
  {
    id: 'motogp', name: 'MotoGP', short: 'MotoGP', note: 'Riders, results and race replay',
    image: '/home/motogp.webp', width: 1116, height: 578, scale: 'min(36vw, 560px)', color: '#2B6BFF', ground: '#050D24',
    event: 'Czech Grand Prix 2026', distance: '21 laps', laps: 21,
    source: 'Rebuilt from official sector times. The wall is lean angle.',
  },
  {
    id: 'gt3', name: 'GT World Challenge', short: 'GT3', note: 'Standings, calendar and results',
    image: '/home/gt3.webp', width: 1316, height: 362, scale: 'min(52vw, 820px)', color: '#F08A12', ground: '#1C1003',
    event: '24 Hours of Spa 2026', distance: '541 laps, 24 hours',
    source: 'Each car at the pace of its real best lap.',
  },
  {
    id: 'formulae', name: 'Formula E', short: 'Formula E', note: 'Standings, calendar and results',
    image: '/home/formulae.webp', width: 1400, height: 340, scale: 'min(56vw, 880px)', color: '#17B57C', ground: '#03170F',
    event: 'Monaco E-Prix 2026', distance: 'Grid to flag',
    source: 'Real grid, real finish. The moves between are drawn.',
  },
];

export const sportOf = (id: SportId) => SPORTS.find((sport) => sport.id === id)!;
