/* Builds the Express app: every middleware and route, in order.
   It does not start listening. server.js does that, and the tests use this same app without opening port 5000. */
import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import authRoutes from './routes/auth.js';
import dataRoutes from './routes/data.js';
import humanRoutes from './routes/human.js';
import { requireHuman } from './lib/human.js';
import { checkDatabase } from './lib/db.js';
import { requireLogin } from './lib/session.js';

// 1. Create the app
const app = express();

// 1a. Online, requests pass through other servers (Vercel, then Render) before they reach us, so they all seem to come
//     from the same address. TRUST_PROXY_HOPS says how many of those servers to look past to find the real visitor,
//     which the rate limits need. Not set (on your own computer): look past none.
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS) || false);

// 1b. Security headers: Helmet adds a set of protective notes to every reply
//     (no embedding in other sites, no MIME guessing, HTTPS only, ...) and removes the
//     "X-Powered-By: Express" label. It sits first so that even 429 and 404 replies get them.
app.use(helmet());

// 2. Rate limit: each visitor (IP address) may make 600 requests per minute to /api.
//    Opening one race replay takes about 45 requests and a page of rider photos about 60,
//    so normal use stays far below this. A script hammering the server hits it quickly
//    and gets "429 Too Many Requests" until the minute is over.
app.use(
  '/api',
  rateLimit({
    windowMs: 60 * 1000, // the time window: 1 minute
    limit: 600, // requests allowed per visitor in that window
    standardHeaders: 'draft-7', // tell the browser its allowance (RateLimit-* headers)
    legacyHeaders: false, // skip the old X-RateLimit-* headers
    message: { error: 'Too many requests, please slow down and try again in a minute.' },
  })
);

// 3. Middleware: read JSON bodies on incoming requests
app.use(express.json());

// 3b. Middleware: read the cookies the browser sends back (this is where the login token arrives)
app.use(cookieParser());

// 4. A first route, so we can check the server is alive
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 4b. Same idea for the database: does Express manage to talk to PostgreSQL?
//     The reason for a failure goes to the server log only; the browser just gets a short message.
app.get('/api/health/db', async (req, res) => {
  try {
    await checkDatabase();
    res.json({ status: 'ok' });
  } catch (err) {
    console.error('Database check failed:', err.message);
    res.status(503).json({ status: 'error', error: 'Cannot reach the database.' });
  }
});

// 4c. The "are you human?" check. Everything below this line needs its cookie (see lib/human.js).
//     The health checks above stay open, because Render has to be able to call them.
app.use('/api/human', humanRoutes);
app.use('/api', requireHuman);

// 4d. Accounts: register, login, logout and "who am I". These stay open to everyone (you cannot log in before you have an account).
app.use('/api/auth', authRoutes);

// 5. The data routes (races, standings, replays, ...), see routes/data.js.
//    requireLogin runs first: with no valid login cookie the request stops here with a 401 and never reaches the data.
//    This is the real lock. The check in the browser (ProtectedRoute) only decides which page to show.
app.use('/api', requireLogin, dataRoutes);

// 6. Anything under /api that no route handled: a clean JSON 404 instead of an HTML page
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// 7. Last stop for errors: log the detail on the server, tell the browser only what it needs
app.use((err, req, res, next) => {
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error(err); // only real server faults need a log entry; a bad request is the visitor's mistake
  res.status(status).json({ error: status === 500 ? 'Something went wrong on the server.' : 'Bad request' });
});

export default app;
