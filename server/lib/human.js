import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';

/* The "are you human?" check, done by Cloudflare Turnstile.
   1. The page shows Cloudflare's box. When the visitor passes, Cloudflare gives the page a one-time token.
   2. The page sends the token to us, and we ask Cloudflare whether it is real (a bot could send us anything).
   3. If it is, the browser gets a signed "human" cookie. Without that cookie the API answers nothing.

   It is only switched on when both keys are set, so on your own computer and in the tests it stays out of the way. */

const { TURNSTILE_SITE_KEY, TURNSTILE_SECRET_KEY, JWT_SECRET, NODE_ENV } = process.env;

export const isEnabled = Boolean(TURNSTILE_SITE_KEY && TURNSTILE_SECRET_KEY);
export const siteKey = TURNSTILE_SITE_KEY; // public: it is printed in the page

const COOKIE_NAME = 'human';
export const HUMAN_SECONDS = 24 * 60 * 60; // ask again after a day

// Signed with a different key than the login cookie. Otherwise someone could rename this cookie to "token" and be
// treated as logged in.
const SIGNING_KEY = crypto.createHmac('sha256', JWT_SECRET).update('human-check').digest();

// Asks Cloudflare whether this token is real. true / false, or an error if Cloudflare cannot be reached.
export async function checkToken(token) {
  const reply = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ secret: TURNSTILE_SECRET_KEY, response: token }),
    signal: AbortSignal.timeout(10_000),
  });
  const result = await reply.json();
  // These two mean OUR secret key is wrong, not that the visitor is a bot. Say so in the log.
  const codes = result['error-codes'] ?? [];
  if (codes.includes('invalid-input-secret') || codes.includes('missing-input-secret')) {
    throw new Error('Cloudflare does not accept TURNSTILE_SECRET_KEY');
  }
  return result.success === true;
}

export function setHumanCookie(res) {
  res.cookie(COOKIE_NAME, jwt.sign({}, SIGNING_KEY, { expiresIn: HUMAN_SECONDS }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: NODE_ENV === 'production',
    path: '/',
    maxAge: HUMAN_SECONDS * 1000,
  });
}

export function hasPassed(req) {
  try {
    jwt.verify(req.cookies?.[COOKIE_NAME], SIGNING_KEY);
    return true;
  } catch {
    return false; // no cookie, a fake one, or older than a day
  }
}

// Middleware: stops every request that comes without the cookie.
export function requireHuman(req, res, next) {
  if (!isEnabled || hasPassed(req)) return next();
  res.set('Cache-Control', 'no-store');
  res.status(403).json({ error: 'Please refresh the page and pass the human check.', code: 'human_check' });
}
