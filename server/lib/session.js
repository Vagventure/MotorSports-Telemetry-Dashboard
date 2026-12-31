import jwt from 'jsonwebtoken';

/* Login "memory" for the server.
   After a correct password we give the browser a small signed note (a token, "JWT") that says who they are.
   The browser sends it back automatically with every request, so the server knows the person without asking for the password again.
   It is signed with JWT_SECRET: nobody can change the note or make a fake one without that secret. */

const { JWT_SECRET, NODE_ENV } = process.env;
if (!JWT_SECRET) throw new Error('JWT_SECRET is not set in .env (see .env.example)');

const COOKIE_NAME = 'token';

// How long one login lasts, in seconds. The cookie and the token both use this, so they run out together.
// Seven days. (For testing, temporarily set it to 60 and log in again: the page logs itself out after a minute.)
const SESSION_SECONDS = 7 * 24 * 60 * 60;

const cookieOptions = {
  httpOnly: true, // JavaScript in the page cannot read the cookie, so a script injected into the site cannot steal it
  sameSite: 'lax', // the browser does not attach it to requests that start on other websites (blocks most CSRF)
  secure: NODE_ENV === 'production', // HTTPS only once the site is deployed (localhost has no HTTPS)
  path: '/',
};

// Signs a token holding only the user's id, and puts it in a cookie on the reply.
// Returns how many seconds the login lasts, so the reply can tell the browser when to log itself out.
export function startSession(res, user) {
  const token = jwt.sign({ sub: String(user.id) }, JWT_SECRET, { expiresIn: SESSION_SECONDS });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: SESSION_SECONDS * 1000 });
  return SESSION_SECONDS;
}

export function endSession(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions);
}

// Middleware: lets the request through only if it carries a valid token. Sets req.userId and
// req.secondsLeft (how long this login still has to run).
// Later this can also sit in front of the data routes.
export function requireLogin(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Not logged in.' });
  try {
    const payload = jwt.verify(token, JWT_SECRET); // throws if the token was changed, is fake or has expired
    req.userId = Number(payload.sub);
    req.secondsLeft = Math.max(0, payload.exp - Math.floor(Date.now() / 1000)); // "exp" is the expiry time inside the token
    next();
  } catch (err) {
    endSession(res); // throw the bad cookie away
    // An old token gets its own message so the page can say "your session expired" instead of a plain "not logged in"
    if (err.name === 'TokenExpiredError') return res.status(401).json({ error: 'Session expired.', code: 'session_expired' });
    res.status(401).json({ error: 'Not logged in.' });
  }
}
