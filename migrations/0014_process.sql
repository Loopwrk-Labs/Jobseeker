-- Real hiring process per company: one step per line, and the index of the current step.
ALTER TABLE jobs ADD COLUMN process TEXT;
ALTER TABLE jobs ADD COLUMN process_at INTEGER;
