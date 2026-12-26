import 'dotenv/config'; // loads the .env file into process.env (must come first)
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import dataRoutes from './routes/data.js';

// 1. Create the app
const app = express();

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

// 4. A first route, so we can check the server is alive
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 5. The data routes (races, standings, replays, ...), see routes/data.js.
//    Later, login middleware goes right here, in front of the data routes:
//        app.use('/api', requireLogin);
app.use('/api', dataRoutes);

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

// 8. Start listening for requests
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
