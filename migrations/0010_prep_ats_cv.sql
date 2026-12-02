-- Interview briefs, ATS match, tailored CV and trackable CV links.
ALTER TABLE jobs ADD COLUMN description TEXT;      -- job ad text (agent stores it; Alex can paste)
ALTER TABLE jobs ADD COLUMN ats_keywords TEXT;     -- key requirements, comma-separated (agent); NULL = built-in dictionary
ALTER TABLE jobs ADD COLUMN cv_tailored TEXT;      -- full CV in Markdown, tailored to this ad
ALTER TABLE jobs ADD COLUMN cv_tailored_at TEXT;

ALTER TABLE interviews ADD COLUMN brief TEXT;      -- Markdown prep brief
ALTER TABLE interviews ADD COLUMN brief_status TEXT CHECK (brief_status IN ('requested', 'ready'));
ALTER TABLE interviews ADD COLUMN brief_at TEXT;

CREATE TABLE cv_links (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  token        TEXT NOT NULL UNIQUE,
  job_id       INTEGER REFERENCES jobs(id) ON DELETE CASCADE,
  label        TEXT,
  active       INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  views        INTEGER NOT NULL DEFAULT 0,
  last_view_at TEXT,
  notified_at  TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_cv_links_job ON cv_links(job_id);

CREATE TABLE cv_views (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  link_id  INTEGER NOT NULL REFERENCES cv_links(id) ON DELETE CASCADE,
  at       TEXT NOT NULL DEFAULT (datetime('now')),
  country  TEXT,
  city     TEXT,
  ua       TEXT,
  referer  TEXT
);
CREATE INDEX idx_cv_views_link ON cv_views(link_id, at);
