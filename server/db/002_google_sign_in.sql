-- Sign in with Google.
--
-- Google accounts have no password here, so password_hash may now be empty. Two new columns:
--   google_id  : Google's own stable id for the person (the "sub" in the ID token). UNIQUE: one Google account, one user.
--   avatar_url : the profile photo Google gives us (shown in the navbar avatar).
-- The CHECK keeps every user able to log in somehow: a password, a Google account, or both.
--
-- Safe to run twice (IF NOT EXISTS / DROP ... IF EXISTS).

ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE users ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_url TEXT;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_has_a_login_method;
ALTER TABLE users ADD CONSTRAINT users_has_a_login_method
  CHECK (password_hash IS NOT NULL OR google_id IS NOT NULL);
