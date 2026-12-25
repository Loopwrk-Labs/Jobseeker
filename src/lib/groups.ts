/**
 * Search groups (13.12.): 1–5 per user, each with its own name and level.
 *
 * Metadata lives in app_settings 'search_groups' (JSON); each group's text in 'criteria_<id>'.
 * The owner's original three groups keep their ids (head, mid, junior) and keys, so nothing moves.
 * A job belongs to a group through the „Grupa: <name>“ line in risks (written by add_job).
 */
export type GroupLevel = 'head' | 'mid' | 'junior';
export interface SearchGroup { id: string; name: string; level: GroupLevel; color: string }

export const MAX_GROUPS = 5;
export const LEVELS: [GroupLevel, string, string][] = [
  ['head', 'Head/Senior', 'Head, Director, Lead i Principal uloge'],
  ['mid', 'Mid', 'Manager, Specialist i Consultant uloge'],
  ['junior', 'Junior', 'Operations, admin i podrška'],
];
export const LEVEL_NAME: Record<GroupLevel, string> = { head: 'Head/Senior', mid: 'Mid', junior: 'Junior' };
export const LEVEL_RANK: Record<GroupLevel, number> = { head: 3, mid: 2, junior: 1 };
const COLORS = ['#4f8cff', 'var(--go)', '#f5a524', '#c084fc', '#f472b6'];

const LEGACY: SearchGroup[] = [
  { id: 'head', name: 'Head/Senior', level: 'head', color: COLORS[0] },
  { id: 'mid', name: 'Mid', level: 'mid', color: COLORS[1] },
  { id: 'junior', name: 'Junior ops/admin', level: 'junior', color: COLORS[2] },
];
const PLACEHOLDER = /nije uključen/i;

export const groupKey = (id: string) => `criteria_${id}`;
export const isGroupId = (id: string) => /^(head|mid|junior|g[1-9])$/.test(id);

function clean(list: unknown): SearchGroup[] {
  if (!Array.isArray(list)) return [];
  const out: SearchGroup[] = [];
  for (const g of list as Partial<SearchGroup>[]) {
    const id = String(g?.id ?? '');
    const name = String(g?.name ?? '').trim().slice(0, 40);
    const level = (['head', 'mid', 'junior'] as const).includes(g?.level as GroupLevel) ? (g!.level as GroupLevel) : 'mid';
    if (!isGroupId(id) || !name || out.some((x) => x.id === id)) continue;
    out.push({ id, name, level, color: String(g?.color || COLORS[out.length % COLORS.length]) });
  }
  return out.slice(0, MAX_GROUPS);
}

/** The user's groups. Without 'search_groups' yet: the legacy three, minus ones left empty in onboarding. */
export async function getGroups(db: D1Database): Promise<SearchGroup[]> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'search_groups'").first<{ value: string }>().catch(() => null);
  if (row?.value) {
    try {
      const g = clean(JSON.parse(row.value));
      if (g.length) return g;
    } catch { /* fall through */ }
  }
  const { results } = await db.prepare("SELECT key, value FROM app_settings WHERE key IN ('criteria_head','criteria_mid','criteria_junior')").all<{ key: string; value: string }>().catch(() => ({ results: [] as { key: string; value: string }[] }));
  const have = new Map((results ?? []).map((r) => [r.key, r.value]));
  const legacy = LEGACY.filter((g) => have.has(groupKey(g.id)) && !PLACEHOLDER.test(have.get(groupKey(g.id)) ?? ''));
  return legacy.length ? legacy : [LEGACY[1]];
}

export async function saveGroups(db: D1Database, groups: SearchGroup[]): Promise<void> {
  await db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('search_groups', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(clean(groups))).run();
}

export function nextGroupId(groups: SearchGroup[]): string {
  for (let i = 1; i <= 9; i++) if (!groups.some((g) => g.id === `g${i}`)) return `g${i}`;
  return 'g9';
}
export const nextColor = (groups: SearchGroup[]) => COLORS.find((c) => !groups.some((g) => g.color === c)) ?? COLORS[groups.length % COLORS.length];

/** The text after the first „Grupa:“ in risks („Mid (AI transformacija)“), or null. Same rule as parseRisks, without parsing the rest. */
export function groupLine(risks: string | null | undefined): string | null {
  const m = /(?:^|\n|[.;]\s+)\s*[-•*]?\s*Grupa\s*:[ \t]*([^\n]*)/.exec(String(risks ?? ''));
  if (!m) return null;
  const v = m[1].trim();
  const end = v.search(/\.\s+[A-ZČĆŠĐŽ]/); // „Junior ops/admin. Onboarding novih…“
  return (end > 0 ? v.slice(0, end) : v).replace(/\.$/, '') || null;
}

/** A name at the start of the text: the whole text, or followed by a non-letter („Mid. Part-time…“), never „Middle…“ for „Mid“. The longest name wins („Product Ops“ before „Product“). */
function byName(groups: SearchGroup[], text: string): SearchGroup | null {
  const t = text.trim().toLowerCase();
  return groups
    .filter((g) => t.startsWith(g.name.toLowerCase()) && !/[\p{L}\p{N}]/u.test(t.charAt(g.name.length)))
    .sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}

/** Group a job belongs to, from its „Grupa: …“ line (see groupLine), else by level. Every list, filter and count uses this one rule. */
export function groupOfJob(groups: SearchGroup[], line: string | null | undefined, level: string): SearchGroup | null {
  const g = String(line ?? '').toLowerCase().trim();
  if (g) {
    const hit = byName(groups, g);
    if (hit) return hit;
    // Only the name itself, not a remark in brackets („Paralelno/Mid (nađeno uz Junior ops/admin)“).
    if (g.split('(')[0].includes('junior')) return groups.find((x) => x.level === 'junior') ?? null;
  }
  return groups.find((x) => x.level === (level === 'head' ? 'head' : 'mid')) ?? null;
}

/** Find a group by the name the agent passes to add_job (tolerant: name, id or legacy title). */
export function findGroup(groups: SearchGroup[], name: string): SearchGroup | null {
  const n = String(name ?? '').trim().toLowerCase();
  if (!n) return null;
  return groups.find((g) => g.name.toLowerCase() === n || g.id === n) ?? byName(groups, n);
}

/** Ids of all jobs in one group (for SQL filters: `id IN (SELECT value FROM json_each(?))`). */
export async function groupJobIds(db: D1Database, groups: SearchGroup[], id: string): Promise<number[]> {
  const { results } = await db.prepare('SELECT id, level, risks FROM jobs').all<{ id: number; level: string; risks: string | null }>();
  return (results ?? []).filter((j) => groupOfJob(groups, groupLine(j.risks), j.level)?.id === id).map((j) => j.id);
}
