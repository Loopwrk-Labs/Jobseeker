-- History of platform checks: one row per platform per agent run (platform_checked).
-- Feeds the "Agenti i platforme" statistics; platforms.last_* keeps only the latest check.
CREATE TABLE platform_checks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  checked_at  TEXT NOT NULL DEFAULT (datetime('now')),
  agent       TEXT,          -- 'cloud' | 'macbook' | 'mali' | 'other' (NULL = unknown)
  platform_id INTEGER NOT NULL REFERENCES platforms(id) ON DELETE CASCADE,
  result      TEXT NOT NULL, -- ok | empty | blocked | error | login
  queries     INTEGER,       -- search queries sent to this platform in this check
  found       INTEGER,       -- candidates found (before is_known / filters)
  note        TEXT
);
CREATE INDEX idx_pc_checked ON platform_checks(checked_at);
CREATE INDEX idx_pc_platform ON platform_checks(platform_id, checked_at);

-- Which agent added a job / wrote a run (NULL = unknown or before 0025).
ALTER TABLE jobs ADD COLUMN agent TEXT;
ALTER TABLE agent_runs ADD COLUMN agent TEXT;
