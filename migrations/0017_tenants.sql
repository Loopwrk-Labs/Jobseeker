-- Više korisnika: svaki tester ima svoju zasebnu D1 bazu (binding DB_U1..DB_U4).
-- users.db = ime bindinga baze tog korisnika ('DB' = vlasnik, glavna baza).
ALTER TABLE users ADD COLUMN db TEXT NOT NULL DEFAULT 'DB';
CREATE TABLE IF NOT EXISTS invites (
  token      TEXT PRIMARY KEY,
  db         TEXT NOT NULL,
  name       TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  used_at    TEXT,
  used_by    INTEGER
);
