import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { pool } from '../lib/db.js';
import { startSession, endSession, requireLogin } from '../lib/session.js';
import { sendPasswordResetEmail } from '../lib/mailer.js';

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
    const { rows } = await pool.query('SELECT id, email, password_hash, avatar_url AS "avatarUrl" FROM users WHERE email = $1', [email]);
    const user = rows[0];

    // bcrypt.compare hashes the typed password with the salt stored inside the saved hash and checks they match.
    // A Google-only account has no password_hash (it is NULL), so it compares against the dummy and can never match.
    const ok = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);
    if (!user || !user.password_hash || !ok) return res.status(401).json({ error: 'Wrong email or password.' });

    const expiresIn = startSession(res, user);
    res.json({ user: { id: user.id, email: user.email, avatarUrl: user.avatarUrl }, expiresIn }); // expiresIn: seconds until this login ends
  } catch (err) {
    next(err);
  }
});

/* ---------- Sign in with Google ----------
   The browser shows Google's own button. After the person picks an account, Google hands the page an "ID token":
   a note signed by Google that says who they are (email, name, photo) and which app it was made for.
   The page sends that note here. We never see a Google password. */
const { GOOGLE_CLIENT_ID } = process.env;
const googleClient = new OAuth2Client(); // only used to check Google's signature; it needs no secret

// GET /api/auth/google/config: tells the page whether Google sign-in is set up, and the (public) client id to use.
// The client id is not a secret, it is printed in the page of every site that uses Google sign-in.
router.get('/google/config', (req, res) => {
  if (!GOOGLE_CLIENT_ID) return res.status(404).json({ error: 'Google sign-in is not set up.' });
  res.json({ clientId: GOOGLE_CLIENT_ID });
});

// POST /api/auth/google   Body (JSON): { "idToken": "..." }
router.post('/google', loginLimiter, async (req, res, next) => {
  if (!GOOGLE_CLIENT_ID) return res.status(503).json({ error: 'Google sign-in is not set up.' });
  const idToken = typeof req.body?.idToken === 'string' ? req.body.idToken : '';
  if (!idToken) return res.status(400).json({ error: 'Missing Google token.' });

  let google;
  try {
    // Checks Google's signature, that the token has not expired, and that it was made for OUR client id.
    // (Without the audience check, a token Google made for some other website would work here too.)
    const ticket = await googleClient.verifyIdToken({ idToken, audience: GOOGLE_CLIENT_ID });
    google = ticket.getPayload();
  } catch {
    return res.status(401).json({ error: 'Google sign-in failed. Please try again.' });
  }

  // Google must vouch that the person really owns this email. Otherwise anyone could claim someone else's address
  // and be joined to their password account.
  if (!google?.email || google.email_verified !== true) {
    return res.status(401).json({ error: 'Your Google email is not verified.' });
  }
  const email = google.email.trim().toLowerCase();
  const googleId = google.sub; // Google's permanent id for this person (the email can change, this cannot)
  const picture = google.picture ?? null;

  try {
    // 1. Someone who has signed in with this Google account before?
    let { rows } = await pool.query(
      'UPDATE users SET avatar_url = $2 WHERE google_id = $1 RETURNING id, email, avatar_url AS "avatarUrl"',
      [googleId, picture]
    );

    // 2. No. Then create the user, or, if this email already has a password account, join the Google account to it.
    //    ON CONFLICT handles both in one statement. "WHERE users.google_id IS NULL" refuses to take over an account
    //    that is already joined to a DIFFERENT Google account (then no row comes back and we answer 409).
    if (rows.length === 0) {
      ({ rows } = await pool.query(
        `INSERT INTO users (email, google_id, avatar_url) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO UPDATE SET google_id = EXCLUDED.google_id, avatar_url = EXCLUDED.avatar_url
           WHERE users.google_id IS NULL
         RETURNING id, email, avatar_url AS "avatarUrl"`,
        [email, googleId, picture]
      ));
    }
    if (rows.length === 0) {
      return res.status(409).json({ error: 'That email is already linked to a different Google account.' });
    }

    const user = rows[0];
    const expiresIn = startSession(res, user); // from here on it is the same login cookie as a password login
    res.json({ user, expiresIn });
  } catch (err) {
    next(err);
  }
});

/* ---------- Forgot password ----------
   1. POST /api/auth/forgot-password  { email }   -> emails a one-time link (if the account exists)
   2. POST /api/auth/reset-password   { token, password }   -> sets the new password */

const RESET_MINUTES = 30;
// Where the link in the email points: the page of the website, not the API.
const APP_URL = process.env.APP_URL?.startsWith('http') ? process.env.APP_URL.replace(/\/$/, '') : 'http://localhost:3000';

// The token itself is only ever in the email. The database holds a one-way fingerprint of it (SHA-256), so a leaked
// table cannot be turned back into working links. (Plain SHA-256 is fine here, unlike for passwords: the token is 32
// random bytes, so there is nothing to guess.)
const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

// 5 requests per 15 minutes per visitor, so nobody can use us to flood an inbox.
const forgotLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests, please try again later.' },
});
const resetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many attempts, please try again later.' },
});

router.post('/forgot-password', forgotLimiter, async (req, res, next) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!email || email.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ error: 'Enter a valid email address.' });
  }

  try {
    const { rows } = await pool.query('SELECT id FROM users WHERE email = $1', [email]);

    if (rows[0]) {
      const userId = rows[0].id;
      const token = crypto.randomBytes(32).toString('hex'); // 64 random characters, made by the operating system's secure generator

      // A new request cancels any older link that was not used yet.
      await pool.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
      await pool.query(
        `INSERT INTO password_resets (user_id, token_hash, expires_at)
         VALUES ($1, $2, now() + make_interval(mins => $3))`,
        [userId, hashToken(token), RESET_MINUTES]
      );

      // NOT awaited: sending takes a while, and waiting would make "this email exists" answer slower than "it does not",
      // which would give the secret away through timing.
      sendPasswordResetEmail(email, `${APP_URL}/reset-password?token=${token}`, RESET_MINUTES);
    }

    // The same answer whether or not the account exists, so this form cannot be used to find out who is registered.
    res.json({ ok: true, message: 'If that email has an account, we have sent a link to reset the password.' });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', resetLimiter, async (req, res, next) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!/^[0-9a-f]{64}$/.test(token)) return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
  if (password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ errors: { password: `Use at least ${MIN_PASSWORD_LENGTH} characters.` } });
  }
  if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
    return res.status(400).json({ errors: { password: 'That password is too long.' } });
  }

  const client = await pool.connect();
  try {
    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);

    await client.query('BEGIN'); // all or nothing: the token is only used up if the password really changed
    // Claim the token in ONE statement: it must exist, be unused and not expired. Because "mark as used" and "check
    // that it is unused" happen together, two people clicking the same link at the same moment cannot both succeed.
    const claimed = await client.query(
      `UPDATE password_resets SET used_at = now()
       WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
       RETURNING user_id`,
      [hashToken(token)]
    );
    if (claimed.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'This reset link is invalid or has expired.' });
    }
    const userId = claimed.rows[0].user_id;

    await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, passwordHash]);
    // Any other open links for this user die with it.
    await client.query('UPDATE password_resets SET used_at = now() WHERE user_id = $1 AND used_at IS NULL', [userId]);
    await client.query('COMMIT');

    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    next(err);
  } finally {
    client.release();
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
    const { rows } = await pool.query('SELECT id, email, avatar_url AS "avatarUrl" FROM users WHERE id = $1', [req.userId]);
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
