import fs from 'node:fs/promises';
import path from 'node:path';
import { Router } from 'express';
import { CACHE, DATA_ROOT, readFromDatabase, sendDataFile } from '../lib/sendDataFile.js';

const router = Router();

/* ---------- 1. Validation ----------
   Every :placeholder in a URL below is checked here before any route runs.
   A bad value stops with "400 Bad Request" and a plain message. */
const RULES = {
  year: [/^20\d{2}$/, 'year must be four digits, like 2025'],
  round: [/^[1-9]\d?$/, 'round must be a number from 1 to 99'],
  season: [/^\d{1,4}$/, 'season must be a number'],
  sport: [/^(gt3|formulae)$/, 'sport must be gt3 or formulae'],
  driver: [/^\d{1,3}$/, 'driver must be a car number, like 44'],
  file: [/^[a-z0-9-]+\.webp$/i, 'file must be a rider photo name, like 93-marquez.webp'],
};
for (const [name, [pattern, message]] of Object.entries(RULES)) {
  router.param(name, (req, res, next, value) => (pattern.test(value) ? next() : res.status(400).json({ error: message })));
}

/* ---------- 2. Routes ----------
   The URL is the public face; the file location is a private detail that can change later
   (a different folder, or a database) without the website noticing. */
function serve(url, toFile, maxAge, what) {
  router.get(url, (req, res, next) => {
    sendDataFile(res, next, toFile(req.params), { maxAge, notFound: `No ${what} found` });
  });
}

// One race (the {year}_R{round} files)
serve('/races/:year/:round', (p) => `races/${p.year}_R${p.round}.json`, CACHE.stable, 'race result');
serve('/races/:year/:round/predictions', (p) => `predictions/${p.year}_R${p.round}.json`, CACHE.stable, 'lap predictions');
serve('/races/:year/:round/podium', (p) => `podium/${p.year}_R${p.round}.json`, CACHE.stable, 'podium prediction');
serve('/races/:year/:round/finish', (p) => `finish/${p.year}_R${p.round}.json`, CACHE.stable, 'finish prediction');

// The replay pack of one race: a meta file plus one positions file and one telemetry file per car
serve('/races/:year/:round/replay/meta', (p) => `replay/${p.year}_R${p.round}/meta.json`, CACHE.stable, 'replay');
serve('/races/:year/:round/replay/positions/:driver', (p) => `replay/${p.year}_R${p.round}/pos_${p.driver}.json`, CACHE.stable, 'car positions');
serve('/races/:year/:round/replay/telemetry/:driver', (p) => `replay/${p.year}_R${p.round}/car_${p.driver}.json`, CACHE.stable, 'car telemetry');

// F1 season files
serve('/f1/calendar/:year', (p) => `f1/calendar_${p.year}.json`, CACHE.fresh, 'F1 calendar');
serve('/f1/standings/:year', (p) => `f1/standings_${p.year}.json`, CACHE.fresh, 'F1 standings');

// MotoGP
serve('/motogp/calendar/:year', (p) => `motogp/calendar_${p.year}.json`, CACHE.fresh, 'MotoGP calendar');
serve('/motogp/standings/:year', (p) => `motogp/standings_${p.year}.json`, CACHE.fresh, 'MotoGP standings');
serve('/motogp/results/:year/:round', (p) => `motogp/results/${p.year}_R${p.round}.json`, CACHE.stable, 'MotoGP result');
serve('/motogp/replay/:year/:round', (p) => `motogp/replay/${p.year}_R${p.round}.json`, CACHE.stable, 'MotoGP replay');
serve('/motogp/riders/:year/:file', (p) => `motogp/riders/${p.year}/${p.file}`, CACHE.stable, 'rider photo');

// Formula E and GT3 share one layout, so one set of routes covers both
serve('/series/:sport/calendar/:season', (p) => `${p.sport}/calendar_${p.season}.json`, CACHE.fresh, 'calendar');
serve('/series/:sport/standings/:season', (p) => `${p.sport}/standings_${p.season}.json`, CACHE.fresh, 'standings');
serve('/series/:sport/results/:season/:round', (p) => `${p.sport}/results/${p.season}_R${p.round}.json`, CACHE.stable, 'result');

/* ---------- 3. A route that changes what it sends ----------
   The riders file stores photo paths like "/motogp/riders/2025/93-marquez.webp" (a folder location).
   The server turns them into real URLs ("/api/motogp/riders/2025/93-marquez.webp"), so React never
   needs to know where photos are kept.
   The online server has no photos, so there "photo" becomes null and the page shows the rider's initials. */
router.get('/motogp/riders/:year', async (req, res, next) => {
  try {
    const name = `motogp/riders_${req.params.year}.json`;
    // The folder first, then the database (the same order as sendDataFile)
    let hasPhotos = true;
    const text = await fs.readFile(path.join(DATA_ROOT, name), 'utf8').catch(async (err) => {
      const stored = err.code === 'ENOENT' ? await readFromDatabase(name) : null;
      if (stored === null) throw err;
      hasPhotos = false;
      return stored;
    });
    const lineup = JSON.parse(text);
    const withUrl = (rider) =>
      rider.photo?.startsWith('/motogp/riders/') ? { ...rider, photo: hasPhotos ? `/api${rider.photo}` : null } : rider;
    res.set('Cache-Control', `private, max-age=${CACHE.fresh}`);
    res.json({ ...lineup, grid: (lineup.grid ?? []).map(withUrl), others: (lineup.others ?? []).map(withUrl) });
  } catch (err) {
    if (err.code === 'ENOENT') {
      res.set('Cache-Control', 'no-store');
      res.status(404).json({ error: 'No MotoGP riders found' });
    } else {
      next(err);
    }
  }
});

export default router;
