import { app, addUser, pool, PASSWORD } from './helpers.js';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import nodemailer from 'nodemailer';
import request from 'supertest';

// A pretend mail server: instead of sending, it keeps the messages in a list that the tests can read.
const outbox = [];
mock.method(nodemailer, 'createTransport', () => ({ sendMail: async (message) => (outbox.push(message), {}) }));
mock.method(console, 'log', () => {}); // the mailer prints each link while developing; keep the test report clean

const NEW_PASSWORD = 'a-brand-new-one-2';
// Keep this file under 5 "forgot" requests and 10 resets: the real limits are switched on here too.
const forgot = (email) => request(app).post('/api/auth/forgot-password').send({ email });
const reset = (token, password = NEW_PASSWORD) => request(app).post('/api/auth/reset-password').send({ token, password });
const login = (email, password) => request(app).post('/api/auth/login').send({ email, password });

// Asks for a link and takes the secret token out of the email. The app answers before the email is sent, so wait for it.
async function askForToken(email) {
  const before = outbox.length;
  assert.equal((await forgot(email)).status, 200);
  for (let i = 0; i < 100 && outbox.length === before; i++) await new Promise((done) => setTimeout(done, 20));
  const message = outbox[before];
  assert.equal(message?.to, email);
  return /token=([0-9a-f]{64})/.exec(message.text)[1];
}

test('the emailed link changes the password, and works only once', async () => {
  await addUser('forgot@test.com');
  const token = await askForToken('forgot@test.com');

  const { rows } = await pool.query('SELECT token_hash FROM password_resets');
  assert.ok(rows.every((row) => row.token_hash !== token)); // the database holds only a fingerprint of the token

  assert.equal((await reset(token, 'short')).status, 400); // a bad new password does not use the link up
  assert.equal((await reset(token)).status, 200);
  assert.equal((await login('forgot@test.com', PASSWORD)).status, 401);
  assert.equal((await login('forgot@test.com', NEW_PASSWORD)).status, 200);

  assert.equal((await reset(token, 'another-try-3')).status, 400);
});

test('an expired link is refused', async () => {
  const user = await addUser('late@test.com');
  const token = await askForToken('late@test.com');
  await pool.query("UPDATE password_resets SET expires_at = now() - interval '1 minute' WHERE user_id = $1", [user.id]);
  assert.equal((await reset(token)).status, 400);
  assert.equal((await login('late@test.com', PASSWORD)).status, 200); // the old password still works
});

test('a made-up link is refused', async () => {
  assert.equal((await reset('a'.repeat(64))).status, 400);
  assert.equal((await reset('nonsense')).status, 400);
});

test('an unknown email gets the same answer, and no email is sent', async () => {
  await addUser('real@test.com');
  const known = await forgot('real@test.com');
  const sent = () => outbox.filter((message) => message.to === 'ghost@test.com').length;
  const unknown = await forgot('ghost@test.com');
  assert.equal(unknown.status, known.status);
  assert.deepEqual(unknown.body, known.body);
  await new Promise((done) => setTimeout(done, 100));
  assert.equal(sent(), 0);
});
