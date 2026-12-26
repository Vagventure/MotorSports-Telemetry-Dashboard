import {
  Driver,
  Constructor,
  ClassificationRow,
  RaceEvent,
  LiveTelemetryData,
  ChampionshipStandings,
  RaceResultRow,
  RaceResultView,
  StandingsDriver,
  StandingsTeam,
} from '../types';
import { API_URL } from './apiUrl';

/* ------------------------------------------------------------------ */
/* Real championship standings                                          */
/* ------------------------------------------------------------------ */
/* Built offline from F1's official results by ml/src/export_f1_standings.py into
 * server/data/f1/standings_<year>.json. Re-run that script after a race weekend.
 * (The DRIVERS / CONSTRUCTORS lists further down are the original sample data; the
 * Grid Drivers gallery still uses them.) */

/** Seasons with a standings file, newest first. */
export const F1_STANDINGS_SEASONS = [2026, 2025, 2024];

interface F1StandingsFile {
  year: number;
  afterEvent: string;
  drivers: StandingsDriver[];
  constructors: StandingsTeam[];
}

/* Race calendar: built by ml/src/export_f1_calendar.py into server/data/f1/calendar_<year>.json
 * (same layout as the MotoGP calendar). */
export const F1_CALENDAR_SEASONS = [2026, 2025, 2024];

export interface F1CalendarEvent {
  round: number;
  name: string;
  /** ISO 2-letter country code (for the flag); null if unknown. */
  country: string | null;
  countryName: string;
  circuit: string;
  dateStart: string | null;
  dateEnd: string | null;
  sprint: boolean;
  status: 'finished' | 'upcoming';
  winner?: string;
  winnerTeam?: string;
  winnerTime?: string;
  podium?: string[];
  /** "Name (1:18.518)" */
  pole?: string;
  fastestLap?: string;
  sprintWinner?: string;
  /** e.g. "full details not published yet" */
  note?: string;
  /** A full results file exists (server/data/races/<year>_R<round>.json). */
  hasResults?: boolean;
}

/** Full results of one race, from its summary file (server/data/races/<year>_R<round>.json). */
interface F1SummaryRow {
  pos: number | null;
  posText: string;
  code: string;
  number: string;
  firstName: string;
  lastName: string;
  team: string;
  teamColor: string | null;
  timeRet: string;
  pts: number;
  status: 'finished' | 'lapped' | 'dnf' | 'dsq' | 'dns';
}

interface F1SummaryFile {
  round: number;
  event: string;
  circuit: string;
  country: string;
  date: string;
  classification: F1SummaryRow[];
  sprintClassification?: F1SummaryRow[];
  qualifying?: { pos: number | null; firstName: string | null; lastName: string; best: number | null }[];
  fastestLap: { code: string; time: number } | null;
}

function lapTime(seconds: number | null | undefined): string | null {
  if (seconds == null) return null;
  const m = Math.floor(seconds / 60);
  return `${m}:${(seconds - m * 60).toFixed(3).padStart(6, '0')}`;
}

function f1Row(r: F1SummaryRow): RaceResultRow {
  const finished = r.status === 'finished' || r.status === 'lapped';
  return {
    pos: r.pos,
    posText: r.pos != null ? String(r.pos) : r.posText,
    number: Number(r.number) || null,
    name: `${r.firstName} ${r.lastName}`,
    team: r.team,
    teamColor: r.teamColor,
    timeOrGap: r.timeRet,
    points: r.pts,
    finished,
  };
}

/** One F1 race's results in the shared shape. The flag code and the weekend's dates come from the
 *  calendar entry (`event`): the race file itself only knows the race day. */
export function loadF1RaceResult(
  year: number,
  round: number,
  event?: Pick<F1CalendarEvent, 'country' | 'dateStart' | 'dateEnd'>
): Promise<RaceResultView> {
  return fetch(`${API_URL}/races/${year}/${round}`)
    .then((res) => {
      if (!res.ok) throw new Error(`No results for ${year} round ${round} (${res.status})`);
      return res.json() as Promise<F1SummaryFile>;
    })
    .then((s) => {
      const pole = (s.qualifying ?? []).find((q) => q.pos === 1);
      const fl = s.fastestLap ? s.classification.find((r) => r.code === s.fastestLap!.code) : undefined;
      return {
        round: s.round ?? round,
        name: s.event,
        circuit: s.circuit,
        country: event?.country ?? null,
        countryName: s.country,
        dateStart: event?.dateStart ?? s.date,
        dateEnd: event?.dateEnd ?? s.date,
        race: s.classification.map(f1Row),
        sprint: (s.sprintClassification ?? []).map(f1Row),
        pole: pole ? { name: `${pole.firstName ?? ''} ${pole.lastName}`.trim(), time: lapTime(pole.best) } : null,
        fastestLap: s.fastestLap
          ? { name: fl ? `${fl.firstName} ${fl.lastName}` : s.fastestLap.code, time: lapTime(s.fastestLap.time) }
          : null,
      };
    });
}

