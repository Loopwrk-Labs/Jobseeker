// "Agenti i platforme" statistics: which agent finds how many jobs on which platform,
// and how much search effort (queries) that takes. Pure helpers are exported for tests;
// loadAgentStats runs a few aggregate queries (no heavy columns) to stay under the 10 ms CPU limit.

export const AGENTS = ['cloud', 'macbook', 'mali', 'other'] as const;
export type Agent = (typeof AGENTS)[number];
export type AgentKey = Agent | 'unknown';

export const AGENT_LABEL: Record<AgentKey, string> = {
  cloud: 'Cloud',
  macbook: 'MacBook',
  mali: 'Mali (Gmail)',
  other: 'Ostali',
  unknown: 'Nepoznat',
};
export const AGENT_COLOR: Record<AgentKey, string> = {
  cloud: '#4f8cff',
  macbook: '#a970ff',
  mali: '#f5a524',
  other: '#2bb673',
  unknown: '#9aa0a6',
};

/** Tool argument → known agent id, or null. */
export function normAgent(v: unknown): Agent | null {
  const s = String(v ?? '').trim().toLowerCase();
  return (AGENTS as readonly string[]).includes(s) ? (s as Agent) : null;
}

/** Older runs carry no agent: the cloud run starts its summary with [CLOUD], the Gmail check with „Brza Gmail provera“. */
export function agentFromSummary(summary: string | null | undefined): Agent | null {
  const s = String(summary ?? '').trimStart();
  if (/^\[CLOUD\]/i.test(s)) return 'cloud';
  if (/^\**Brza Gmail provera/i.test(s)) return 'mali';
  return null;
}

export const PERIODS = ['7', '30', '90', 'all'] as const;
export type Period = (typeof PERIODS)[number];
export const PERIOD_LABEL: Record<Period, string> = { '7': '7 dana', '30': '30 dana', '90': '90 dana', all: 'Sve' };

/** Queries per check, as preset ranges (inclusive). */
export const QRANGES = [
  { id: '', label: 'Svi', min: null, max: null },
  { id: '0', label: 'Bez upisanog broja', min: null, max: null },
  { id: '1-2', label: '1–2 upita', min: 1, max: 2 },
  { id: '3-5', label: '3–5 upita', min: 3, max: 5 },
  { id: '6-10', label: '6–10 upita', min: 6, max: 10 },
  { id: '11+', label: '11+ upita', min: 11, max: null },
] as const;

export interface Filters {
  period: Period;
  agents: AgentKey[]; // empty = all
  platforms: number[]; // empty = all
  active: boolean; // only platforms in search
  q: string; // QRANGES id
  group: string; // '' = all
  fit: number; // minimum fit, 0 = all
}

const AGENT_KEYS: AgentKey[] = [...AGENTS, 'unknown'];

