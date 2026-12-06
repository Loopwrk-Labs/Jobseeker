-- "Tvoj ukus": text embeddings of jobs Alex applied to / dismissed, and a learned score for new jobs.
CREATE TABLE IF NOT EXISTS ml_vectors (
  key TEXT PRIMARY KEY,          -- 'job:<id>' or 'ex:<id>'
  kind TEXT NOT NULL,            -- 'job' | 'ex'
  ref_id INTEGER NOT NULL,
  text_hash TEXT NOT NULL,
  vec BLOB NOT NULL,             -- Float32Array, L2-normalised
  model TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
ALTER TABLE jobs ADD COLUMN ml_score INTEGER;
ALTER TABLE jobs ADD COLUMN ml_explain TEXT;
