import { app, addUser, PASSWORD } from './helpers.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';

// In a file of its own: each test file runs as a separate program, so using up the allowance here blocks no other test.
test('after 10 wrong passwords even the right one has to wait', async () => {
  await addUser('guess@test.com');
  const login = (password) => request(app).post('/api/auth/login').send({ email: 'guess@test.com', password });

  for (let i = 0; i < 10; i++) assert.equal((await login(`guess-${i}`)).status, 401);
  assert.equal((await login(PASSWORD)).status, 429);
});
