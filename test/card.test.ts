import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { cardSignals, SIGNAL_ICONS, CARD_LEGEND } from '../src/modules/jobs/card';
import { todayISO, addDaysISO } from '../src/lib/format';
import type { JobRow } from '../src/types';

const t = todayISO();
const J = (x: Partial<JobRow>): JobRow => ({ id: 1, company: 'A', title: 'B', level: 'mid', fit: 7, status: 'review', found_at: t, trust: null, ...x }) as JobRow;
const names = (j: JobRow, x = {}) => cardSignals(j, { pkg: false, ...x }).map((s) => `${s.tone ?? '-'}:${s.name}`);

describe('oznake na kartici', () => {
  it('bez oznaka nema slota', () => expect(names(J({}))).toEqual([]));
  it('prvo čeka tebe, pa pazi, pa dobra vest, pa podaci', () => {
    const l = names(J({ status: 'interview', todo: 'Pošalji test', todo_due: addDaysISO(t, 1), trust: 'ok', process_at: 2 }), { ivAt: new Date(Date.now() + 86400e3).toISOString() });
    expect(l.map((x) => x.split(':')[0])).toEqual(['wait', 'warn', 'good', 'good', '-']);
    expect(l[1]).toBe('warn:Rok je sutra');
  });
  it('prevara je ispred svega, a odbijen oglas ne zove na akciju', () => {
    expect(names(J({ status: 'ready', cv_tailored: '1', trust: 'scam' }))[0]).toBe('warn:Verovatno prevara');
    expect(names(J({ status: 'rejected', todo: 'x', trust: 'scam' }))).toEqual([]);
  });
  it('svaka oznaka ima crtež na strani, a boje su u legendi', () => {
    const src = readFileSync(new URL('../src/modules/jobs/card.tsx', import.meta.url), 'utf8');
    for (const m of src.matchAll(/ add\('(\w+)'/g)) expect(SIGNAL_ICONS, m[1]).toContain(m[1]);
    expect(CARD_LEGEND.map(([m]) => m)).toEqual(expect.arrayContaining(['dot', 'dotw', 'dotg']));
  });
});
