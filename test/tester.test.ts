import { describe, it, expect } from 'vitest';
import { testerPlatforms, type OwnerPlatform } from '../src/lib/testerPlatforms';
import { heuristicCv } from '../src/modules/onboarding/routes';
import { agentSetup } from '../src/modules/mcp/setup';
import { runPlanText } from '../src/lib/runPlan';

const P = (name: string, x: Partial<OwnerPlatform> = {}): OwnerPlatform => ({ name, url: null, search_url: null, kind: 'board', account: 'none', login: 'unknown', access: 'public', priority: 2, in_search: 1, last_result: 'ok', notes: null, ...x });
const OWNER = [
  P('ATS API-ji', { kind: 'ats', access: 'api', priority: 1 }), P('Himalayas', { kind: 'api', access: 'api', priority: 1, notes: 'SAMO MacBook agent (browser).' }), P('Infostud', { priority: 1 }),
  P('Upwork', { kind: 'freelance', access: 'session', login: 'yes', priority: 1 }), P('Quickbase Community', { kind: 'community', access: 'session' }), P('Quickbase Partner Directory', { kind: 'community' }),
  P('LinkedIn', { access: 'blocked' }), P('HelloWorld.rs', { login: 'yes', account: 'active', notes: 'Nalog napravljen 29.11.' }), P('Jobgether'), P('GoFractional', { kind: 'fractional' }), P('GLG', { kind: 'expert', access: 'unknown' }),
  P('Web3.career'), P('PMI Career Center'), P('Landing.Jobs'), P('Reed.co.uk', { last_result: 'blocked' }), P('Remote First Jobs'), P('Bayt', { notes: 'SAMO MacBook agent' }), P('Indeed UAE'), P('Skriveno', { account: 'excluded' }),
];
const on = (w: Parameters<typeof testerPlatforms>[1]) => testerPlatforms(OWNER, w).filter((p) => p.in_search).map((p) => p.name);

describe('platforme testera', () => {
  it('nikad ne prenosi ono što traži prijavu ili browser, ni Alexove beleške', () => {
    const all = testerPlatforms(OWNER, { roles: 'Project Manager', location: 'Beograd, Srbija' });
    for (const n of ['Upwork', 'Himalayas', 'Quickbase Community', 'Quickbase Partner Directory', 'LinkedIn', 'GLG', 'Reed.co.uk', 'Bayt', 'Skriveno']) expect(all.map((p) => p.name)).not.toContain(n);
    expect(all.find((p) => p.name === 'HelloWorld.rs')).toMatchObject({ access: 'public', notes: null });
  });
  it('bira po ulozi, mestu i ugovoru', () => {
    expect(on({ roles: 'Project Manager', location: 'Beograd, Srbija' })).toEqual(['ATS API-ji', 'Infostud', 'HelloWorld.rs', 'Jobgether', 'PMI Career Center']);
    expect(on({ roles: 'Customer Support Specialist', location: 'Novi Sad, Srbija' })).toEqual(['ATS API-ji', 'Infostud', 'Jobgether', 'Remote First Jobs']);
    expect(on({ roles: 'Frontend Developer', location: 'Berlin, Germany' })).toEqual(['ATS API-ji', 'Jobgether', 'Landing.Jobs']);
    expect(on({ roles: 'COO', contracts: ['fractional'], countries: 'UAE', location: 'Beograd' })).toEqual(expect.arrayContaining(['GoFractional', 'Indeed UAE']));
    expect(on({ roles: 'Web3 community manager', avoid: 'crypto', location: 'Beograd' })).not.toContain('Web3.career');
  });
  it('za hibrid su srpski sajtovi glavni', () => {
    const l = testerPlatforms(OWNER, { roles: 'QA tester', workMode: 'hybrid', location: 'Beograd' });
    expect(l.find((p) => p.name === 'HelloWorld.rs')?.priority).toBe(1);
  });
});

describe('CV u uvodu', () => {
  const cv = ['# Petar Petrović', '', 'Koordinator prodaje · Novi Sad, Srbija · petar@example.com', '', '**Radno iskustvo Koordinator prodaje — Primer d.o.o. — 2020 – danas**', '', '- Povećao prodaju za 35% za godinu dana.', '', '**Agent podrške — Test d.o.o. — 2017 – 2020**', '', '- Rešavao oko 40 upita dnevno.'].join('\n');
  it('naslov sekcije ne postaje deo uloge', () => {
    expect(heuristicCv(cv).roles?.split('\n')).toEqual(['Koordinator prodaje', 'Agent podrške']);
  });
  it('godine: rečju, i bez godina školovanja', () => {
    expect(heuristicCv('# A B\nImam osam godina iskustva u prodaji.\n').years).toBe('8');
    const y = new Date().getFullYear();
    expect(heuristicCv('# A B\n\n## Radno iskustvo\n\n### Agent — X — 2020 – danas\n\n## Obrazovanje\n\nFakultet, 2005 – 2010\n').years).toBe(String(y - 2020));
  });
});

describe('podešavanje agenata', () => {
  it('posle podešavanja sledi prvo pokretanje, a provera javlja stanje', () => {
    expect(JSON.stringify(agentSetup({}))).toContain('which=\\"prvi\\"');
    expect(String(agentSetup({ which: 'prvi' }).instructions)).toContain('najviše 4 platforme');
    expect(String(agentSetup({ which: 'provera' }).instructions)).toContain('gmail=true/false');
  });
  it('plan testera ne pominje tuđi browser', () => {
    const rows = testerPlatforms(OWNER, { roles: 'Project Manager', location: 'Beograd' }).filter((p) => p.in_search).map((p) => ({ ...p, account: 'none', login: 'unknown', last_checked_at: null, last_job: null }));
    expect(runPlanText(rows)).not.toMatch(/MacBook|Quickbase/);
  });
});
