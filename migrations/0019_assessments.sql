-- Assessments / tests taken during applications (cognitive, behavioral, skills, video…), with result and proof.
CREATE TABLE IF NOT EXISTS assessments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER REFERENCES jobs(id) ON DELETE SET NULL,
  company TEXT,
  provider TEXT NOT NULL,
  name TEXT,
  kind TEXT NOT NULL DEFAULT 'cognitive' CHECK (kind IN ('cognitive', 'behavioral', 'skills', 'language', 'video', 'other')),
  status TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('invited', 'done', 'result')),
  due_at TEXT,
  taken_at TEXT,
  score TEXT,
  percentile INTEGER,
  result TEXT,
  link TEXT,
  reusable INTEGER NOT NULL DEFAULT 0,
  valid_until TEXT,
  proof_name TEXT,
  proof_type TEXT,
  proof_data BLOB,
  notes TEXT,
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'agent')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_assessments_job ON assessments(job_id);
