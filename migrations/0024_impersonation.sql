-- „Uđi kao korisnik“ (15.12.2026): vlasnik može da otvori sesiju testera radi pomoći.
-- impersonator_id = vlasnik koji gleda; can_edit = 0 (samo gledanje) dok ne uključi izmene;
-- return_session = vlasnikova sesija u koju se vraća. admin_access = evidencija (vidi samo vlasnik).
ALTER TABLE sessions ADD COLUMN impersonator_id INTEGER;
ALTER TABLE sessions ADD COLUMN can_edit INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN return_session TEXT;
CREATE TABLE IF NOT EXISTS admin_access (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  session_id TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  ended_at TEXT,
  edits INTEGER NOT NULL DEFAULT 0
);
