import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
 * Sends one file from server/data, or a clean JSON 404 if it does not exist.
 * `relPath` is built from values that already passed validation, so it can never point outside the data folder.
 */
export function sendDataFile(res, next, relPath, { maxAge, notFound }) {
  res.set('Cache-Control', `private, max-age=${maxAge}`);
  res.sendFile(relPath, { root: DATA_ROOT, dotfiles: 'deny', cacheControl: false }, (err) => {
    if (!err || res.headersSent) return; // sent fine, or the browser gave up halfway
    if (err.code === 'ENOENT' || err.status === 404) {
      res.set('Cache-Control', 'no-store'); // never remember a "not found"
      res.status(404).json({ error: notFound });
      return;
    }
    next(err);
  });
}
