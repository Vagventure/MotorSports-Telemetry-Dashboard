import { app, addUser, findUser, PASSWORD } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

// Keep this file under 10 sign-ups: the real limit of 10 per 15 minutes is switched on here too.
const register = (email, password) => request(app).post('/api/auth/register').send({ email, password });

test('a new account is created, and the password is stored only as a hash', async () => {
  const reply = await register('New@Test.com', PASSWORD);
  assert.equal(reply.status, 201);
  assert.ok(!reply.text.includes('$2b$'));

  const user = await findUser('new@test.com'); // saved in lower case
  assert.match(user.password_hash, /^\$2b\$12\$/);
  assert.ok(!user.password_hash.includes(PASSWORD));
});

test('the same email cannot register twice, even in capitals', async () => {
  await addUser('taken@test.com');
  const reply = await register('TAKEN@test.com', PASSWORD);
  assert.equal(reply.status, 409);
  assert.ok(reply.body.errors.email);
});

test('bad input is refused and nothing is saved', async () => {
  const notAnEmail = await register('not-an-email', PASSWORD);
  assert.equal(notAnEmail.status, 400);
  assert.ok(notAnEmail.body.errors.email);

  for (const password of ['short', 'x'.repeat(73)]) {
    const reply = await register('bad-password@test.com', password);
    assert.equal(reply.status, 400);
    assert.ok(reply.body.errors.password);
  }
  assert.equal(await findUser('bad-password@test.com'), undefined);
});