export function parseFilters(get: (k: string) => string | undefined, getAll: (k: string) => string[]): Filters {
  const period = (PERIODS as readonly string[]).includes(get('period') ?? '') ? (get('period') as Period) : '30';
  const agents = [...new Set(getAll('agent').filter((a) => (AGENT_KEYS as string[]).includes(a)))] as AgentKey[];
  const platforms = [...new Set(getAll('p').map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  const q = QRANGES.some((r) => r.id === get('q')) ? String(get('q')) : '';
  const fit = Math.min(10, Math.max(0, Math.round(Number(get('fit')) || 0)));
  return { period, agents, platforms, active: get('active') === '1', q, group: (get('group') ?? '').slice(0, 80), fit };
}

/** Filters → query string (stable order), with optional overrides. */
export function filterQuery(f: Filters, over: Partial<Filters> = {}): string {
  const x = { ...f, ...over };
  const p = new URLSearchParams();
  if (x.period !== '30') p.set('period', x.period);
  for (const a of x.agents) p.append('agent', a);
  if (x.active) p.set('active', '1');
  for (const id of x.platforms) p.append('p', String(id));
  if (x.q) p.set('q', x.q);
  if (x.group) p.set('group', x.group);
  if (x.fit) p.set('fit', String(x.fit));
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const toggle = <T,>(list: T[], v: T): T[] => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

/** UTC 'YYYY-MM-DD HH:MM:SS' lower bound for a period (null = no bound). */
export function since(period: Period, now = new Date()): string | null {
  if (period === 'all') return null;
  const d = new Date(now.getTime() - Number(period) * 86400000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** SQL fragment for an agent column: 'unknown' means NULL. */
function agentSql(col: string, agents: AgentKey[], binds: unknown[]): string {
  if (!agents.length) return '';
  const known = agents.filter((a) => a !== 'unknown');
  const parts: string[] = [];
  if (known.length) {
    parts.push(`${col} IN (${known.map(() => '?').join(',')})`);
    binds.push(...known);
  }
  if (agents.includes('unknown')) parts.push(`${col} IS NULL`);
  return ` AND (${parts.join(' OR ')})`;
}

function platformSql(col: string, f: Filters, binds: unknown[]): string {
  let s = '';
  if (f.platforms.length) {
    s += ` AND ${col} IN (${f.platforms.map(() => '?').join(',')})`;
    binds.push(...f.platforms);
  }
  if (f.active) s += ` AND ${col} IN (SELECT id FROM platforms WHERE in_search = 1)`;
  return s;
}

export interface JobAgg { platform_id: number | null; agent: string | null; added: number; fit7: number; fit_sum: number; applied: number; iv: number }
export interface CheckAgg { platform_id: number; agent: string | null; checks: number; queries: number; q_known: number; found: number; blocked: number; last: string }
export interface DayAgg { d: string; agent: string | null; added: number; fit7: number }
export interface RunAgg { agent: string | null; runs: number }
export interface PlatformRow { id: number; name: string; in_search: number; last_result: string | null; last_checked_at: string | null; notes: string | null; last_job: string | null; bad: number; checks: number }

export function jobsQuery(f: Filters, now = new Date()): { sql: string; binds: unknown[] } {
  const binds: unknown[] = [];
  let w = "j.source = 'agent'";
  const s = since(f.period, now);
  if (s) { w += ' AND j.created_at >= ?'; binds.push(s); }
  w += agentSql('j.agent', f.agents, binds);
  w += platformSql('j.platform_id', f, binds);
  if (f.group) { w += " AND j.risks LIKE ? ESCAPE '\\'"; binds.push(`Grupa: ${f.group.replace(/[\\%_]/g, (m) => '\\' + m)}%`); }
  if (f.fit) { w += ' AND j.fit >= ?'; binds.push(f.fit); }
  const sql = `SELECT j.platform_id, j.agent, count(*) AS added, sum(j.fit >= 7) AS fit7, sum(coalesce(j.fit,0)) AS fit_sum,
      sum(j.applied_at IS NOT NULL OR j.status IN ('applied','interview','offer')) AS applied,
      sum(j.status IN ('interview','offer') OR EXISTS (SELECT 1 FROM interviews i WHERE i.job_id = j.id)) AS iv
    FROM jobs j WHERE ${w} GROUP BY j.platform_id, j.agent`;
  return { sql, binds };
}

export function daysQuery(f: Filters, now = new Date()): { sql: string; binds: unknown[] } {
  const q = jobsQuery(f, now);
  return {
    sql: q.sql
      .replace(/^SELECT[\s\S]*?FROM jobs j/, 'SELECT date(j.created_at) AS d, j.agent, count(*) AS added, sum(j.fit >= 7) AS fit7 FROM jobs j')
      .replace('GROUP BY j.platform_id, j.agent', 'GROUP BY d, j.agent'),
    binds: q.binds,
  };
}

export function checksQuery(f: Filters, now = new Date()): { sql: string; binds: unknown[] } {
  const binds: unknown[] = [];
  let w = "c.result <> 'login'"; // a skipped login wall is neither a check nor a block
  const s = since(f.period, now);
  if (s) { w += ' AND c.checked_at >= ?'; binds.push(s); }
  w += agentSql('c.agent', f.agents, binds);
  w += platformSql('c.platform_id', f, binds);
  const r = QRANGES.find((x) => x.id === f.q);
  if (r?.id === '0') w += ' AND c.queries IS NULL';
  else if (r && r.id) {
    if (r.min != null) { w += ' AND c.queries >= ?'; binds.push(r.min); }
    if (r.max != null) { w += ' AND c.queries <= ?'; binds.push(r.max); }
  }
  const sql = `SELECT c.platform_id, c.agent, count(*) AS checks, coalesce(sum(c.queries),0) AS queries, sum(c.queries IS NOT NULL) AS q_known,
      coalesce(sum(c.found),0) AS found, sum(c.result IN ('blocked','error')) AS blocked, max(c.checked_at) AS last
    FROM platform_checks c WHERE ${w} GROUP BY c.platform_id, c.agent`;
  return { sql, binds };
}

export function runsQuery(f: Filters, now = new Date()): { sql: string; binds: unknown[] } {
  const binds: unknown[] = [];
  let w = '1 = 1';
  const s = since(f.period, now);
  if (s) { w += ' AND started_at >= ?'; binds.push(s); }
  w += agentSql('agent', f.agents, binds);
  return { sql: `SELECT agent, count(*) AS runs FROM agent_runs WHERE ${w} GROUP BY agent`, binds };
}

export function platformsQuery(f: Filters, now = new Date()): { sql: string; binds: unknown[] } {
  const s = since(f.period, now);
  return {
    sql: `SELECT p.id, p.name, p.in_search, p.last_result, p.last_checked_at, p.notes,
        (SELECT max(j.created_at) FROM jobs j WHERE j.platform_id = p.id AND j.source = 'agent') AS last_job,
        (SELECT count(*) FROM platform_checks c WHERE c.platform_id = p.id AND c.result IN ('blocked','error')${s ? ' AND c.checked_at >= ?' : ''}) AS bad,
        (SELECT count(*) FROM platform_checks c WHERE c.platform_id = p.id AND c.result <> 'login'${s ? ' AND c.checked_at >= ?' : ''}) AS checks
      FROM platforms p ORDER BY p.name COLLATE NOCASE`,
    binds: s ? [s, s] : [],
  };
}

const key = (a: string | null): AgentKey => ((AGENT_KEYS as string[]).includes(a ?? '') ? (a as AgentKey) : 'unknown');

export interface PlatformStat {
  id: number | null;
  name: string;
  by: Partial<Record<AgentKey, { added: number; fit7: number }>>;
  added: number; fit7: number; applied: number; iv: number;
  checks: number; queries: number; qKnown: number; found: number; blocked: number;
  perQuery: number | null; // added jobs per query (only when queries were recorded)
}

/** Merge job and check aggregates per platform. */
export function byPlatform(jobs: JobAgg[], checks: CheckAgg[], names: Map<number, string>): PlatformStat[] {
  const m = new Map<string, PlatformStat>();
  const get = (id: number | null) => {
    const k = String(id ?? 'null');
    let s = m.get(k);
    if (!s) {
      s = { id, name: id == null ? 'Nepoznata platforma' : names.get(id) ?? `#${id}`, by: {}, added: 0, fit7: 0, applied: 0, iv: 0, checks: 0, queries: 0, qKnown: 0, found: 0, blocked: 0, perQuery: null };
      m.set(k, s);
    }
    return s;
  };
  for (const j of jobs) {
    const s = get(j.platform_id);
    const a = key(j.agent);
    const b = (s.by[a] ??= { added: 0, fit7: 0 });
    b.added += j.added; b.fit7 += j.fit7 ?? 0;
    s.added += j.added; s.fit7 += j.fit7 ?? 0; s.applied += j.applied ?? 0; s.iv += j.iv ?? 0;
  }
  for (const c of checks) {
    const s = get(c.platform_id);
    s.checks += c.checks; s.queries += c.queries; s.qKnown += c.q_known; s.found += c.found; s.blocked += c.blocked;
  }
  for (const s of m.values()) s.perQuery = s.queries > 0 ? s.added / s.queries : null;
  return [...m.values()].sort((a, b) => b.added - a.added || b.found - a.found || a.name.localeCompare(b.name));
}

export interface AgentStat { agent: AgentKey; runs: number; checks: number; queries: number; found: number; added: number; fit7: number; fitAvg: number | null; blocked: number; platforms: number }

export function byAgent(jobs: JobAgg[], checks: CheckAgg[], runs: RunAgg[]): AgentStat[] {
  const m = new Map<AgentKey, AgentStat & { fitSum: number; plats: Set<number> }>();
  const get = (a: string | null) => {
    const k = key(a);
    let s = m.get(k);
    if (!s) { s = { agent: k, runs: 0, checks: 0, queries: 0, found: 0, added: 0, fit7: 0, fitAvg: null, blocked: 0, platforms: 0, fitSum: 0, plats: new Set() }; m.set(k, s); }
    return s;
  };
  for (const r of runs) get(r.agent).runs += r.runs;
  for (const c of checks) { const s = get(c.agent); s.checks += c.checks; s.queries += c.queries; s.found += c.found; s.blocked += c.blocked; s.plats.add(c.platform_id); }
  for (const j of jobs) { const s = get(j.agent); s.added += j.added; s.fit7 += j.fit7 ?? 0; s.fitSum += j.fit_sum ?? 0; }
  return AGENT_KEYS.filter((k) => m.has(k)).map((k) => {
    const { fitSum, plats, ...s } = m.get(k)!;
    return { ...s, fitAvg: s.added ? fitSum / s.added : null, platforms: plats.size };
  });
}

/** Time buckets: daily for ≤ 30 days, weekly (Monday) otherwise. */
export function buckets(f: Filters, days: DayAgg[], now = new Date()): { label: string; start: string; v: Partial<Record<AgentKey, number>>; fit7: number }[] {
  const daily = f.period === '7' || f.period === '30';
  const first = f.period === 'all' ? (days.map((d) => d.d).sort()[0] ?? now.toISOString().slice(0, 10)) : new Date(now.getTime() - Number(f.period) * 86400000).toISOString().slice(0, 10);
  const startOf = (iso: string) => {
    if (daily) return iso;
    const x = new Date(iso + 'T12:00:00Z');
    x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
    return x.toISOString().slice(0, 10);
  };
  const out: { label: string; start: string; v: Partial<Record<AgentKey, number>>; fit7: number }[] = [];
  const end = now.toISOString().slice(0, 10);
  let cur = startOf(first);
  for (let i = 0; cur <= end && i < 400; i++) {
    out.push({ label: `${cur.slice(8, 10)}.${cur.slice(5, 7)}.`, start: cur, v: {}, fit7: 0 });
    const x = new Date(cur + 'T12:00:00Z');
    x.setUTCDate(x.getUTCDate() + (daily ? 1 : 7));
    cur = x.toISOString().slice(0, 10);
  }
  const idx = new Map(out.map((b, i) => [b.start, i]));
  for (const d of days) {
    const i = idx.get(startOf(d.d));
    if (i == null) continue;
    const a = key(d.agent);
    out[i].v[a] = (out[i].v[a] ?? 0) + d.added;
    out[i].fit7 += d.fit7 ?? 0;
  }
  return out;
}

/** Days between a UTC timestamp and now (null if never). */
export function daysSince(ts: string | null, now = new Date()): number | null {
  if (!ts) return null;
  const t = Date.parse(ts.replace(' ', 'T') + (ts.length <= 10 ? 'T00:00:00Z' : 'Z'));
  return Number.isNaN(t) ? null : Math.floor((now.getTime() - t) / 86400000);
}

/** A platform in search that has brought nothing for 14+ days although it was checked in that time. */
export function removalCandidate(p: PlatformRow, now = new Date()): boolean {
  if (!p.in_search) return false;
  const lastJob = daysSince(p.last_job, now);
  const lastCheck = daysSince(p.last_checked_at, now);
  return lastCheck != null && lastCheck <= 14 && (lastJob == null || lastJob >= 14);
}
