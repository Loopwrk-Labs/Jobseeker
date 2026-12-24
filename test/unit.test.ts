import { describe, it, expect } from 'vitest';
import { guardSql, hideSecretRows, redactSecrets } from '../src/modules/mcp/routes';
import { bgStamp, normProcess, normCompany, levelRank } from '../src/modules/mcp/mail';
import { localToUtc, utcToLocal } from '../src/lib/tz';
import { addDaysISO } from '../src/lib/format';
import { publicUrl } from '../src/modules/jobs/import';
import { cvName } from '../src/lib/cvpdf';

describe('guardSql', () => {
  const blocked = [
    'UPDATE "jobs" SET notes = 1 WHERE id = 1',
    'UPDATE main.jobs SET notes = 1 WHERE id = 1',
    'WITH x AS (SELECT 1) UPDATE jobs SET notes = 1 WHERE id = 1',
    'WITH x AS (SELECT 1) DELETE FROM jobs WHERE id = 1',
    'DELETE FROM `jobs` WHERE id = 1',
    'SELECT * FROM "users"',
    'SELECT * FROM main.sessions',
    "SELECT value FROM app_settings WHERE key = 'mcp_token'",
    "UPDATE app_settings SET value = 'x' WHERE key = 'ics_token'",
    "UPDATE app_settings SET value = 'x' WHERE 1=1",
    "UPDATE app_settings SET value = 'x' WHERE key LIKE '%'",
    'UPDATE platforms SET in_search = 0 WHERE 1=1',
    'UPDATE platforms SET in_search = 0',
  ];
  for (const q of blocked) it(`blocks: ${q}`, () => expect(guardSql(q)).not.toBeNull());
  const allowed = [
    "SELECT id, company FROM jobs WHERE status = 'applied'",
    "UPDATE jobs SET next_step = 'a; b' WHERE id = 3",
    "UPDATE jobs SET trust_notes = 'ok' WHERE id = 3",
    "UPDATE app_settings SET value = 'x' WHERE key = 'criteria'",
    "INSERT INTO job_events (job_id, actor, body) VALUES (1, 'agent', 'x')",
  ];
  for (const q of allowed) it(`allows: ${q}`, () => expect(guardSql(q)).toBeNull());
});

describe('redactSecrets', () => {
  it('masks values containing a secret, also under an alias', () => {
    const out = redactSecrets([{ t: 'abcdefghijklmnop1234', ok: 'hello world, long text' }], ['abcdefghijklmnop1234']);
    expect(out[0].t).toBe('[skriveno]');
    expect(out[0].ok).toBe('hello world, long text');
  });
});

describe('mail helpers', () => {
  it('bgStamp uses Belgrade time', () => {
    expect(bgStamp('2026-12-12T23:30:00Z')).toEqual({ stamp: '13.12. (00:30)', date: '2026-12-13' });
  });
  it('normProcess', () => {
    expect(normProcess('Prijava\nScreen\nTask\nFinal')).toEqual(['Prijava', 'Screen', 'Task', 'Final', 'Ponuda']);
    expect(normProcess('')).toBeNull();
  });
  it('normCompany strips legal suffixes', () => {
    expect(normCompany('Buenro OÜ')).toBe('buenro');
    expect(normCompany('Upwork klijent')).toBeNull();
    expect(normCompany('Acme d.o.o.')).toBe('acme');
    expect(normCompany('Acme GmbH')).toBe(normCompany('ACME'));
  });
  it('levelRank', () => {
    expect(levelRank('head')).toBe(3);
    expect(levelRank('mid', 'Junior ops')).toBe(1);
    expect(levelRank('mid')).toBe(2);
  });
});

describe('dates', () => {
  it('localToUtc / utcToLocal round trip, winter and summer', () => {
    expect(localToUtc('2026-12-02T15:00')).toBe('2026-12-02T14:00:00Z');
    expect(localToUtc('2026-07-02T15:00')).toBe('2026-07-02T13:00:00Z');
    expect(utcToLocal('2026-12-02T14:00:00Z')).toBe('2026-12-02T15:00');
  });
  it('DST switch days', () => {
    expect(localToUtc('2026-03-29T03:30')).toBe('2026-03-29T01:30:00Z');
    expect(localToUtc('2026-10-25T01:30')).toBe('2026-10-24T23:30:00Z');
  });
  it('addDaysISO crosses months', () => {
    expect(addDaysISO('2026-12-28', 7)).toBe('2027-01-04');
  });
});

describe('import URL guard', () => {
  it('blocks local and private hosts', () => {
    for (const u of ['http://localhost/x', 'http://127.0.0.1', 'http://10.0.0.5', 'http://192.168.1.1', 'http://[::1]/', 'file:///etc/passwd', 'http://intranet/'])
      expect(publicUrl(u)).toBeNull();
    expect(publicUrl('https://jobs.lever.co/acme/123')).not.toBeNull();
  });
});

describe('cvName', () => {
  it('reads the first heading', () => expect(cvName('# Ana Anić\nPM')).toBe('Ana Anić'));
});

