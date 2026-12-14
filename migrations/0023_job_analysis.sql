-- ATS faza 1+3 (14.12.2026): analiza oglasa (agent, alat analyze_job) i izveštaj o rupama.
-- data = JSON analize (obavezno/poželjno, godine, naslov, knockout uslovi); report = izračunat izveštaj
-- (keš za Kanban), briše se kad se promeni CV, profil ili uslovi iz profila.
CREATE TABLE IF NOT EXISTS job_analysis (
  job_id INTEGER PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'agent',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  report TEXT,
  must_have INTEGER,
  must_total INTEGER,
  ko_state TEXT,
  report_at TEXT
);
