import './env.js';
import { after } from 'node:test';
import bcrypt from 'bcrypt';
import { pool } from '../lib/db.js';

export { pool };
export { default as app } from '../app.js';

export const PASSWORD = 'correct-horse-1';

// Puts a user straight into the test database. (Not through /register, which allows only 10 sign-ups per 15 minutes.)
// The low "4" makes the hash quick to compute; the app uses 12.
export async function addUser(email, { password = PASSWORD, googleId = null } = {}) {
  const hash = password && (await bcrypt.hash(password, 4));
  const { rows } = await pool.query('INSERT INTO users (email, password_hash, google_id) VALUES ($1, $2, $3) RETURNING *', [email, hash, googleId]);
  return rows[0];
}

export async function findUser(email) {
  const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
  return rows[0];
}

after(() => pool.end()); // close the database connections, or the test run would never finish
