/**
 * Builds the Spatial Architecture graph from the REAL Jobseeker system: the two Claude agents
 * (AGENT_PROMPTS), the MCP tools they call, the rules they read (criteria, groups, Postupak) and
 * the tables they write. Live numbers come from D1; instructions come from app_settings.
 */
import type { AgentNode, DataEdge, SpatialGraph } from './spatial-types';
import { AGENT_PROMPTS } from '../mcp/setup';
import { getGroups, groupKey } from '../../lib/groups';

const cut = (s: string | null | undefined, n = 4000) => (s ?? '').length > n ? (s ?? '').slice(0, n) + '\n…' : (s ?? '');

/** Sections of Postupak whose heading contains `word` (case-insensitive). */
function section(proc: string, word: string): string {
  const parts = proc.split(/\n(?=# )/);
  return parts.filter((p) => p.split('\n')[0].toLowerCase().includes(word.toLowerCase())).join('\n\n');
}

export async function buildGraph(db: D1Database): Promise<SpatialGraph> {
  const keys = ['criteria', 'procedure', 'profile', 'lessons'];
  const [{ results: settings }, groups, counts, lastRuns, emails, plat] = await Promise.all([
    db.prepare(`SELECT key, value FROM app_settings WHERE key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all<{ key: string; value: string }>(),
    getGroups(db),
    db.prepare("SELECT status, count(*) AS n FROM jobs GROUP BY status").all<{ status: string; n: number }>(),
    db.prepare("SELECT started_at, added, updated, summary FROM agent_runs ORDER BY id DESC LIMIT 2").all<{ started_at: string; added: number; updated: number; summary: string | null }>(),
    db.prepare("SELECT count(*) AS n, max(sent_at) AS last FROM emails").first<{ n: number; last: string | null }>(),
    db.prepare("SELECT count(*) AS n, sum(CASE WHEN last_checked_at > datetime('now','-2 days') THEN 1 ELSE 0 END) AS fresh FROM platforms WHERE in_search = 1").first<{ n: number; fresh: number }>(),
  ]);
  const s = new Map((settings ?? []).map((r) => [r.key, r.value]));
  const proc = s.get('procedure') ?? '';
  const n = new Map((counts.results ?? []).map((r) => [r.status, r.n]));
  const run = lastRuns.results?.[0];
  const groupTexts = await Promise.all(groups.map((g) => db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(groupKey(g.id)).first<{ value: string }>()));

  const nodes: AgentNode[] = [
    {
      id: 'scraper', label: 'Job Scraper', group: 'agent',
      role: 'Veliki agent: pretražuje platforme po grupama pretrage i upisuje nove oglase.',
      sourceRef: [{ kind: 'agent', which: 'veliki' }, { kind: 'table', name: 'platforms' }, { kind: 'tool', name: 'platform_checked' }],
      config: { model: 'podrazumevani (Claude)', schedule: 'radnim danima 7:43', where: 'MacBook, built-in browser', limits: 'do 12 platformi po pokretanju', tools: ['read_rules', 'sql', 'is_known', 'add_job', 'platform_checked', 'log_run'] },
      runtimeState: { status: 'idle', lastRunAt: run?.started_at ?? null, metric: `${plat?.fresh ?? 0}/${plat?.n ?? 0} platformi provereno u 2 dana` },
      instructions: AGENT_PROMPTS.veliki,
    },
    {
      id: 'groups', label: 'Search Groups', group: 'rules',
      role: `Grupe pretrage (${groups.length}): ${groups.map((g) => g.name).join(', ')}.`,
      sourceRef: groups.map((g) => ({ kind: 'setting' as const, key: groupKey(g.id) })),
      config: { groups: groups.map((g) => `${g.name} (${g.level})`) },
      runtimeState: { status: 'idle', metric: `${groups.length} grupa` },
      instructions: cut(groups.map((g, i) => groupTexts[i]?.value ?? '').join('\n\n---\n\n')),
    },
    {
      id: 'filter', label: 'Role Filter', group: 'tool',
      role: 'add_job + is_known: tvrdi filteri, duplikati, Izbačeni, niža pozicija u istoj firmi.',
      sourceRef: [{ kind: 'tool', name: 'add_job' }, { kind: 'tool', name: 'is_known' }, { kind: 'setting', key: 'criteria' }],
      config: { where: 'Worker (MCP), kod', limits: 'fit < 5 ne ulazi; Srbija nepotvrđena → fit najviše 6' },
      runtimeState: { status: 'idle', metric: `${n.get('review') ?? 0} za pregled` },
      instructions: cut(s.get('criteria')),
    },
    {
      id: 'scorer', label: 'Fit Scorer', group: 'agent',
      role: 'Ocena 1–10 po profilu i grupi, legitimnost (ok / oprez / prevara), ATS ključne reči.',
      sourceRef: [{ kind: 'setting', key: 'profile' }, { kind: 'procedure', section: 'Provera legitimnosti' }, { kind: 'setting', key: 'lessons' }],
      config: { where: 'deo velikog agenta', limits: 'fit ≥ 7 dobija paket' },
      runtimeState: { status: 'idle', metric: `${n.get('ready') ?? 0} spremno` },
      instructions: cut(`${section(proc, 'legitimnost')}\n\n${s.get('lessons') ?? ''}`),
    },
    {
      id: 'tailor', label: 'CV Tailor', group: 'agent',
      role: 'Prilagođen CV po nivou grupe (head / mid / junior), uči iz odziva po verziji (cv_stats).',
      sourceRef: [{ kind: 'procedure', section: 'Tekst oglasa, ATS, prilagođen CV i brief' }, { kind: 'tool', name: 'cv_stats' }, { kind: 'table', name: 'cv_versions' }],
      config: { where: 'mali agent (na zahtev) i veliki (paketi)', limits: 'najviše 2 strane, rezultati tačno kao u profilu' },
      runtimeState: { status: 'idle' },
      instructions: cut(section(proc, 'prilagođen cv')),
    },
    {
      id: 'outreach', label: 'Outreach Drafter', group: 'agent',
      role: 'Follow-up poruke i odgovori na odbijenice; samo Gmail NACRTI, šalje korisnik.',
      sourceRef: [{ kind: 'procedure', section: 'Follow-up poruke' }, { kind: 'procedure', section: 'Odbijenice' }],
      config: { where: 'mali agent', limits: 'nikad send; adrese samo javno objavljene' },
      runtimeState: { status: 'idle', metric: `${n.get('applied') ?? 0} čeka odgovor` },
      instructions: cut(`${section(proc, 'follow-up')}\n\n${section(proc, 'odbijenice')}`),
    },
    {
      id: 'mail', label: 'Mail Tracker', group: 'agent',
      role: 'Mali agent: gmail_query → match_email → record_email; status, faza i kockice procesa iz mejlova.',
      sourceRef: [{ kind: 'agent', which: 'mali' }, { kind: 'tool', name: 'match_email' }, { kind: 'tool', name: 'record_email' }],
      config: { model: 'Sonnet 5.5', schedule: 'ručno (Run now) / kod testera 8:20 i 16:20', where: 'cloud', tools: ['gmail_query', 'match_email', 'record_email', 'check_jobs', 'log_run'] },
      runtimeState: { status: 'idle', lastRunAt: emails?.last ?? null, metric: `${emails?.n ?? 0} mejlova u bazi` },
      instructions: AGENT_PROMPTS.mali,
    },
    {
      id: 'gmail', label: 'Gmail', group: 'external',
      role: 'Dolazni i poslati mejlovi o prijavama (čitanje i nacrti, nikad slanje).',
      sourceRef: [{ kind: 'tool', name: 'gmail_query' }],
      config: { where: 'Gmail konektor u Claude-u' },
      runtimeState: { status: 'idle' },
      instructions: '',
    },
    {
      id: 'checks', label: 'Process Watch', group: 'tool',
      role: 'check_jobs: odbijenice na aktivnim oglasima, rokovi, follow-upi, proces bez kockica, niže pozicije.',
      sourceRef: [{ kind: 'tool', name: 'check_jobs' }, { kind: 'procedure', section: 'Proces firme' }],
      config: { where: 'Worker (MCP), kod' },
      runtimeState: { status: 'idle', metric: `${n.get('interview') ?? 0} u intervjuu` },
      instructions: cut(section(proc, 'proces firme')),
    },
    {
      id: 'tracker', label: 'Tracker (D1)', group: 'data',
      role: 'Baza oglasa, prepiske i istorije; Kanban, Danas i statistika je čitaju.',
      sourceRef: [{ kind: 'table', name: 'jobs' }, { kind: 'table', name: 'emails' }, { kind: 'table', name: 'job_events' }],
      config: { where: 'Cloudflare D1, Free plan' },
      runtimeState: { status: 'idle', metric: `${[...n.values()].reduce((a, b) => a + b, 0)} oglasa` },
      instructions: '',
    },
  ];

  const e = (id: string, source: string, target: string, payloadType: string, transformMode: DataEdge['transformMode'], lastPayloadSummary: string, active = true): DataEdge =>
    ({ id, source, target, payloadType, transformMode, active, lastPayloadSummary });
  const edges: DataEdge[] = [
    e('e1', 'groups', 'scraper', 'SearchQuery[]', 'passthrough', `${groups.length} grupa → upiti po platformi`),
    e('e2', 'scraper', 'filter', 'JobCandidate[]', 'filter', run ? `poslednje pokretanje: +${run.added} oglasa` : 'još nema pokretanja'),
    e('e3', 'filter', 'scorer', 'JobCandidate', 'enrich', 'prošli tvrde filtere'),
    e('e4', 'scorer', 'tracker', 'Job', 'persist', `${n.get('review') ?? 0} za pregled · ${n.get('ready') ?? 0} spremno`),
    e('e5', 'tracker', 'tailor', 'Job + description', 'generate', 'fit ≥ 7 ili zahtev „Napravi CV“'),
    e('e6', 'tailor', 'tracker', 'TailoredCV', 'persist', 'cv_tailored + cv_variant'),
    e('e7', 'gmail', 'mail', 'EmailThread[]', 'passthrough', `${emails?.n ?? 0} mejlova zabeleženo`),
    e('e8', 'mail', 'tracker', 'EmailEvent', 'persist', 'status, faza, kockice, Sledeći korak'),
    e('e9', 'tracker', 'checks', 'Job[]', 'filter', `${n.get('applied') ?? 0} poslato · ${n.get('interview') ?? 0} intervju`),
    e('e10', 'checks', 'outreach', 'FollowUpDue', 'generate', 'rok za follow-up ili odbijenica'),
    e('e11', 'outreach', 'gmail', 'GmailDraft', 'generate', 'samo nacrti'),
  ];
  return { generatedAt: new Date().toISOString(), nodes, edges };
}
