/* The "are you human?" check. It is off in every other test file, so here it is switched on before the app loads.
   Cloudflare itself is never contacted: fetch is replaced by a stand-in that answers what each test needs. */
import './env.js';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

process.env.TURNSTILE_SITE_KEY = 'test-site-key';
process.env.TURNSTILE_SECRET_KEY = 'test-secret-key';
const { addUser, app, PASSWORD } = await import('./helpers.js');

const cloudflareSays = (answer) => mock.method(globalThis, 'fetch', async () => ({ json: async () => answer }));
const cookieOf = (reply) => reply.headers['set-cookie'][0].split(';')[0];
const pass = async () => {
  cloudflareSays({ success: true });
  return cookieOf(await request(app).post('/api/human').send({ token: 'good' }).expect(200));
};

test('without the check the API is closed, but health stays open', async () => {
  const reply = await request(app).post('/api/auth/login').send({ email: 'a@test.com', password: PASSWORD });
  assert.equal(reply.status, 403);
  assert.equal(reply.body.code, 'human_check');
  await request(app).get('/api/races/2026/1').expect(403);
  await request(app).get('/api/health').expect(200);

  const status = await request(app).get('/api/human').expect(200);
  assert.deepEqual(status.body, { passed: false, siteKey: 'test-site-key' });
});

test('a good token opens the API, and the secret goes only to Cloudflare', async () => {
  const fake = cloudflareSays({ success: true });
  const reply = await request(app).post('/api/human').send({ token: 'good' }).expect(200);
  assert.match(reply.headers['set-cookie'][0], /^human=.+HttpOnly.+SameSite=Lax/);
  assert.deepEqual(JSON.parse(fake.mock.calls[0].arguments[1].body), { secret: 'test-secret-key', response: 'good' });
  assert.ok(!JSON.stringify(reply.body).includes('test-secret-key'));

  await addUser('human@test.com');
  await request(app).post('/api/auth/login').set('Cookie', cookieOf(reply)).send({ email: 'human@test.com', password: PASSWORD }).expect(200);
});

test('a token that Cloudflare refuses gives no cookie', async () => {
  cloudflareSays({ success: false, 'error-codes': ['invalid-input-response'] });
  const reply = await request(app).post('/api/human').send({ token: 'bad' }).expect(403);
  assert.equal(reply.headers['set-cookie'], undefined);
  await request(app).post('/api/human').send({}).expect(400);
});

test('if Cloudflare cannot be asked, nobody gets in and the visitor is told to try again', async () => {
  mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  const reply = await request(app).post('/api/human').send({ token: 'good' }).expect(503);
  assert.equal(reply.headers['set-cookie'], undefined);
});

test('the human cookie is not a login, and a made-up one does not work', async () => {
  const human = await pass();
  await request(app).get('/api/races/2026/1').set('Cookie', human).expect(401); // human, but not logged in
  const asLogin = human.replace('human=', 'token=');
  await request(app).get('/api/races/2026/1').set('Cookie', `${human}; ${asLogin}`).expect(401);
  await request(app).get('/api/auth/me').set('Cookie', 'human=made.up.cookie').expect(403);
});
