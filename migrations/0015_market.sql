-- Salary estimates for postings without a salary.
-- market_bands: one research per role group (e.g. "Delivery/Implementation Manager · Mid · remote EU · contract"),
-- reused by every similar posting and refreshed after ~30 days. salary_research keeps the per-job estimate.
CREATE TABLE IF NOT EXISTS market_bands (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  role_group  TEXT NOT NULL UNIQUE,
  market_min  REAL,
  market_max  REAL,
  currency    TEXT,                 -- EUR | USD | GBP | RSD
  period      TEXT,                 -- month | year | hour
  kind        TEXT,                 -- gross | net | invoice
  confidence  TEXT,                 -- high | medium | low
  sources     TEXT,                 -- Markdown list of links actually opened
  notes       TEXT,
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

ALTER TABLE salary_research ADD COLUMN market_kind TEXT;       -- gross | net | invoice
ALTER TABLE salary_research ADD COLUMN floor_amount REAL;      -- walk-away minimum
ALTER TABLE salary_research ADD COLUMN target_amount REAL;     -- realistic target to ask for
ALTER TABLE salary_research ADD COLUMN stretch_amount REAL;    -- ambitious ask
ALTER TABLE salary_research ADD COLUMN confidence TEXT;        -- high | medium | low
ALTER TABLE salary_research ADD COLUMN role_group TEXT;        -- market_bands.role_group used
ALTER TABLE salary_research ADD COLUMN expectation_line TEXT;  -- one English sentence for "what are your expectations"
ALTER TABLE salary_research ADD COLUMN rationale TEXT;         -- short Serbian explanation (company size, country, contract)
