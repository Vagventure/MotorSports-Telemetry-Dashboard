import bcrypt from 'bcrypt';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool } from '../lib/db.js';
import { startSession, endSession, requireLogin } from '../lib/session.js';

const router = Router();

// Replies about accounts must never be saved by the browser or a cache.
router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

/* ---------- Rules ----------
   The browser form checks these too, but that is only for convenience: anyone can skip the form and call
   this route directly, so the server must check everything again. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt silently ignores everything after 72 bytes, so longer passwords are refused
const SALT_ROUNDS = 12; // how much work one hash takes: each +1 doubles it (12 is about a quarter of a second)

// At most 10 sign-up attempts per visitor per 15 minutes, so nobody can fill the database with fake accounts.
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many sign-up attempts, please try again later.' },
});

// Looks at what the visitor sent. Returns the cleaned values, or one message per broken field.
function readRegistration(body) {
  const errors = {};
  const rawEmail = typeof body?.email === 'string' ? body.email : '';
  const password = typeof body?.password === 'string' ? body.password : '';

  // Emails are stored in lower case, so Ann@x.com and ann@x.com cannot become two accounts.
  const email = rawEmail.trim().toLowerCase();

  if (!email) errors.email = 'Enter your email address.';
  else if (email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) errors.email = 'That does not look like an email address.';

  if (!password) errors.password = 'Enter your password.';
  else if (password.length < MIN_PASSWORD_LENGTH) errors.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  else if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) errors.password = 'That password is too long.';

  return Object.keys(errors).length > 0 ? { errors } : { email, password };
}

/* ---------- POST /api/auth/register ----------
   Body (JSON): { "email": "...", "password": "..." }
   201 = account created, 400 = something is wrong with the input, 409 = that email already has an account. */
router.post('/register', registerLimiter, async (req, res, next) => {
  const { email, password, errors } = readRegistration(req.body);
  if (errors) return res.status(400).json({ errors });

  try {
    // One-way scrambling: the database never sees the real password, and nobody can turn the hash back into it.
    // bcrypt adds a random "salt" itself and stores it inside the hash, so two people with the same password get different hashes.
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    // $1 and $2 are placeholders: pg sends the values separately from the SQL, so nothing typed by a visitor
    // can ever be read as SQL (this is what stops "SQL injection").
    const { rows } = await pool.query(
      'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at',
      [email, passwordHash]
    );

    // Send back the new user, but never the hash.
    res.status(201).json({ user: rows[0] });
  } catch (err) {
    // 23505 is PostgreSQL's code for "unique rule broken": the UNIQUE on users.email caught a repeat email.
    if (err.code === '23505') return res.status(409).json({ errors: { email: 'That email is already registered.' } });
    next(err); // anything else goes to the error handler in server.js (logged there, hidden from the visitor)
  }
});

/* ---------- POST /api/auth/login ----------
   Body (JSON): { "email": "...", "password": "..." }
   200 = logged in (the token cookie is set), 400 = missing fields, 401 = wrong email or password. */

// Failed guesses are limited harder than sign-ups: 10 wrong tries per 15 minutes per visitor.
// skipSuccessfulRequests: a correct login does not use up the allowance.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many failed attempts, please try again later.' },
});

// A real bcrypt hash of a password nobody has. When the email is unknown we still compare against it,
// so "unknown email" and "wrong password" take the same time and give the same answer (an attacker learns nothing).
const DUMMY_HASH = bcrypt.hashSync('no-account-has-this-password', SALT_ROUNDS);

router.post('/login', loginLimiter, async (req, res, next) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ error: 'Enter your email and password.' });

  try {
    const { rows } = await pool.query('SELECT id, email, password_hash FROM users WHERE email = $1', [email]);
    const user = rows[0];

    // bcrypt.compare hashes the typed password with the salt stored inside the saved hash and checks they match.
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok) return res.status(401).json({ error: 'Wrong email or password.' });

    const expiresIn = startSession(res, user);
    res.json({ user: { id: user.id, email: user.email }, expiresIn }); // expiresIn: seconds until this login ends
  } catch (err) {
    next(err);
  }
});

/* ---------- POST /api/auth/logout ----------
   Removes the cookie. */
router.post('/logout', (req, res) => {
  endSession(res);
  res.json({ ok: true });
});

/* ---------- GET /api/auth/me ----------
   "Who am I?" The page asks this when it opens, to find out whether the browser is still logged in.
   200 = { user }, 401 = not logged in. */
router.get('/me', requireLogin, async (req, res, next) => {
  try {
    const { rows } = await pool.query('SELECT id, email FROM users WHERE id = $1', [req.userId]);
    if (!rows[0]) {
      endSession(res); // the account was deleted after the token was made
      return res.status(401).json({ error: 'Not logged in.' });
    }
    res.json({ user: rows[0], expiresIn: req.secondsLeft });
  } catch (err) {
    next(err);
  }
});

export default router;
