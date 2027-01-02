/* The race data routes when the file is not in server/data but in the database, as on the online server.
   The year 2099 is used because no real file has it. */
import { before, test } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { addUser, app, PASSWORD, pool } from './helpers.js';

const visitor = request.agent(app); // keeps the login cookie between requests
const race = '{"zebra": 1, "apple": [1.0, 2]}'; // keys not in alphabetical order, to prove the order survives

before(async () => {
  await addUser('data@example.test');
  await visitor.post('/api/auth/login').send({ email: 'data@example.test', password: PASSWORD }).expect(200);
  await pool.query('INSERT INTO data_files (name, content) VALUES ($1, $2), ($3, $4)', [
    'races/2099_R1.json', race,
    'motogp/riders_2099.json', '{"grid": [{"name": "A", "photo": "/motogp/riders/2099/1-a.webp"}]}',
  ]);
});

test('a race that is only in the database is sent exactly as stored', async () => {
  const res = await visitor.get('/api/races/2099/1').expect(200).expect('Content-Type', /json/);
  assert.equal(res.text, race);
  assert.match(res.headers['cache-control'], /private/);
});

test('the riders route also reads the database, and leaves out photos the server does not have', async () => {
  const res = await visitor.get('/api/motogp/riders/2099').expect(200);
  assert.equal(res.body.grid[0].name, 'A');
  assert.equal(res.body.grid[0].photo, null);
});

test('a race that is nowhere gives a clean 404', async () => {
  const res = await visitor.get('/api/races/2099/2').expect(404);
  assert.deepEqual(res.body, { error: 'No race result found' });
  assert.equal(res.headers['cache-control'], 'no-store');
  await visitor.get('/api/motogp/riders/2098').expect(404);
});

test('without a login the data stays locked', async () => {
  await request(app).get('/api/races/2099/1').expect(401);
});
