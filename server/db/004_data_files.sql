-- The race data the dashboards show (standings, calendars, results, predictions), one row per JSON file.
--
-- On your own computer Express reads these from the folder server/data. The online server has no such folder (git ignores
-- it), so it reads them from here. Fill the table with:  npm run data:upload
--   name    : the file's place inside server/data, like "races/2026_R1.json"
--   content : the whole file. JSON (not JSONB) keeps it exactly as written, including the order of the keys.
--
-- Safe to run twice.

CREATE TABLE IF NOT EXISTS data_files (
  name       TEXT PRIMARY KEY,
  content    JSON NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
