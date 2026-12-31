-- The users table as it was first created by hand in pgAdmin, written down here so the database can be rebuilt from the repo.
-- Run the files in this folder in number order. (Prisma will replace this folder with real migrations later.)

CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
