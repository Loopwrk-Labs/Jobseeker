-- Every Gmail message about a job, stored verbatim by the agent (no rewriting).
CREATE TABLE emails (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id INTEGER NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  gmail_id TEXT NOT NULL UNIQUE,
  thread_id TEXT,
  direction TEXT NOT NULL DEFAULT 'in' CHECK (direction IN ('in','out')),
  from_name TEXT,
  from_email TEXT,
  to_emails TEXT,
  subject TEXT,
  sent_at TEXT NOT NULL,
  body TEXT,
  attachments TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_emails_job ON emails(job_id, sent_at);
