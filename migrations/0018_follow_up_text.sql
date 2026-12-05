-- Ready-to-copy follow-up message per job (written by the agent or by Claude; Alex sends it himself).
ALTER TABLE jobs ADD COLUMN follow_up_to TEXT;
ALTER TABLE jobs ADD COLUMN follow_up_subject TEXT;
ALTER TABLE jobs ADD COLUMN follow_up_text TEXT;
