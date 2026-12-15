import { describe, it, expect } from 'vitest';
import { validateAnalysis, gapReport, evalKnockout, cleanFacts, factsMarkdown, missingFacts, type JobAnalysis } from '../src/lib/gaps';

const base = {
  must: [
    { text: '5+ years in implementation', kind: 'experience', terms: ['implementation', 'deployments'], quote: '5+ years leading implementations' },
    { text: 'Salesforce', kind: 'tool', terms: ['Salesforce'] },
    { text: 'Team leadership', kind: 'skill', terms: ['team leadership', 'led teams'] },
  ],
  nice: [{ text: 'Hospitality domain', kind: 'domain', terms: ['hospitality'] }],
  years_min: 5,
  knockout: { location: 'EU/EEA only', languages: ['English', 'German'], salary: { max: 60000, currency: 'eur', period: 'year' }, contract: 'Full-time employee' },
};

describe('validateAnalysis', () => {
  it('accepts and cleans a good analysis', () => {
    const a = validateAnalysis(base) as JobAnalysis;
    expect(typeof a).toBe('object');
    expect(a.must).toHaveLength(3);
    expect(a.knockout.salary?.currency).toBe('EUR');
  });
  it('rejects missing must, bad kind, empty terms, bad date', () => {
    expect(validateAnalysis({ must: [] })).toMatch(/must/);
    expect(validateAnalysis({ must: [{ text: 'x', kind: 'nope', terms: ['x'] }] })).toMatch(/kind/);
    expect(validateAnalysis({ must: [{ text: 'x', kind: 'tool', terms: [] }] })).toMatch(/terms/);
    expect(validateAnalysis({ ...base, posted_at: '14.12.2026' })).toMatch(/posted_at/);
    expect(validateAnalysis(null)).toMatch(/objekat/);
  });
});

describe('gapReport', () => {
  const a = validateAnalysis(base) as JobAnalysis;
  it('splits must into cv / profile / none', () => {
    const r = gapReport(a, 'Led teams of 12. Managed 40 deployments.', 'Tools: Salesforce, Jira', {});
    expect(r.mustTotal).toBe(3);
    expect(r.must.map((m) => m.state)).toEqual(['cv', 'profile', 'cv']);
    expect(r.mustHave).toBe(2);
    expect(r.inProfile).toBe(1);
  });
  it('marks a fresh ad (posted within 3 days)', () => {
    const now = Date.parse('2026-12-14T10:00:00Z');
    expect(gapReport({ ...a, posted_at: '2026-12-12' }, '', '', {}, null, now).fresh).toBe(true);
    expect(gapReport({ ...a, posted_at: '2026-12-01' }, '', '', {}, null, now).fresh).toBe(false);
    expect(gapReport({ ...a, posted_at: null }, '', '', {}, '2026-12-13', now).fresh).toBe(true);
  });
});

describe('knockout', () => {
  const a = validateAnalysis(base) as JobAnalysis;
  it('is unknown when the profile has no facts (never guesses)', () => {
    const rows = evalKnockout(a, {});
    expect(rows.every((r) => r.state === 'unknown')).toBe(true);
  });
  it('flags EU-only for Serbia, missing German, low salary cap, employee-only for a contractor, too few years', () => {
    const rows = evalKnockout(a, { location: 'Belgrade, Serbia', languages: 'English C2, Serbian native', salary_min: 70000, salary_currency: 'EUR', salary_period: 'year', contract: 'B2B contractor', years: 3 });
    const by = Object.fromEntries(rows.map((r) => [r.key, r.state]));
    expect(by).toEqual({ location: 'risk', languages: 'risk', salary: 'risk', contract: 'risk', years: 'risk' });
  });
  it('passes worldwide / Europe, known languages, salary above minimum', () => {
    const ok = validateAnalysis({ ...base, years_min: 2, knockout: { location: 'Remote, Europe', languages: ['English'], salary: { min: 80000, max: 100000, currency: 'EUR', period: 'year' }, contract: 'Contractor or employee' } }) as JobAnalysis;
    const rows = evalKnockout(ok, { location: 'Serbia', languages: 'English C2', salary_min: 70000, salary_currency: 'EUR', salary_period: 'year', contract: 'B2B contractor', years: 12 });
    expect(rows.every((r) => r.state === 'ok')).toBe(true);
    const ww = validateAnalysis({ ...base, knockout: { location: 'Worldwide' } }) as JobAnalysis;
    expect(evalKnockout(ww, {})[0].state).toBe('ok');
  });
  it('different currency is unknown, not a guess', () => {
    const x = validateAnalysis({ ...base, knockout: { salary: { max: 50000, currency: 'USD', period: 'year' } } }) as JobAnalysis;
    const s = evalKnockout(x, { salary_min: 70000, salary_currency: 'EUR', salary_period: 'year' }).find((r) => r.key === 'salary')!;
    expect(s.state).toBe('unknown');
  });
});

describe('profile facts', () => {
  it('cleans numbers and lists missing required fields', () => {
    const f = cleanFacts({ location: ' Serbia ', years: '12', salary_min: '70.000', salary_currency: 'eur', junk: 'x' });
    expect(f).toEqual({ location: 'Serbia', years: 12, salary_min: 70000, salary_currency: 'EUR' });
    expect(missingFacts(f).map((x) => x.key)).toEqual(['timezone', 'work_auth', 'languages', 'contract']);
    expect(factsMarkdown(f)).toMatch(/## Uslovi/);
    expect(factsMarkdown({})).toMatch(/Način rada/);
  });
});
