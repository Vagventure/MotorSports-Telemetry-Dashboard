-- "Forgot password": one row per reset link we have emailed.
--
-- We never store the link's secret token itself, only its SHA-256 hash (token_hash). Anyone who could read this table
-- still could not build a working reset link from it.
--   expires_at : the link stops working after this moment (30 minutes after it was made)
--   used_at    : set when the link has been used (or replaced by a newer one). A row with used_at set never works again.
-- ON DELETE CASCADE: deleting a user deletes their reset rows too.
--
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS password_resets (
  id         SERIAL PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Looking up "this user's open links" should stay fast.
CREATE INDEX IF NOT EXISTS password_resets_user_id_idx ON password_resets (user_id);
