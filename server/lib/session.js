import jwt from 'jsonwebtoken';

/* Login "memory" for the server.
   After a correct password we give the browser a small signed note (a token, "JWT") that says who they are.
   The browser sends it back automatically with every request, so the server knows the person without asking for the password again.
   It is signed with JWT_SECRET: nobody can change the note or make a fake one without that secret. */

const { JWT_SECRET, NODE_ENV } = process.env;
if (!JWT_SECRET) throw new Error('JWT_SECRET is not set in .env (see .env.example)');

const COOKIE_NAME = 'token';
const LOGIN_DAYS = 7;

const cookieOptions = {
  httpOnly: true, // JavaScript in the page cannot read the cookie, so a script injected into the site cannot steal it
  sameSite: 'lax', // the browser does not attach it to requests that start on other websites (blocks most CSRF)
  secure: NODE_ENV === 'production', // HTTPS only once the site is deployed (localhost has no HTTPS)
  path: '/',
};

// Signs a token holding only the user's id, and puts it in a cookie on the reply.
export function startSession(res, user) {
  const token = jwt.sign({ sub: String(user.id) }, JWT_SECRET, { expiresIn: `${LOGIN_DAYS}d` });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions, maxAge: LOGIN_DAYS * 24 * 60 * 60 * 1000 });
}

export function endSession(res) {
  res.clearCookie(COOKIE_NAME, cookieOptions);
}

// Middleware: lets the request through only if it carries a valid token. Sets req.userId.
// Later this can also sit in front of the data routes.
export function requireLogin(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ error: 'Not logged in.' });
  try {
    const payload = jwt.verify(token, JWT_SECRET); // throws if the token was changed, is fake or has expired
    req.userId = Number(payload.sub);
    next();
  } catch {
    endSession(res); // throw the bad cookie away
    res.status(401).json({ error: 'Not logged in.' });
  }
}