export function loadF1Calendar(year: number): Promise<F1CalendarEvent[]> {
  return fetch(`${API_URL}/f1/calendar/${year}`)
    .then((res) => {
      if (!res.ok) throw new Error(`No F1 calendar for ${year} (${res.status})`);
      return res.json() as Promise<{ year: number; events: F1CalendarEvent[] }>;
    })
    .then((file) => file.events);
}

const f1StandingsCache = new Map<number, Promise<ChampionshipStandings>>();

export function loadF1Standings(year: number): Promise<ChampionshipStandings> {
  let pending = f1StandingsCache.get(year);
  if (!pending) {
    pending = fetch(`${API_URL}/f1/standings/${year}`)
      .then((res) => {
        if (!res.ok) throw new Error(`No F1 standings for ${year} (${res.status})`);
        return res.json() as Promise<F1StandingsFile>;
      })
      .then((file) => ({ sport: 'f1' as const, ...file }));
    f1StandingsCache.set(year, pending);
    pending.catch(() => f1StandingsCache.delete(year));   // a failed load can be retried
  }
  return pending;
}


export const ASSETS = {
  userAvatar: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBctkng2cY7y9Jw9qLFt4jI4ctxqVu3UHy9RA8F2l6ZmkhUTVQR-sQhGBYnrCvGhhP-EO8fjbuTPopbmRoGC1q4eJrYFh6At4dnvaor-9EgS5pgQ1TIlQbUe191JaXCZc32qr_eea1NgcCeaIRauF0MmvcZBbbYtWNmsMZivsRVB57_GuzvMqEDbHYprCugT0gdOq4KBLdPHCMDIi_dTd99I5Kbk5PPGfZJPV2mldmDXgr6pJC1Lzo',
  teamPrincipalAvatar: 'https://lh3.googleusercontent.com/aida-public/AB6AXuAeZcbP_601O7ede0r8k5FFyChBjP3A-e_HIHg6nuVqYR2vGxYl2kFs0ECo67p8XS2HZUY4L9Z92HxexTFHOQYxgfLudWmxSfbdZCVUmv3sZHvctypnTiNfKt55-3zEZRp_TYY-H7k3sfFt6fJf7EIHPOw-3Nf8JfdXBhGoylm-ajieYbJbVxgbu-TLws-_Kt9wW4QH38I_NsYhTdZdpKgvnvefp77lYtFw1EPM0RIYh21HOpOLxDw',
  f1CommandLogo: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBkEYTY_sYt5aiDHzAVgTpN2u1T6rspquPL924qTOOyXsOa7g3O56XE_iupR26F5fM-gMWOWPAMqb7A8tg5pntKmsxo7yQnK-hc8cbh1pRGgSHvx_zRiwZjyNJ8RbKUE9cZ4wUgmNOrPubJ4qTOGAMaRfFIEAvO2Lk7ln3b2_VrvkRD2_j5qXqmEn_oPcGx8Br2JcRw1B8j6OqOYwNuN8KUD0W2ZbbpZe_jU77xF9N4jpzvrKzZ6Tw',
  f1CommandLogoRed: 'https://lh3.googleusercontent.com/aida-public/AB6AXuBgsYga4xYuPcDDagUlbpjAMMdmzc18Vl8Ixop-_QtBzfyx_pQWEJtHn6uD8udt8U78FALKD8zUMiOaEp1zPkC7pBoTK0MsmukN1i2GXWfbeg6yJp54CVvE4HSQ8Ijh2tqMXBlbCbAvtHBDrFOjFPtJ0o_vKdpTpfyJQF7FFnrlXf19eF5tDDPykzY4Y1KUwa_rHovb2IgKjstROnpYMcPR16N9_-tVrK3h6NGDyXGxFPXN0Mmo0As',
  winnerHeroPhoto: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCdaX43soRMccvWXwoIT2DNXsNTuNtkzwThxl5B-prhdydI4NH0LhxT0NrX9U37VoglMVfhWeAE0cd8MYJKuN3NIdbximJ4zt9fGzow76d4uj-RXaqykiRH-dfei3W0eDu0VD7DlsrTHZ7FzY6cctelwzKSJTJXzeHylJfq-jTYupqkhHESikcpk79FjsBj-xEPlje64GHBgnuuULErin1gQBkTXYssbiBq5DFfY-1TEX-whfgL3l4',
  driverVerstappen: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC0R9UwQGd0zlMv15KrMRYisBm28su8VU-XTHUPCFH90n4gdr5dFqKwfFlf2KbCzzm2eVL5JfQv38Ibl4CJpDhLnab7mc-sw0m1Z2dSEnp4pFECQSh-mk-218urvtBjs_iQl5ZU-q-qSvVCg47ch5bTMfy32lybEqJUTQ8rR_9oab-1Pvuc0yITrqsJbQ4GsJ1q8MqLYLleuSc2lWq0qHZ-9yjV_3pCZCvgfCnBSHNYgKqJY2NVzlQ',
  driverNorris: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCf2u1bwEYV7DrcuWTY2ZNjvXJGHga4AT3x70UdX0gW5usXeusLdHJwRr1unhIgkr3-ZaB9ZubMVTW0lyEFSPWyHhypeteujov3icx8-YCaY1Nrw3MxB3md_TvW2WSkuMbzkG7kyHjWu-yZ3QogU_IZ4wr_iWu_bFvP3iD2SaCouJfOW2ILvpY4W2DiV37yECXflHqbuHl9BcFgZma8GOsfgn4fuObKd9Vdw5T6Gp5ZY4ATZjDDR9A',
  driverLeclerc: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCXmLW94bkZH4-wKmF6cxmkUpG5-_nyQYUTgWpPe-C2LUt2pJNqRFoBIzcxgWcqIgKDypJEgWd2U-8FZOKy9r7BwzwVZzvVmrO3HUx8ydcYFlY5C4FpZIGBWbTxhcjcIyZN4Fgakbbt5PfpFoDtY0pwQtZHU3ZBaBFIrHuxFwTk31yxpsDXYgbo1y4SlABbuf2ymCamBdrHGuQkbDyAIYyb0k9eBFaqbrxWWxsnSBisJ6jDdkQNk0Q',
  flagNetherlands: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCq0qRlV-QjpkgOkNInCM8pIQu3vTrJa-ZNBF7P118XHK8hLqDq-a5n-lMq6gXGFNflCXvLKQlhhojmEPwvfNIlHf3ZJO5efCP2LYIuQCKvFegFhO_vwsjsnGzPzZYsUwakYWgUCgjmzAWUbRehRqNlYgYbarzO65PtVX8Qi3lIkT2IxqM1LmQZRh2BvjN9OfHC8mj0TV59DQ2Ti6k_bP5_sAKgy8hZchw7ARYfFZblcxT6QhwTl1E',
  flagUK: 'https://lh3.googleusercontent.com/aida-public/AB6AXuC8HURHOX9FlW1zu1JkgrlCVdYkKinvhzGGjQwoGXnoQizSPjGlvM29JW--Bw8E-XLPGron_A78A4_CQau93fTNWibGn3khrnwWyuID4FS2d-n4ftbPypQj0sk5F3XpOLwBSXmqOthPrc5VfRAHmWhQ_UkxBI7rNkrvu77e8FxH2pEAtJhaK7koo16KgEbdbLrMy02sTP71GTHYFCkuRtCPyTbeSfZSnLpNH8TqYQNWmAIcIsJdj78',
  flagMonaco: 'https://lh3.googleusercontent.com/aida-public/AB6AXuCuMJlWdv0WRQTtU5900nUuZj7fxRf4AgqgKw1kjxPVXpqGwJP4007aG_p1TZtMx4Hw4UW86sdwBqjcNOwdnhroA7KfAkhtWFeOUhE0s9IIoDj4Ac0vzSGcvz8IqnEOqclt0ynhZ33ntLZ5G4igaItun7GB3DOypgHeJ_8HHAHGFxVuN50wUh2tr6oGJxovRD8weSM0pbWBvffwvV5tsa9AtqliPeFaj6U-Vb3-TV8CwgXwU4gybUQ',
};

