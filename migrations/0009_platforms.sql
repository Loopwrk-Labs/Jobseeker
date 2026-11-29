-- Platforms and sites the agent searches, with Alex's account status, whether
-- a session is open in the Claude browser, and what the agent can read there.
CREATE TABLE platforms (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  name            TEXT NOT NULL UNIQUE,
  url             TEXT,
  search_url      TEXT,          -- query template, <upit> = search term
  kind            TEXT NOT NULL DEFAULT 'board'
                  CHECK (kind IN ('api', 'board', 'freelance', 'fractional', 'expert', 'ats', 'community')),
  account         TEXT NOT NULL DEFAULT 'none'
                  CHECK (account IN ('none', 'active', 'verify', 'pending', 'excluded')),
  login           TEXT NOT NULL DEFAULT 'unknown'
                  CHECK (login IN ('yes', 'no', 'expired', 'unknown')),
  access          TEXT NOT NULL DEFAULT 'unknown'
                  CHECK (access IN ('public', 'api', 'session', 'partial', 'blocked', 'unknown')),
  in_search       INTEGER NOT NULL DEFAULT 1 CHECK (in_search IN (0, 1)),
  priority        INTEGER NOT NULL DEFAULT 2 CHECK (priority IN (1, 2, 3)),
  notes           TEXT,
  -- written by the agent after every run
  last_checked_at TEXT,
  last_result     TEXT CHECK (last_result IN ('ok', 'empty', 'blocked', 'error')),
  last_found      INTEGER,
  last_note       TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Which platform a job was found on (NULL = unknown / manual).
ALTER TABLE jobs ADD COLUMN platform_id INTEGER REFERENCES platforms(id) ON DELETE SET NULL;
CREATE INDEX idx_jobs_platform ON jobs(platform_id);

INSERT INTO platforms (name, url, search_url, kind, account, login, access, in_search, priority, notes) VALUES
('Himalayas', 'https://himalayas.app', 'https://himalayas.app/jobs/api/search?q=<upit>&country=RS&sort=recent', 'api', 'none', 'unknown', 'api', 1, 1, 'Stranice 1–2. Stranice oglasa su iza Cloudflare-a, original se nalazi preko ATS-a.'),
('ATS API-ji', NULL, NULL, 'ats', 'none', 'unknown', 'api', 1, 1, 'Greenhouse, Lever, Ashby, Workable, Recruitee, Breezy, Teamtailor, Rippling, applytojob. Za proveru originala, datuma i pitanja iz forme.'),
('Infostud', 'https://poslovi.infostud.com', 'https://poslovi.infostud.com/oglasi-za-posao?q=<upit>', 'board', 'active', 'unknown', 'public', 1, 1, 'Oglas je original ako ga je poslodavac tamo objavio.'),
('Upwork', 'https://www.upwork.com', 'https://www.upwork.com/nx/search/jobs/?q=<upit>&sort=recency&payment_verified=1&proposals=0-4,5-9,10-14,15-19', 'freelance', 'active', 'unknown', 'partial', 1, 1, 'Povremeno traži Cloudflare proveru. Agent nikad ne troši Connects i ne šalje proposal.'),
('We Work Remotely', 'https://weworkremotely.com', 'https://weworkremotely.com/categories/<kategorija>.rss', 'api', 'none', 'unknown', 'api', 1, 2, 'RSS po kategoriji.'),
('Remote OK', 'https://remoteok.com', 'https://remoteok.com/api', 'api', 'none', 'unknown', 'api', 1, 2, NULL),
('Working Nomads', 'https://www.workingnomads.com', 'https://www.workingnomads.com/api/exposed_jobs/', 'api', 'none', 'unknown', 'api', 1, 2, NULL),
('Jobicy', 'https://jobicy.com', 'https://jobicy.com/api/v2/remote-jobs?geo=europe&tag=<upit>', 'api', 'none', 'unknown', 'api', 1, 2, 'Dodato 29.11.'),
('Remotive', 'https://remotive.com', 'https://remotive.com/api/remote-jobs?search=<upit>', 'api', 'none', 'unknown', 'api', 1, 3, 'Kasni, samo dopuna.'),
('Remote Rocketship', 'https://www.remoterocketship.com/country/serbia', NULL, 'board', 'none', 'unknown', 'public', 1, 2, 'Agregator, samo za pronalaženje.'),
('Jobgether', 'https://jobgether.com/remote-jobs/serbia', NULL, 'board', 'none', 'unknown', 'public', 1, 2, 'Agregator, samo za pronalaženje.'),
('Wellfound', 'https://wellfound.com/jobs', NULL, 'board', 'active', 'unknown', 'partial', 1, 2, 'Takođe upiti „fractional“ i „interim“.'),
('HelloWorld.rs', 'https://www.helloworld.rs', NULL, 'board', 'active', 'yes', 'public', 1, 2, 'Nalog napravljen 29.11.'),
('Startit poslovi', 'https://startit.rs/poslovi', NULL, 'board', 'none', 'unknown', 'public', 1, 2, 'Dodato 29.11.'),
('LinkedIn', 'https://www.linkedin.com/jobs', NULL, 'board', 'active', 'unknown', 'partial', 1, 2, 'Samo javna pretraga i alerti na mejlu. Bez automatizacije naloga.'),
('DailyRemote', 'https://dailyremote.com', NULL, 'board', 'none', 'unknown', 'public', 1, 3, NULL),
('Remote Anywhere Job', NULL, NULL, 'board', 'none', 'unknown', 'public', 1, 3, NULL),
('Freehire', NULL, NULL, 'board', 'none', 'unknown', 'public', 1, 3, NULL),
('EU Remote Jobs', 'https://euremotejobs.com', NULL, 'board', 'none', 'unknown', 'public', 1, 3, NULL),
('Welcome to the Jungle', 'https://www.welcometothejungle.com', NULL, 'board', 'none', 'unknown', 'public', 1, 3, 'Bivši Otta.'),
('Arc.dev', 'https://arc.dev/remote-jobs', NULL, 'board', 'none', 'unknown', 'public', 1, 3, NULL),
('Joberty', 'https://www.joberty.com', NULL, 'board', 'active', 'unknown', 'public', 1, 3, 'Samo brz pregled.'),
('Jobspresso', 'https://jobspresso.co', NULL, 'board', 'none', 'unknown', 'public', 1, 3, 'Dodato 29.11.'),
('Remote.co', 'https://remote.co/remote-jobs', NULL, 'board', 'none', 'unknown', 'public', 1, 3, 'Dodato 29.11.'),
('NoDesk', 'https://nodesk.co/remote-jobs', NULL, 'board', 'none', 'unknown', 'public', 1, 3, 'Dodato 29.11.'),
('JustRemote', 'https://justremote.co', NULL, 'board', 'none', 'unknown', 'public', 1, 3, 'Dodato 29.11.'),
('Remote First Jobs', 'https://remotefirstjobs.com', NULL, 'board', 'none', 'unknown', 'public', 1, 3, 'Dodato 29.11.'),
('Quickbase Community', 'https://community.quickbase.com', NULL, 'community', 'none', 'unknown', 'session', 1, 2, 'Postovi traže login. U url ide link sa Upwork-a ili ATS-a, community link samo u risks.'),
('Quickbase Partner Directory', NULL, NULL, 'community', 'none', 'unknown', 'public', 1, 3, 'Za traženje Quickbase partnera koji zapošljavaju.'),
('Braintrust', 'https://app.usebraintrust.com/jobs', NULL, 'freelance', 'verify', 'unknown', 'unknown', 1, 2, 'Proveriti da li je mejl potvrđen.'),
('Contra', 'https://contra.com', NULL, 'freelance', 'active', 'unknown', 'unknown', 1, 3, 'Samo remote.'),
('YunoJuno', 'https://www.yunojuno.com', NULL, 'freelance', 'active', 'yes', 'session', 1, 2, 'Nalog napravljen 29.11. UK freelance, mnogo PM i delivery ugovora.'),
('PeoplePerHour', 'https://www.peopleperhour.com', NULL, 'freelance', 'none', 'no', 'public', 1, 3, 'UK freelance, prima Srbiju.'),
('Fractional Jobs', 'https://www.fractionaljobs.io', NULL, 'fractional', 'none', 'unknown', 'public', 1, 2, NULL),
('GoFractional', 'https://gofractional.com', NULL, 'fractional', 'none', 'unknown', 'unknown', 1, 2, NULL),
('A.Team', 'https://www.a.team', NULL, 'fractional', 'active', 'yes', 'session', 1, 2, 'Nalog napravljen 29.11. Misije vide samo članovi.'),
('Outsized', 'https://outsized.com', NULL, 'fractional', 'active', 'unknown', 'unknown', 1, 2, NULL),
('Malt', 'https://www.malt.com', NULL, 'fractional', 'active', 'unknown', 'unknown', 1, 2, NULL),
('Catalant', 'https://catalant.com', NULL, 'fractional', 'none', 'unknown', 'unknown', 1, 3, 'Konsultantski i interim projekti.'),
('Business Talent Group', 'https://businesstalentgroup.com', NULL, 'fractional', 'none', 'unknown', 'unknown', 1, 3, 'Konsultantski i interim projekti.'),
('Landing.Jobs', 'https://landing.jobs', NULL, 'board', 'active', 'unknown', 'public', 0, 3, NULL),
('Dynamite Jobs', 'https://dynamitejobs.com', NULL, 'board', 'active', 'unknown', 'public', 0, 3, NULL),
('Startup.jobs', 'https://startup.jobs', NULL, 'board', 'active', 'unknown', 'public', 0, 3, NULL),
('Jooble', 'https://jooble.org', NULL, 'board', 'active', 'unknown', 'public', 0, 3, 'Agregator.'),
('Jobs by Workable', 'https://jobs.workable.com', NULL, 'board', 'active', 'unknown', 'public', 0, 3, NULL),
('Djinni', 'https://djinni.co', NULL, 'board', 'active', 'unknown', 'session', 0, 3, 'Oglasi traže login.'),
('Crossover', 'https://www.crossover.com', NULL, 'board', 'active', 'unknown', 'public', 0, 3, NULL),
('Mercor', 'https://work.mercor.com', NULL, 'freelance', 'active', 'unknown', 'session', 0, 3, 'Projekti stižu mejlom.'),
('Freelancermap', 'https://www.freelancermap.com', NULL, 'freelance', 'verify', 'unknown', 'public', 0, 3, 'Proveriti aktivaciju naloga.'),
('GLG', 'https://glginsights.com', NULL, 'expert', 'pending', 'unknown', 'unknown', 0, 3, 'Ekspertska mreža: projekte javljaju oni.'),
('Guidepoint', 'https://www.guidepoint.com', NULL, 'expert', 'pending', 'unknown', 'unknown', 0, 3, 'Ekspertska mreža: projekte javljaju oni.'),
('Third Bridge', 'https://www.thirdbridge.com', NULL, 'expert', 'pending', 'unknown', 'unknown', 0, 3, 'Ekspertska mreža: projekte javljaju oni.'),
('Dialectica', 'https://www.dialecticanet.com', NULL, 'expert', 'pending', 'unknown', 'unknown', 0, 3, 'Ekspertska mreža: projekte javljaju oni.'),
('Atheneum', 'https://www.atheneum.ai', NULL, 'expert', 'none', 'unknown', 'unknown', 0, 3, 'Ekspertska mreža: plaćeni pozivi od sat vremena.'),
('Coleman Research', 'https://www.colemanrg.com', NULL, 'expert', 'none', 'unknown', 'unknown', 0, 3, 'Sada VISASQ/COLEMAN. Ekspertska mreža.'),
('Toptal', 'https://www.toptal.com', NULL, 'freelance', 'excluded', 'unknown', 'unknown', 0, 3, 'Ne koristi se.');
