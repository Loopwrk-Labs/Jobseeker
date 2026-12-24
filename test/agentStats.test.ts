import { describe, it, expect } from 'vitest';
import {
  normAgent, agentFromSummary, parseFilters, filterQuery, since, jobsQuery, checksQuery, daysQuery,
  byPlatform, byAgent, buckets, removalCandidate, type Filters,
} from '../src/lib/agentStats';

const NOW = new Date('2026-12-22T10:00:00Z');
const F = (q: Record<string, string | string[]>): Filters =>
  parseFilters((k) => (Array.isArray(q[k]) ? (q[k] as string[])[0] : (q[k] as string | undefined)), (k) => (q[k] == null ? [] : Array.isArray(q[k]) ? (q[k] as string[]) : [q[k] as string]));

describe('agent ids', () => {
  it('normAgent accepts only known agents', () => {
    expect(normAgent('Cloud')).toBe('cloud');
    expect(normAgent('macbook')).toBe('macbook');
    expect(normAgent('chatgpt')).toBeNull();
    expect(normAgent(undefined)).toBeNull();
  });
  it('agentFromSummary reads the old summary prefixes', () => {
    expect(agentFromSummary('[CLOUD] Zakazano pokretanje')).toBe('cloud');
    expect(agentFromSummary('**Brza Gmail provera** (upit: …)')).toBe('mali');
    expect(agentFromSummary('Brza Gmail provera: ništa novo')).toBe('mali');
    expect(agentFromSummary('**Dopunska pretraga**')).toBeNull();
  });
});

describe('filters', () => {
  it('defaults and round trip', () => {
    const f = F({});
    expect(f).toEqual({ period: '30', agents: [], platforms: [], active: false, q: '', group: '', fit: 0 });
    expect(filterQuery(f)).toBe('');
    const g = F({ period: '90', agent: ['cloud', 'bogus', 'cloud'], p: ['3', 'x', '7'], q: '3-5', fit: '7', active: '1', group: 'Mid' });
    expect(g).toEqual({ period: '90', agents: ['cloud'], platforms: [3, 7], active: true, q: '3-5', group: 'Mid', fit: 7 });
    expect(filterQuery(g)).toBe('?period=90&agent=cloud&active=1&p=3&p=7&q=3-5&group=Mid&fit=7');
    expect(filterQuery(g, { platforms: [] })).toBe('?period=90&agent=cloud&active=1&q=3-5&group=Mid&fit=7');
  });
  it('invalid values fall back', () => {
    expect(F({ period: '5', q: '99', fit: '42' })).toMatchObject({ period: '30', q: '', fit: 10 });
  });
  it('since', () => {
    expect(since('7', NOW)).toBe('2026-12-15 10:00:00');
    expect(since('all', NOW)).toBeNull();
  });
});

describe('SQL builders', () => {
  it('jobs: agent incl. unknown, platforms, group with LIKE escaping, fit', () => {
    const q = jobsQuery(F({ agent: ['cloud', 'unknown'], p: '4', group: 'AI_100%', fit: '7' }), NOW);
    expect(q.sql).toContain("j.source = 'agent'");
    expect(q.sql).toContain('(j.agent IN (?) OR j.agent IS NULL)');
    expect(q.sql).toContain('j.platform_id IN (?)');
    expect(q.binds).toEqual(['2026-11-22 10:00:00', 'cloud', 4, 'Grupa: AI\\_100\\%%', 7]);
  });
  it('checks: query ranges', () => {
    expect(checksQuery(F({ q: '3-5' }), NOW).binds).toEqual(['2026-11-22 10:00:00', 3, 5]);
    expect(checksQuery(F({ q: '11+', period: 'all' }), NOW).binds).toEqual([11]);
    expect(checksQuery(F({ q: '0' }), NOW).sql).toContain('c.queries IS NULL');
    expect(checksQuery(F({ active: '1' }), NOW).sql).toContain('in_search = 1');
  });
  it('days query groups by date', () => {
    const q = daysQuery(F({}), NOW);
    expect(q.sql).toMatch(/^SELECT date\(j\.created_at\) AS d/);
    expect(q.sql).toContain('GROUP BY d, j.agent');
  });
});

describe('skipped login walls', () => {
  it('are not counted as checks or blocks', () => {
    expect(checksQuery(F({}), NOW).sql).toContain("c.result <> 'login'");
    expect(checksQuery(F({}), NOW).sql).toContain("c.result IN ('blocked','error')");
  });
});