export const DRIVERS: Driver[] = [
  {
    id: 'verstappen',
    rank: 1,
    number: 1,
    carNumber: 1,
    firstName: 'Max',
    lastName: 'VERSTAPPEN',
    code: 'VER',
    team: 'Red Bull Racing',
    teamColor: '#00dce5', // Cyan indicator
    teamSecondaryColor: '#e3ec00',
    points: 575,
    wins: 19,
    podiums: 21,
    country: 'Netherlands',
    flagUrl: ASSETS.flagNetherlands,
    portraitUrl: ASSETS.driverVerstappen,
    fastestLaps: 9,
    poles: 12,
    worldTitles: 4,
    bio: '4-time Formula 1 World Champion dominating the turbo-hybrid ground-effect era with unmatched consistency and speed.'
  },
  {
    id: 'perez',
    rank: 2,
    number: 11,
    carNumber: 11,
    firstName: 'Sergio',
    lastName: 'PEREZ',
    code: 'PER',
    team: 'Red Bull Racing',
    teamColor: '#e3ec00', // Yellow
    points: 285,
    wins: 2,
    podiums: 8,
    country: 'Mexico',
    flagUrl: 'https://images.unsplash.com/photo-1532375810709-75b1da00537c?w=100&auto=format&fit=crop&q=60',
    portraitUrl: ASSETS.driverNorris,
    fastestLaps: 2,
    poles: 2,
    worldTitles: 0,
    bio: 'Street circuit master with elite tire management skills and multi-podium veteran.'
  },
  {
    id: 'hamilton',
    rank: 3,
    number: 44,
    carNumber: 44,
    firstName: 'Lewis',
    lastName: 'HAMILTON',
    code: 'HAM',
    team: 'Mercedes',
    teamColor: '#ffb4ab', // Error/Pink
    points: 234,
    wins: 0,
    podiums: 6,
    country: 'United Kingdom',
    flagUrl: ASSETS.flagUK,
    portraitUrl: ASSETS.driverNorris,
    fastestLaps: 4,
    poles: 1,
    worldTitles: 7,
    bio: 'Statistical leader in Formula 1 history with 103 Grand Prix victories and 7 world championships.'
  },
  {
    id: 'alonso',
    rank: 4,
    number: 14,
    carNumber: 14,
    firstName: 'Fernando',
    lastName: 'ALONSO',
    code: 'ALO',
    team: 'Aston Martin',
    teamColor: '#ff553b', // Primary container
    points: 206,
    wins: 0,
    podiums: 8,
    country: 'Spain',
    flagUrl: 'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?w=100&auto=format&fit=crop&q=60',
    portraitUrl: ASSETS.driverVerstappen,
    fastestLaps: 1,
    poles: 0,
    worldTitles: 2,
    bio: 'Two-time world champion renowned for aggressive racecraft, tactical mastery, and legendary longevity.'
  },
  {
    id: 'leclerc',
    rank: 5,
    number: 16,
    carNumber: 16,
    firstName: 'Charles',
    lastName: 'LECLERC',
    code: 'LEC',
    team: 'Ferrari',
    teamColor: '#00dce5', // Cyan
    points: 206,
    wins: 0,
    podiums: 6,
    country: 'Monaco',
    flagUrl: ASSETS.flagMonaco,
    portraitUrl: ASSETS.driverLeclerc,
    fastestLaps: 0,
    poles: 5,
    worldTitles: 0,
    bio: 'Qualifying speed sensation and Scuderia Ferrari team leader, known for high-risk, high-reward flying laps.'
  },
  {
    id: 'norris',
    rank: 6,
    number: 4,
    carNumber: 4,
    firstName: 'Lando',
    lastName: 'NORRIS',
    code: 'NOR',
    team: 'McLaren',
    teamColor: '#29dec9',
    points: 205,
    wins: 1,
    podiums: 7,
    country: 'United Kingdom',
    flagUrl: ASSETS.flagUK,
    portraitUrl: ASSETS.driverNorris,
    fastestLaps: 1,
    poles: 1,
    worldTitles: 1,
    bio: 'McLaren frontline contender with lethal pace and rapid development trajectory.'
  },
  {
    id: 'sainz',
    rank: 7,
    number: 55,
    carNumber: 55,
    firstName: 'Carlos',
    lastName: 'SAINZ',
    code: 'SAI',
    team: 'Ferrari',
    teamColor: '#ff553b',
    points: 200,
    wins: 1,
    podiums: 3,
    country: 'Spain',
    flagUrl: 'https://images.unsplash.com/photo-1555881400-74d7acaacd8b?w=100&auto=format&fit=crop&q=60',
    portraitUrl: ASSETS.driverLeclerc,
    fastestLaps: 0,
    poles: 2,
    worldTitles: 0,
    bio: 'Smooth Operator, renowned for strategic independence and precise race execution.'
  },
  {
    id: 'russell',
    rank: 8,
    number: 63,
    carNumber: 63,
    firstName: 'George',
    lastName: 'RUSSELL',
    code: 'RUS',
    team: 'Mercedes',
    teamColor: '#00dce5',
    points: 175,
    wins: 0,
    podiums: 2,
    country: 'United Kingdom',
    flagUrl: ASSETS.flagUK,
    portraitUrl: ASSETS.driverNorris,
    fastestLaps: 1,
    poles: 0,
    worldTitles: 0,
    bio: 'Mr. Saturday with precision qualifying technique and bold wheel-to-wheel overtaking.'
  }
];

