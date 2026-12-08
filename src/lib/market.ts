/**
 * "Šta tržište traži": which ATS keywords keep coming up in job ads, and how visible each one is in the
 * main CV. Suggests to bring forward skills Alex has (CV/profile/STAR) but shows weakly, and flags
 * in-demand skills he has not written down anywhere — those are never added automatically.
 */
import { variantsFor } from './ats';

export type KwState = 'prominent' | 'tools' | 'body' | 'missing';
export interface KwRow { kw: string; n: number; share: number; state: KwState; inProfile: boolean; jobs: number[] }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const rx = (terms: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${terms.map(esc).join('|')})(?![\\p{L}\\p{N}])`, 'iu');
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

/** Generic words that say nothing on their own. */
const SKIP = /^(saas|b2b|english|communication|ai tools|stakeholders?|remote|teamwork|leadership)$/i;

function sections(md: string) {
  const lower = md.replace(/\r/g, '');
  const idxTools = lower.search(/^##\s*tools/im);
  const idxExp = lower.search(/^##\s*experience/im);
  const top = lower.slice(0, idxTools > 0 ? idxTools : idxExp > 0 ? idxExp : Math.min(lower.length, 2500)); // headline, summary, competencies
  const tools = idxTools > 0 ? lower.slice(idxTools, idxExp > idxTools ? idxExp : undefined) : '';
  const body = idxExp > 0 ? lower.slice(idxExp) : '';
  return { top, tools, body };
}

export async function marketDemand(db: D1Database, limit = 80): Promise<{ rows: KwRow[]; ads: number; cvName: string | null; added: { item: string; n: number }[] }> {
  const [jobs, cv, prof, stories, tailored] = await Promise.all([
    db.prepare('SELECT id, ats_keywords FROM jobs WHERE ats_keywords IS NOT NULL ORDER BY found_at DESC, id DESC LIMIT ?').bind(limit).all<{ id: number; ats_keywords: string }>(),
    db.prepare('SELECT name, content FROM cv_versions ORDER BY is_default DESC, updated_at DESC LIMIT 1').first<{ name: string; content: string | null }>(),
    db.prepare("SELECT value FROM app_settings WHERE key = 'profile'").first<{ value: string }>(),
    db.prepare("SELECT COALESCE(situation,'')||' '||COALESCE(task,'')||' '||COALESCE(action,'')||' '||COALESCE(result,'') AS t FROM stories WHERE COALESCE(status,'') <> 'draft'").all<{ t: string }>(),
    db.prepare('SELECT cv_tailored FROM jobs WHERE cv_tailored IS NOT NULL ORDER BY cv_tailored_at DESC LIMIT 30').all<{ cv_tailored: string }>(),
  ]);
  const ads = jobs.results ?? [];
  const count = new Map<string, { label: string; jobs: Set<number> }>();
  for (const j of ads) {
    for (const raw of j.ats_keywords.split(/[,;\n]/)) {
      const k = norm(raw);
      if (k.length < 2 || k.length > 40 || SKIP.test(k)) continue;
      const e = count.get(k) ?? { label: raw.trim(), jobs: new Set<number>() };
      e.jobs.add(j.id);
      count.set(k, e);
    }
  }
  const md = cv?.content ?? '';
  const s = sections(md);
  const knowledge = `${prof?.value ?? ''}\n${(stories.results ?? []).map((x) => x.t).join('\n')}\n${md}`;
  const rows: KwRow[] = [...count.values()].map(({ label, jobs: js }) => {
    const r = rx(variantsFor(label));
    const state: KwState = r.test(s.top) ? 'prominent' : r.test(s.tools) ? 'tools' : r.test(s.body) ? 'body' : 'missing';
    return { kw: label, n: js.size, share: ads.length ? js.size / ads.length : 0, state, inProfile: r.test(knowledge), jobs: [...js] };
  }).sort((a, b) => b.n - a.n);

  // Competencies the agent keeps adding to tailored CVs that the main CV doesn't have.
  const baseComp = new Set(compItems(md).map(norm));
  const added = new Map<string, number>();
  for (const t of tailored.results ?? []) for (const it of compItems(t.cv_tailored)) { const k = norm(it); if (!baseComp.has(k)) added.set(it, (added.get(it) ?? 0) + 1); }
  return { rows, ads: ads.length, cvName: cv?.name ?? null, added: [...added.entries()].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([item, n]) => ({ item, n })) };
}

function compItems(md: string): string[] {
  const m = md.replace(/\r/g, '').match(/^##\s*key competencies\s*\n([\s\S]*?)(?=^##\s)/im);
  return m ? m[1].split('\n').filter((l) => /^\s*[-*•]\s/.test(l)).map((l) => l.replace(/^\s*[-*•]\s+/, '').trim()) : [];
}

/** Rows worth acting on: asked for in at least 3 ads (and ~8%), not already in the top of the CV. */
export function suggestions(rows: KwRow[], ads: number): KwRow[] {
  const min = Math.max(3, Math.ceil(ads * 0.08));
  return rows.filter((r) => r.n >= min && r.state !== 'prominent').slice(0, 10);
}
