/* Settings for the tests. Import this FIRST in every test file, before the app.

   The one rule that matters: tests never touch the real database. They use a second one with the same name plus "_test",
   and this file stops everything if that ever goes wrong. */
import 'dotenv/config';

const url = new URL(process.env.TEST_DATABASE_URL || `${process.env.DATABASE_URL}`);
if (!process.env.TEST_DATABASE_URL) url.pathname += '_test';

export const testDatabase = decodeURIComponent(url.pathname.slice(1));
if (!/^[a-z0-9_]+_test$/.test(testDatabase)) throw new Error(`Refusing to run: "${testDatabase}" is not a test database.`);

process.env.DATABASE_URL = url.href;
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'only-used-by-the-tests';
process.env.GOOGLE_CLIENT_ID = 'test-client-id';
process.env.APP_URL = 'http://localhost:3000';
process.env.TURNSTILE_SITE_KEY = ''; // the human check is off, except in human.test.js
process.env.TURNSTILE_SECRET_KEY = '';
process.env.SMTP_HOST = 'mail.invalid'; // never contacted: the tests that send email replace the sender
