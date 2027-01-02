export type NavigationTab = 'standings' | 'live' | 'drivers' | 'results' | 'analysis' | 'weather' | 'history';

export interface Driver {
  id: string;
  rank: number;
  number: number;
  firstName: string;
  lastName: string;
  code: string;
  team: string;
  teamColor: string;
  teamSecondaryColor?: string;
  points: number;
  wins: number;
  podiums: number;
  country: string;
  flagUrl: string;
  portraitUrl: string;
  carNumber: number;
  fastestLaps?: number;
  poles?: number;
  worldTitles?: number;
  bio?: string;
}

export interface Constructor {
  id: string;
  rank: number;
  name: string;
  points: number;
  wins: number;
  podiums: number;
  accentColor: string;
  engine: string;
  drivers: string[];
}

export interface ClassificationRow {
  pos: number | 'NC';
  driver: string;
  driverCode: string;
  team: string;
  timeRet: string;
  pts: number;
  gap?: string;
  status?: 'finished' | 'dnf' | 'lap';
  tireCompound?: 'SOFT' | 'MEDIUM' | 'HARD' | 'INTER' | 'WET';
}

export interface LiveTelemetryData {
  speed: number;
  rpm: number;
  gear: number;
  throttle: number;
  brake: number;
  drs: boolean;
  tireWear: number;
  fuelLoad: number;
  lap: number;
  totalLaps: number;
  bestLap: string;
  currentLap: string;
  topSpeed: number;
  trackTemp: number;
  airTemp: number;
  sectors: {
    s1: { time: string; status: 'purple' | 'green' | 'yellow' };
    s2: { time: string; status: 'purple' | 'green' | 'yellow' };
    s3: { time: string; status: 'purple' | 'green' | 'yellow' };
  };
}

export interface RaceEvent {
  id: string;
  round: number;
  name: string;
  circuit: string;
  country: string;
  flagUrl: string;
  date: string;
  status: 'completed' | 'live' | 'upcoming';
  winner?: string;
  winnerTeam?: string;
  winnerTime?: string;
  polePosition?: string;
  fastestLap?: string;
}

export type ThemeMode = 'dark' | 'light';

/* ------------------------------------------------------------------ */
/* Championship standings, shared by every sport                       */
/* ------------------------------------------------------------------ */
/* Each sport's standings file has its own layout (see server/data/f1 and   */
/* server/data/motogp); its data module turns it into this one shape, so a  */
/* standings page can show any sport the same way.                    */

/** One driver (F1) or rider (MotoGP) in the championship. */
export interface StandingsDriver {
  pos: number;
  number: number;
  /** Three-letter code where the series has one (F1). */
  code?: string;
  firstName: string;
  lastName: string;
  name: string;
  /** Country code where the source provides one (MotoGP: ISO 2-letter). */
  country?: string;
  team: string;
  /** The manufacturer, where it differs from the team (MotoGP: Ducati, Aprilia, ...).
   *  Not called "constructor": every JavaScript object already has a property by that name. */
  manufacturer?: string;
  teamColor?: string | null;
  /** Text colour that reads on teamColor (MotoGP gives one per team; F1 uses white). */
  teamTextColor?: string | null;
  headshot?: string | null;
  points: number;
  wins: number;
  podiums: number;
  /** F1: Grands Prix entered this season. */
  races?: number;
  /** F1: took part in the latest race (the current line-up). */
  inLatestRace?: boolean;
}

/** One team or constructor in a championship. */
export interface StandingsTeam {
  pos: number;
  name: string;
  color?: string | null;
  textColor?: string | null;
  points: number;
  wins?: number;
  podiums?: number;
  drivers?: string[];
}

export interface ChampionshipStandings {
  sport: 'f1' | 'motogp' | 'formulae' | 'gt3';
  /** The season: a year, or Formula E's season number (12 = 2025-26). */
  year: number;
  /** How to print the season, where it is not just the year (Formula E: "2025-26"). */
  seasonLabel?: string;
  /** "Singapore Grand Prix (round 17)": the last race counted. */
  afterEvent: string;
  drivers: StandingsDriver[];
  constructors: StandingsTeam[];
  /** MotoGP also has a separate teams' championship. */
  teams?: StandingsTeam[];
  /** GT3: class championships (Gold, Silver, Bronze Cup), each with drivers' and teams' tables. */
  classes?: { key: string; label: string; drivers: StandingsDriver[]; constructors: StandingsTeam[] }[];
}

/* ------------------------------------------------------------------ */
/* One race's results, shared by every sport                            */
/* ------------------------------------------------------------------ */
/* The calendar's results pop-up shows this shape; each sport's data module
 * converts its own results file into it. */

export interface RaceResultRow {
  /** null when not classified (DNF, DSQ, DNS). */
  pos: number | null;
  /** What to print in the position column: "1", "NC", "DSQ", "DNS". */
  posText: string;
  number: number | null;
  name: string;
  /** ISO 2-letter country code, where the source has one. */
  country?: string | null;
  team: string;
  /** Manufacturer, where it differs from the team (MotoGP). */
  manufacturer?: string;
  teamColor?: string | null;
  teamTextColor?: string | null;
  /** Winner's race time, a gap ("+4.260"), "+1 Lap", or "DNF" / "DSQ" / "DNS". */
  timeOrGap: string;
  /** GT3: the car's class (Pro Cup, Gold Cup, ...). */
  category?: string;
  /** Formula E: starting grid position, and the driver's three-letter code. */
  grid?: number | null;
  code?: string | null;
  /** GT3: the car's best lap in the race. */
  bestLap?: string | null;
  points: number;
  finished: boolean;
}

/** Weather at a venue over a time window, from a weather model (not a track reading; no track temperature). */
export interface VenueWeather {
  /** What the window covers, e.g. "Race 1, 11:15 local, 1 h" or "Race day, 10:00-22:00 local". */
  window: string;
  airC: number;
  airMinC: number;
  airMaxC: number;
  humidityPct: number;
  windKph: number;
  windMaxKph: number;
  cloudPct: number;
  rainMm: number;
  wetHours: number;
  hours: number;
  wet: boolean;
  /** "clear", "partly cloudy", "rain", ... (the worst of the window). */
  summary: string;
  /** The window is the whole race day, because the race start time is not published (Formula E). */
  raceDay?: boolean;
  source: string;
}

export interface RaceResultView {
  round: number;
  name: string;
  circuit: string;
  /** ISO 2-letter code for the flag. */
  country?: string | null;
  countryName?: string;
  dateStart?: string | null;
  dateEnd?: string | null;
  race: RaceResultRow[];
  /** Empty when the weekend had no sprint. */
  sprint: RaceResultRow[];
  /** Names of the two sessions when they are not "Race" and "Sprint" (GT3 Sprint Cup: "Race 1", "Race 2"). */
  sessionLabels?: [string, string];
  /** A line under the title, e.g. "Endurance Cup". */
  note?: string | null;
  /** Formula E and GT3: weather at the venue during each race (Open-Meteo / ERA5; series_weather.py). */
  conditions?: { race: VenueWeather | null; sprint: VenueWeather | null };
  pole: { name: string; time: string | null } | null;
  fastestLap: { name: string; time: string | null } | null;
}