export const CONSTRUCTORS: Constructor[] = [
  {
    id: 'redbull',
    rank: 1,
    name: 'Red Bull Racing',
    points: 860,
    wins: 21,
    podiums: 29,
    accentColor: '#00dce5',
    engine: 'Honda RBPT',
    drivers: ['Max Verstappen', 'Sergio Perez']
  },
  {
    id: 'mercedes',
    rank: 2,
    name: 'Mercedes',
    points: 409,
    wins: 0,
    podiums: 8,
    accentColor: '#29dec9',
    engine: 'Mercedes-AMG',
    drivers: ['Lewis Hamilton', 'George Russell']
  },
  {
    id: 'ferrari',
    rank: 3,
    name: 'Ferrari',
    points: 406,
    wins: 1,
    podiums: 9,
    accentColor: '#ff553b',
    engine: 'Ferrari 066/10',
    drivers: ['Charles Leclerc', 'Carlos Sainz']
  },
  {
    id: 'mclaren',
    rank: 4,
    name: 'McLaren',
    points: 302,
    wins: 1,
    podiums: 9,
    accentColor: '#ff8000',
    engine: 'Mercedes-AMG',
    drivers: ['Lando Norris', 'Oscar Piastri']
  },
  {
    id: 'astonmartin',
    rank: 5,
    name: 'Aston Martin',
    points: 280,
    wins: 0,
    podiums: 8,
    accentColor: '#006f62',
    engine: 'Mercedes-AMG',
    drivers: ['Fernando Alonso', 'Lance Stroll']
  },
  {
    id: 'alpine',
    rank: 6,
    name: 'Alpine',
    points: 120,
    wins: 0,
    podiums: 2,
    accentColor: '#ff87bc',
    engine: 'Renault E-Tech',
    drivers: ['Esteban Ocon', 'Pierre Gasly']
  },
  {
    id: 'williams',
    rank: 7,
    name: 'Williams',
    points: 28,
    wins: 0,
    podiums: 0,
    accentColor: '#00a0dd',
    engine: 'Mercedes-AMG',
    drivers: ['Alexander Albon', 'Logan Sargeant']
  }
];

