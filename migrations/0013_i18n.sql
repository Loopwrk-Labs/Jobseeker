-- SR→EN interface translations, filled once by Workers AI and cached.
CREATE TABLE i18n (sr TEXT PRIMARY KEY, en TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (datetime('now')));