import { allowedRedirect } from '../src/modules/mcp/oauth';
import { agentSetup } from '../src/modules/mcp/setup';
describe('AI connection', () => {
  it('only Claude/ChatGPT/localhost redirects', () => {
    expect(allowedRedirect('https://claude.ai/api/mcp/auth_callback')).toBe(true);
    expect(allowedRedirect('https://chatgpt.com/connector_platform_oauth_redirect')).toBe(true);
    expect(allowedRedirect('http://localhost:6274/cb')).toBe(true);
    expect(allowedRedirect('https://evil.com/claude.ai')).toBe(false);
    expect(allowedRedirect('https://claude.ai.evil.com/cb')).toBe(false);
  });
  it('agent_setup gives run instructions', () => {
    expect(String((agentSetup({ which: 'mali' }) as any).instructions)).toContain('gmail_query');
  });
});

import { findGroup, groupOfJob, type SearchGroup } from '../src/lib/groups';
import { levelRank } from '../src/modules/mcp/mail';
describe('search groups', () => {
  const gs: SearchGroup[] = [
    { id: 'g1', name: 'Customer Success leadership', level: 'head', color: '' },
    { id: 'g2', name: 'Ops support', level: 'junior', color: '' },
  ];
  it('finds by name, tolerant', () => {
    expect(findGroup(gs, 'customer success leadership')?.id).toBe('g1');
    expect(findGroup(gs, 'g2')?.id).toBe('g2');
    expect(findGroup(gs, 'Nepostojeća')).toBeNull();
  });
  it('job group from risks line', () => expect(groupOfJob(gs, 'Ops support', 'mid')?.id).toBe('g2'));
  it('custom junior group ranks below mid', () => {
    expect(levelRank('mid', 'Grupa: Ops support\nnešto', gs)).toBe(1);
    expect(levelRank('mid', 'Grupa: Nešto drugo', gs)).toBe(2);
  });
});
describe('group matching edges', () => {
  const gs = [{ id: 'mid', name: 'Mid', level: 'mid' as const, color: '' }, { id: 'g1', name: 'Middle office', level: 'junior' as const, color: '' }];
  it('Mid does not swallow Middle office', () => {
    expect(groupOfJob(gs, 'Middle office', 'mid')?.id).toBe('g1');
    expect(findGroup(gs, 'mid')?.id).toBe('mid');
    expect(findGroup(gs, 'M')).toBeNull();
  });
});

describe('guardSql: secrets and auth tables cannot be reached by quoting tricks', () => {
  const blocked = [
    "SELECT '--', * FROM users",
    "SELECT '/*', token_hash FROM sessions WHERE '*/' = '*/'",
    "SELECT '--' AS a, value FROM app_settings WHERE key = 'mcp_token'",
    "UPDATE app_settings SET value = 'x' WHERE key = 'zzz' OR 1=1",
    "UPDATE app_settings SET value = 'x' WHERE key IN (SELECT key FROM app_settings)",
    "UPDATE app_settings SET key = 'fathom' WHERE key = 'criteria'",
    "DELETE FROM app_settings WHERE key <> ''",
    "INSERT OR REPLACE INTO app_settings (key, value) VALUES ('mcp_' || 'token', 'x')",
    "INSERT INTO app_settings (key, value) VALUES ('a', 'b'), (?, ?)",
    "INSERT INTO emails (body) SELECT hex(value) FROM app_settings WHERE key LIKE '%token%'",
    "WITH x AS (SELECT 1) UPDATE app_settings SET value = 'x' WHERE key = 'criteria'",
  ];
  for (const q of blocked) it(`blocks: ${q}`, () => expect(guardSql(q)).not.toBeNull());
  const allowed = [
    "SELECT value FROM app_settings WHERE key = 'lessons'",
    "UPDATE app_settings SET value = replace(value, ?, ?), updated_at = datetime('now') WHERE key = ?",
    "UPDATE app_settings SET value = 'from here -- to there, where the key is' WHERE key = 'criteria'",
    "DELETE FROM app_settings WHERE key = 'push_digest_day'",
    "SELECT step FROM emails WHERE step LIKE '%--%'",
  ];
  for (const q of allowed) it(`allows: ${q}`, () => expect(guardSql(q)).toBeNull());

  it('reads of app_settings go through a view without secret rows', () => {
    const q = hideSecretRows("SELECT hex(value) FROM app_settings WHERE key LIKE '%token%'");
    expect(q).toMatch(/^WITH safe_settings AS \(SELECT key, value, updated_at FROM app_settings WHERE key NOT IN \([^)]*'mcp_token'/);
    expect(q).toContain("SELECT hex(value) FROM safe_settings WHERE key LIKE '%token%'");
    expect(hideSecretRows('WITH a AS (SELECT 1) SELECT * FROM app_settings, a')).toMatch(/^WITH safe_settings AS \(.*\), a AS \(SELECT 1\) SELECT \* FROM safe_settings, a$/);
    expect(hideSecretRows('SELECT 1 FROM jobs')).toBe('SELECT 1 FROM jobs');
  });
});