export const FINAL_CLASSIFICATION: ClassificationRow[] = [
  {
    pos: 1,
    driver: 'VERSTAPPEN',
    driverCode: 'VER',
    team: 'Red Bull Racing',
    timeRet: '1:34:23.184',
    pts: 25,
    gap: 'LEADER',
    status: 'finished',
    tireCompound: 'HARD'
  },
  {
    pos: 2,
    driver: 'ALONSO',
    driverCode: 'ALO',
    team: 'Aston Martin',
    timeRet: '+27.921s',
    pts: 18,
    gap: '+27.921s',
    status: 'finished',
    tireCompound: 'INTER'
  },
  {
    pos: 3,
    driver: 'OCON',
    driverCode: 'OCO',
    team: 'Alpine',
    timeRet: '+36.990s',
    pts: 15,
    gap: '+36.990s',
    status: 'finished',
    tireCompound: 'INTER'
  },
  {
    pos: 4,
    driver: 'HAMILTON',
    driverCode: 'HAM',
    team: 'Mercedes',
    timeRet: '+39.062s',
    pts: 12,
    gap: '+39.062s',
    status: 'finished',
    tireCompound: 'INTER'
  },
  {
    pos: 5,
    driver: 'RUSSELL',
    driverCode: 'RUS',
    team: 'Mercedes',
    timeRet: '+56.284s',
    pts: 10,
    gap: '+56.284s',
    status: 'finished',
    tireCompound: 'INTER'
  },
  {
    pos: 6,
    driver: 'LECLERC',
    driverCode: 'LEC',
    team: 'Ferrari',
    timeRet: '+1:01.890s',
    pts: 8,
    gap: '+1:01.890s',
    status: 'finished',
    tireCompound: 'INTER'
  },
  {
    pos: 'NC',
    driver: 'STROLL',
    driverCode: 'STR',
    team: 'Aston Martin',
    timeRet: 'DNF',
    pts: 0,
    gap: 'DNF (Lap 38)',
    status: 'dnf',
    tireCompound: 'MEDIUM'
  }
];

