import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// The folder that holds all the data files (server/data).
export const DATA_ROOT = path.join(__dirname, '..', 'data');

// How long (in seconds) a browser may reuse a file without asking the server again.
// "private" means only the user's own browser may keep it, never a shared cache, which matters once login exists.
export const CACHE = {
  stable: 60 * 60, // finished races never change: 1 hour
  fresh: 60, // standings and calendars change after every race: 1 minute
};

/**
 * Looks a JSON file up in the data_files table and returns its text, or null if it is not there.
 * The online server has no server/data folder, so this is where its data comes from (see server/db/004_data_files.sql).
 */
export async function readFromDatabase(relPath) {
  if (!relPath.endsWith('.json')) return null; // photos are not in the database
  try {
    const { rows } = await pool.query('SELECT content::text AS text FROM data_files WHERE name = $1', [relPath]);
    return rows[0]?.text ?? null;
  } catch (err) {
    if (err.code === '42P01') return null; // "no such table": this database has no uploaded data
    throw err;
  }
}

/**
 * Sends one file from server/data. If the folder does not have it, tries the database, and if that
 * does not have it either, answers with a clean JSON 404.
 * `relPath` is built from values that already passed validation, so it can never point outside the data folder.
 */
export function sendDataFile(res, next, relPath, { maxAge, notFound }) {
  res.set('Cache-Control', `private, max-age=${maxAge}`);
  res.sendFile(relPath, { root: DATA_ROOT, dotfiles: 'deny', cacheControl: false }, async (err) => {
    if (!err || res.headersSent) return; // sent fine, or the browser gave up halfway
    if (err.code !== 'ENOENT' && err.status !== 404) return next(err);
    try {
      const text = await readFromDatabase(relPath);
      if (text !== null) return res.type('json').send(text);
      res.set('Cache-Control', 'no-store'); // never remember a "not found"
      res.status(404).json({ error: notFound });
    } catch (dbError) {
      res.set('Cache-Control', 'no-store');
      next(dbError);
    }
  });
}