describe('aggregation', () => {
  const names = new Map([[1, 'Himalayas'], [2, 'Remotive']]);
  const jobs = [
    { platform_id: 1, agent: 'macbook', added: 4, fit7: 2, fit_sum: 26, applied: 1, iv: 0 },
    { platform_id: 1, agent: 'cloud', added: 1, fit7: 0, fit_sum: 5, applied: 0, iv: 0 },
    { platform_id: 2, agent: null, added: 2, fit7: 1, fit_sum: 13, applied: 1, iv: 1 },
    { platform_id: null, agent: 'cloud', added: 1, fit7: 1, fit_sum: 7, applied: 0, iv: 0 },
  ];
  const checks = [
    { platform_id: 1, agent: 'macbook', checks: 2, queries: 20, q_known: 2, found: 30, blocked: 0, last: '2026-12-21' },
    { platform_id: 1, agent: 'cloud', checks: 2, queries: 0, q_known: 0, found: 0, blocked: 2, last: '2026-12-21' },
    { platform_id: 2, agent: 'cloud', checks: 1, queries: 5, q_known: 1, found: 3, blocked: 0, last: '2026-12-20' },
  ];
  it('byPlatform merges jobs and checks', () => {
    const p = byPlatform(jobs, checks, names);
    expect(p.map((x) => x.name)).toEqual(['Himalayas', 'Remotive', 'Nepoznata platforma']);
    expect(p[0]).toMatchObject({ added: 5, fit7: 2, checks: 4, queries: 20, blocked: 2, perQuery: 0.25 });
    expect(p[0].by).toEqual({ macbook: { added: 4, fit7: 2 }, cloud: { added: 1, fit7: 0 } });
    expect(p[1].by).toEqual({ unknown: { added: 2, fit7: 1 } });
    expect(p[2].perQuery).toBeNull();
  });
  it('byAgent: runs, average fit, distinct platforms', () => {
    const a = byAgent(jobs, checks, [{ agent: 'cloud', runs: 3 }, { agent: 'macbook', runs: 2 }, { agent: 'mali', runs: 5 }]);
    expect(a.map((x) => x.agent)).toEqual(['cloud', 'macbook', 'mali', 'unknown']);
    expect(a[0]).toMatchObject({ runs: 3, added: 2, fit7: 1, fitAvg: 6, platforms: 2, blocked: 2, queries: 5 });
    expect(a[1]).toMatchObject({ runs: 2, added: 4, fitAvg: 6.5, platforms: 1 });
    expect(a[2]).toMatchObject({ runs: 5, added: 0, fitAvg: null });
  });
  it('buckets: daily for 7 days, weekly for 90', () => {
    const days = [{ d: '2026-12-21', agent: 'cloud', added: 2, fit7: 1 }, { d: '2026-12-16', agent: 'macbook', added: 3, fit7: 0 }];
    const d7 = buckets(F({ period: '7' }), days, NOW);
    expect(d7.length).toBe(8);
    expect(d7.at(-2)).toMatchObject({ start: '2026-12-21', v: { cloud: 2 }, fit7: 1 });
    const w = buckets(F({ period: '90' }), days, NOW);
    expect(w.every((b) => new Date(b.start + 'T12:00:00Z').getUTCDay() === 1)).toBe(true);
    expect(w.at(-1)).toMatchObject({ start: '2026-12-21', v: { cloud: 2 } });
    expect(w.at(-2)).toMatchObject({ start: '2026-12-14', v: { macbook: 3 } });
  });
  it('removal candidates', () => {
    const base = { id: 1, name: 'X', in_search: 1, last_result: 'empty', notes: null, bad: 0, checks: 3 };
    expect(removalCandidate({ ...base, last_checked_at: '2026-12-20 07:00:00', last_job: '2026-11-30 07:00:00' }, NOW)).toBe(true);
    expect(removalCandidate({ ...base, last_checked_at: '2026-12-20 07:00:00', last_job: '2026-12-18 07:00:00' }, NOW)).toBe(false);
    expect(removalCandidate({ ...base, last_checked_at: '2026-11-01 07:00:00', last_job: null }, NOW)).toBe(false);
    expect(removalCandidate({ ...base, in_search: 0, last_checked_at: '2026-12-20 07:00:00', last_job: null }, NOW)).toBe(false);
  });
});
