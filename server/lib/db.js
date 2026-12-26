import pg from 'pg';

/**
 * The connection to PostgreSQL.
 *
 * DATABASE_URL (in the .env file) holds everything needed to log in, in one line:
 *     postgresql://USER:PASSWORD@HOST:PORT/DATABASE
 *     postgresql://postgres:secret@localhost:5432/postgres
 * server.js loads .env before it imports this file, so process.env.DATABASE_URL is already filled in here.
 */
const { DATABASE_URL } = process.env;

export const isConfigured = Boolean(DATABASE_URL);

// A pool keeps a few connections open and lends them out. Logging in to the database is slow,
// so a route borrows a ready connection, runs its query, and gives it back.
export const pool = new pg.Pool({
  connectionString: DATABASE_URL,
  max: 10, // never more than 10 connections at once
});

// If the database restarts while a connection sits idle, report it instead of crashing the server.
pool.on('error', (err) => {
  console.error('Database connection error:', err.message);
});

// The simplest possible question to ask: which database am I talking to? Fails if the login or address is wrong.
export async function checkDatabase() {
  if (!isConfigured) throw new Error('DATABASE_URL is not set in .env');
  const { rows } = await pool.query('SELECT current_database() AS database, version() AS version');
  return rows[0];
}
