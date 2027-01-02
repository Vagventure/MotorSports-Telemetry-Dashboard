import { app, addUser, findUser, PASSWORD } from './helpers.js';
import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { OAuth2Client } from 'google-auth-library';
import request from 'supertest';

// A pretend Google. The real one checks the token's signature; here the "token" is simply who Google would say it is.
// So these tests cover what OUR code does with Google's answer, not Google's own check.
const verify = mock.method(OAuth2Client.prototype, 'verifyIdToken', async ({ idToken }) => {
  if (idToken === 'fake') throw new Error('Wrong signature');
  return { getPayload: () => JSON.parse(idToken) };
});
const google = (person) =>
  request(app)
    .post('/api/auth/google')
    .send({ idToken: typeof person === 'string' ? person : JSON.stringify({ email_verified: true, ...person }) });

test('a first visit creates an account, and the next visit finds it again', async () => {
  const first = await google({ sub: 'g-1', email: 'First@Test.com', picture: 'https://example.com/a.png' });
  assert.equal(first.status, 200);
  assert.match(first.headers['set-cookie'][0], /^token=/);
  assert.equal(first.body.user.email, 'first@test.com');

  const second = await google({ sub: 'g-1', email: 'first@test.com' });
  assert.equal(second.body.user.id, first.body.user.id);
  assert.equal(verify.mock.calls[0].arguments[0].audience, 'test-client-id'); // only tokens made for our own site count
});

test('a password account with the same email is joined, and keeps its password', async () => {
  const user = await addUser('both@test.com');
  const reply = await google({ sub: 'g-2', email: 'both@test.com' });
  assert.equal(reply.body.user.id, user.id);
  const login = await request(app).post('/api/auth/login').send({ email: 'both@test.com', password: PASSWORD });
  assert.equal(login.status, 200);
});

test('an unverified Google email is refused', async () => {
  await addUser('victim@test.com');
  const reply = await google({ sub: 'g-3', email: 'victim@test.com', email_verified: false });
  assert.equal(reply.status, 401);
  assert.equal((await findUser('victim@test.com')).google_id, null);
});

test('a second Google account cannot take over an account that is already joined', async () => {
  await addUser('mine@test.com', { googleId: 'g-owner' });
  assert.equal((await google({ sub: 'g-thief', email: 'mine@test.com' })).status, 409);
  assert.equal((await findUser('mine@test.com')).google_id, 'g-owner');
});

test('a fake Google token is refused', async () => {
  assert.equal((await google('fake')).status, 401);
});
