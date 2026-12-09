-- ATS poklapanje (CV ↔ oglas) sačuvano po oglasu, da Kanban kartica ne računa pri svakom otvaranju.
ALTER TABLE jobs ADD COLUMN ats_score INTEGER;
