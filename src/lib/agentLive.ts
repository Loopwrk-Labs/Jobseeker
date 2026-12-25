import { belgradeDayOf, belgradeDayStartUtc } from './format';

/** Beogradski dani (YYYY-MM-DD) u kojima je agent radio, od datog dana. Dan se računa ovde, jer pomeraj prema UTC-u nije isti zimi i leti. */
export async function agentDaysSince(db: D1Database, day: string): Promise<string[]> {
  const { results } = await db.prepare('SELECT started_at FROM agent_runs WHERE datetime(started_at) >= ?').bind(belgradeDayStartUtc(day)).all<{ started_at: string }>();
  return [...new Set((results ?? []).map((r) => belgradeDayOf(r.started_at)))];
}

// Da li agent upravo radi: svaka proverena platforma ostavlja red u platform_checks, a kraj rada red u agent_runs.
// Radi = poslednja provera je mlađa od 20 minuta i posle nje nije upisan kraj.
const QUIET_MS = 20 * 60e3;
const iso = (at: string) => Date.parse(at.replace(' ', 'T') + (at.includes('Z') ? '' : 'Z'));

export const isLive = (lastCheck: string | null | undefined, now = Date.now()) => !!lastCheck && now - iso(lastCheck) < QUIET_MS;

/** Provere posle poslednjeg upisanog kraja (najviše 3 sata unazad). */
export async function agentLive(db: D1Database): Promise<{ on: boolean; n: number }> {
  const r = await db
    .prepare("SELECT COUNT(DISTINCT platform_id) AS n, MAX(checked_at) AS last FROM platform_checks WHERE checked_at >= datetime('now', '-3 hours') AND checked_at > COALESCE((SELECT MAX(started_at) FROM agent_runs), '')")
    .first<{ n: number; last: string | null }>();
  return { on: isLive(r?.last), n: r?.n ?? 0 };
}

const form = (n: number, one: string, few: string, many: string) => (n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many);
export const liveText = (n: number, en = false) => en ? `Agent is working, ${n} ${n === 1 ? 'platform' : 'platforms'} checked` : `Agent radi, ${form(n, 'proverena', 'proverene', 'provereno')} ${n} ${form(n, 'platforma', 'platforme', 'platformi')}`;
export const doneText = (added: number, en = false) => en ? `Agent finished, ${added} new ${added === 1 ? 'job' : 'jobs'}` : `Agent je završio, ${added} ${form(added, 'nov oglas', 'nova oglasa', 'novih oglasa')}`;
