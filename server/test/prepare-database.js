/* Runs before the tests ("pretest" in package.json): throws the old test database away and builds a new one from
   server/db/*.sql. So every run starts clean, and it also proves that those files can rebuild the database from nothing. */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { testDatabase } from './env.js'; // checks that the name ends in "_test"

const admin = new URL(process.env.DATABASE_URL);
admin.pathname = '/postgres'; // a database cannot be dropped while you are connected to it

const server = new pg.Client({ connectionString: admin.href });
await server.connect();
await server.query(`DROP DATABASE IF EXISTS "${testDatabase}" WITH (FORCE)`);
await server.query(`CREATE DATABASE "${testDatabase}"`);
await server.end();

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
const folder = path.join(import.meta.dirname, '../db');
for (const file of fs.readdirSync(folder).filter((name) => name.endsWith('.sql')).sort()) {
  await db.query(fs.readFileSync(path.join(folder, file), 'utf8'));
}
await db.end();
console.log(`Test database ready: ${testDatabase}`);
