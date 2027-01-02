import { app, addUser, PASSWORD } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import request from 'supertest';

/* Every test has the same three parts:
     1. prepare : put a user in the test database
     2. act     : send a request, the way the browser would
     3. check   : "assert" that the answer is what we expect. If it is not, the test fails and says why. */

const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });

test('a wrong password is refused', async () => {
  await addUser('wrong@test.com');

  const reply = await login('wrong@test.com', 'not-the-password');

  assert.equal(reply.status, 401);
  assert.equal(reply.headers['set-cookie'], undefined); // no login cookie either
});

test('the right password logs in, with a cookie that scripts cannot read', async () => {
  await addUser('right@test.com');

  const reply = await login('right@test.com', PASSWORD);

  assert.equal(reply.status, 200);
  assert.equal(reply.body.user.email, 'right@test.com');
  assert.match(reply.headers['set-cookie'][0], /^token=.+HttpOnly.+SameSite=Lax/);
  assert.ok(!reply.text.includes('$2b$')); // the password hash never leaves the server
});

test('capital letters and spaces in the email do not matter', async () => {
  await addUser('ann@test.com');
  assert.equal((await login('  Ann@Test.com ', PASSWORD)).status, 200);
});

test('an unknown email gets exactly the same answer as a wrong password', async () => {
  await addUser('known@test.com');
  const wrong = await login('known@test.com', 'not-the-password');
  const unknown = await login('nobody@test.com', 'not-the-password');
  assert.equal(unknown.status, wrong.status);
  assert.deepEqual(unknown.body, wrong.body);
});

test('a Google-only account cannot be opened with a password', async () => {
  await addUser('google-only@test.com', { password: null, googleId: 'g-login-1' });
  assert.equal((await login('google-only@test.com', 'no-account-has-this-password')).status, 401);
});

test('missing fields are refused', async () => {
  assert.equal((await login('', '')).status, 400);
});

test('"who am I" works after logging in, and stops working after logging out', async () => {
  await addUser('me@test.com');
  const browser = request.agent(app); // an "agent" keeps its cookies between requests, like a browser

  assert.equal((await browser.get('/api/auth/me')).status, 401);
  await browser.post('/api/auth/login').send({ email: 'me@test.com', password: PASSWORD });
  const me = await browser.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'me@test.com');

  await browser.post('/api/auth/logout');
  assert.equal((await browser.get('/api/auth/me')).status, 401);
});

test('the race data is locked without a login', async () => {
  await addUser('data@test.com');
  const browser = request.agent(app);
  assert.equal((await browser.get('/api/no-such-data')).status, 401); // stopped at the door
  await browser.post('/api/auth/login').send({ email: 'data@test.com', password: PASSWORD });
  assert.equal((await browser.get('/api/no-such-data')).status, 404); // let in, and there is nothing at that address
});

test('a forged login cookie is refused', async () => {
  const user = await addUser('forged@test.com');
  const forged = jwt.sign({ sub: String(user.id) }, 'some-other-secret');
  const reply = await request(app).get('/api/auth/me').set('Cookie', `token=${forged}`);
  assert.equal(reply.status, 401);
});

test('an expired login says so', async () => {
  const user = await addUser('expired@test.com');
  const old = jwt.sign({ sub: String(user.id) }, process.env.JWT_SECRET, { expiresIn: -10 });
  const reply = await request(app).get('/api/auth/me').set('Cookie', `token=${old}`);
  assert.equal(reply.status, 401);
  assert.equal(reply.body.code, 'session_expired');
});
