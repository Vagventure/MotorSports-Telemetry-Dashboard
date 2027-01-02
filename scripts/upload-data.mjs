/* Copies the JSON files in server/data into the online database (the data_files table).

   Run it with:  npm run data:upload
   It needs ONLINE_DATABASE_URL in .env: the connection string from Neon.

   - The files on this computer are only read. Nothing here changes or deletes them.
   - Replays are skipped: they are far too big for the free database. Rider photos are not JSON, so they are skipped too.
   - Safe to run again after new races: new files are added, changed files are replaced, the rest is left alone. */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const ROOT = path.join(import.meta.dirname, '..');
const DATA = path.join(ROOT, 'server', 'data');
const BATCH = 50; // files sent in one go

if (!process.env.ONLINE_DATABASE_URL) {
  console.error('ONLINE_DATABASE_URL is missing. Add the Neon connection string to .env first.');
  process.exit(1);
}

// 1. Find the files: every .json that is not inside a "replay" folder
const names = fs
  .readdirSync(DATA, { recursive: true })
  .map((name) => name.split(path.sep).join('/')) // Windows writes \, we always store /
  .filter((name) => name.endsWith('.json') && !name.split('/').includes('replay'))
  .sort();

// 2. Read them all first, so a broken file stops us before anything is sent
const files = names.map((name) => {
  const content = fs.readFileSync(path.join(DATA, name), 'utf8');
  try {
    JSON.parse(content);
  } catch (err) {
    throw new Error(`${name} is not valid JSON: ${err.message}`);
  }
  return { name, content };
});

const db = new pg.Client({ connectionString: process.env.ONLINE_DATABASE_URL });
await db.connect();
try {
  // 3. Make the table if it is not there yet
  await db.query(fs.readFileSync(path.join(ROOT, 'server', 'db', '004_data_files.sql'), 'utf8'));

  // 4. Send the files. BEGIN ... COMMIT means all or nothing: if it stops halfway, the database stays as it was.
  await db.query('BEGIN');
  let changed = 0;
  for (let i = 0; i < files.length; i += BATCH) {
    const batch = files.slice(i, i + BATCH);
    const result = await db.query(
      `INSERT INTO data_files (name, content)
       SELECT * FROM unnest($1::text[], $2::json[])
       ON CONFLICT (name) DO UPDATE SET content = EXCLUDED.content, updated_at = now()
         WHERE data_files.content::text <> EXCLUDED.content::text`, // already the same: skip it
      [batch.map((f) => f.name), batch.map((f) => f.content)]
    );
    changed += result.rowCount;
    console.log(`${Math.min(i + BATCH, files.length)} of ${files.length} files checked`);
  }
  await db.query('COMMIT');

  const { rows } = await db.query('SELECT count(*)::int AS files FROM data_files');
  console.log(`Done: ${changed} added or updated, ${files.length - changed} already up to date. The database now holds ${rows[0].files} files.`);
} catch (err) {
  await db.query('ROLLBACK').catch(() => {});
  throw err;
} finally {
  await db.end();
}
