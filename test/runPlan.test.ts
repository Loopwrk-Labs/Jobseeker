import { describe, it, expect } from 'vitest';
import { buildRunPlan, runPlanText, signedInOnly, ROTATE_ALL, type PlanPlatform } from '../src/lib/runPlan';

const NOW = new Date('2026-12-24T10:00:00Z');
const P = (name: string, x: Partial<PlanPlatform> = {}): PlanPlatform => ({ name, priority: 2, access: 'public', account: 'none', login: 'no', notes: null, last_checked_at: null, last_job: null, ...x });

describe('run plan', () => {
  it('keeps main and recently useful platforms every run, others take turns, oldest first', () => {
    const rows = [
      P('Main', { priority: 1 }),
      P('Fresh', { last_job: '2026-12-20 07:00:00' }),
      P('Stale', { last_job: '2026-11-20 07:00:00', last_checked_at: '2026-12-23 07:00:00' }),
      ...Array.from({ length: 8 }, (_, i) => P(`R${i}`, { last_checked_at: `2026-12-${10 + i} 07:00:00` })),
      P('Never'),
    ];
    const p = buildRunPlan(rows, NOW);
    expect(p.core.map((x) => x.name)).toEqual(['Main', 'Fresh']);
    expect(p.next).toHaveLength(ROTATE_ALL);
    expect(p.next.map((x) => x.name)).toEqual(['Never', 'R0', 'R1', 'R2', 'R3', 'R4']);
  });
  it('separates platforms that need the signed-in browser and skips unreadable ones', () => {
    const rows = [
      P('Cookie', { login: 'yes' }), P('Session', { access: 'session', login: 'yes' }), P('Mac', { notes: 'SAMO MacBook agent (browser).' }),
      P('Expired', { access: 'session', login: 'expired' }), P('Blocked', { access: 'blocked' }), P('No', { account: 'excluded' }), P('Open'),
    ];
    const p = buildRunPlan(rows, NOW);
    expect(p.next.map((x) => x.name)).toEqual(['Open']);
    expect(p.nextSignedIn.map((x) => x.name)).toEqual(['Cookie', 'Mac', 'Session']);
    expect(p.needsLogin.map((x) => x.name)).toEqual(['Expired']);
    expect(signedInOnly({ access: 'public', login: 'unknown', notes: null })).toBe(false);
    expect(runPlanText(rows, NOW)).toContain('Plan pokretanja');
    expect(runPlanText([], NOW)).toBe('');
  });
});
