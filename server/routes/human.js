import { Router } from 'express';
import { checkToken, hasPassed, HUMAN_SECONDS, isEnabled, setHumanCookie, siteKey } from '../lib/human.js';

const router = Router();

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

// GET /api/human: does this visitor still have to do the check? (siteKey is what Cloudflare's box needs to appear.)
router.get('/', (req, res) => {
  if (!isEnabled) return res.json({ passed: true });
  res.json({ passed: hasPassed(req), siteKey });
});

// POST /api/human   Body (JSON): { "token": "..." }
// 200 = passed (the cookie is set), 400 = no token, 403 = Cloudflare says no, 503 = Cloudflare could not be asked.
router.post('/', async (req, res) => {
  if (!isEnabled) return res.json({ passed: true });
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  if (!token || token.length > 2048) return res.status(400).json({ error: 'Missing token.' });

  try {
    if (!(await checkToken(token))) return res.status(403).json({ error: 'The check did not pass. Please try again.' });
  } catch (err) {
    console.error('Human check failed:', err.message);
    return res.status(503).json({ error: 'The check is not available right now. Please try again.' });
  }
  setHumanCookie(res);
  res.json({ passed: true, expiresIn: HUMAN_SECONDS });
});

export default router;
