-- Izbačeni: kad je oglas nađen, kopija oglasa za pravo vraćanje, i skrivanje sa liste (agent ga i dalje preskače).
ALTER TABLE excluded ADD COLUMN found_at TEXT;
ALTER TABLE excluded ADD COLUMN job_json TEXT;
ALTER TABLE excluded ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