export const INITIAL_TELEMETRY: LiveTelemetryData = {
  speed: 288,
  rpm: 11450,
  gear: 7,
  throttle: 94,
  brake: 0,
  drs: true,
  tireWear: 42,
  fuelLoad: 18.4,
  lap: 58,
  totalLaps: 78,
  bestLap: '1:14.284',
  currentLap: '1:15.012',
  topSpeed: 324,
  trackTemp: 43.8,
  airTemp: 24.5,
  sectors: {
    s1: { time: '19.412', status: 'green' },
    s2: { time: '34.021', status: 'green' },
    s3: { time: '20.851', status: 'purple' }
  }
};

export const RACE_CALENDAR: RaceEvent[] = [
  {
    id: 'monaco',
    round: 8,
    name: 'Monaco Grand Prix',
    circuit: 'Circuit de Monaco',
    country: 'Monaco',
    flagUrl: ASSETS.flagMonaco,
    date: '2024-05-26',
    status: 'completed',
    winner: 'Max Verstappen',
    winnerTeam: 'Red Bull Racing',
    winnerTime: '1:34:23.184',
    polePosition: 'Max Verstappen (1:11.365)',
    fastestLap: 'Lewis Hamilton (1:14.284)'
  },
  {
    id: 'silverstone',
    round: 12,
    name: 'British Grand Prix',
    circuit: 'Silverstone Circuit',
    country: 'United Kingdom',
    flagUrl: ASSETS.flagUK,
    date: '2024-07-07',
    status: 'completed',
    winner: 'Lewis Hamilton',
    winnerTeam: 'Mercedes',
    winnerTime: '1:22:27.059',
    polePosition: 'George Russell (1:25.819)',
    fastestLap: 'Carlos Sainz (1:28.293)'
  },
  {
    id: 'monza',
    round: 16,
    name: 'Italian Grand Prix',
    circuit: 'Autodromo Nazionale Monza',
    country: 'Italy',
    flagUrl: 'https://images.unsplash.com/photo-1523906834658-6e24ef2386f9?w=100&auto=format&fit=crop&q=60',
    date: '2024-09-01',
    status: 'completed',
    winner: 'Charles Leclerc',
    winnerTeam: 'Ferrari',
    winnerTime: '1:14:40.727',
    polePosition: 'Lando Norris (1:19.327)',
    fastestLap: 'Lando Norris (1:21.432)'
  },
  {
    id: 'spa',
    round: 14,
    name: 'Belgian Grand Prix',
    circuit: 'Circuit de Spa-Francorchamps',
    country: 'Belgium',
    flagUrl: 'https://images.unsplash.com/photo-1518684079-3c830dcef090?w=100&auto=format&fit=crop&q=60',
    date: '2024-07-28',
    status: 'completed',
    winner: 'Lewis Hamilton',
    winnerTeam: 'Mercedes',
    winnerTime: '1:19:57.971',
    polePosition: 'Charles Leclerc (1:53.754)',
    fastestLap: 'Sergio Perez (1:44.701)'
  },
  {
    id: 'lasvegas',
    round: 22,
    name: 'Las Vegas Grand Prix',
    circuit: 'Las Vegas Strip Circuit',
    country: 'United States',
    flagUrl: 'https://images.unsplash.com/photo-1508433957232-3107f5fd5995?w=100&auto=format&fit=crop&q=60',
    date: '2024-11-23',
    status: 'upcoming'
  }
];
