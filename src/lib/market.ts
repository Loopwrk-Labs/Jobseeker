/**
 * "Šta tržište traži": which ATS keywords keep coming up in job ads, and how visible each one is in the
 * main CV. Suggests to bring forward skills Alex has (CV/profile/STAR) but shows weakly, and flags
 * in-demand skills he has not written down anywhere — those are never added automatically.
 */
import { stripRich } from './richText';
import { variantsFor } from './ats';

export type KwState = 'prominent' | 'tools' | 'body' | 'missing';
export interface KwRow { kw: string; n: number; share: number; state: KwState; inProfile: boolean; jobs: number[] }

const isWord = (ch: string | undefined) => !!ch && /[a-z0-9\u00C0-\u024F]/i.test(ch);
/** True if any variant occurs in the (already lowercased) text as a whole word. Plain indexOf — cheap on the 10 ms CPU budget. */
function has(text: string, terms: string[]): boolean {
  for (const t0 of terms) {
    const t = t0.toLowerCase();
    if (!t) continue;
    let i = text.indexOf(t);
    while (i >= 0) {
      if (!isWord(text[i - 1]) && !isWord(text[i + t.length])) return true;
      i = text.indexOf(t, i + 1);
    }
  }
  return false;
}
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

export async function marketDemand(db: D1Database, limit = 60): Promise<{ rows: KwRow[]; ads: number; cvName: string | null; added: { item: string; n: number }[] }> {
  const [jobs, cv, prof, stories, tailored] = await Promise.all([
    db.prepare('SELECT id, ats_keywords FROM jobs WHERE ats_keywords IS NOT NULL ORDER BY found_at DESC, id DESC LIMIT ?').bind(limit).all<{ id: number; ats_keywords: string }>(),
    db.prepare('SELECT name, content FROM cv_versions ORDER BY is_default DESC, updated_at DESC LIMIT 1').first<{ name: string; content: string | null }>(),
    db.prepare("SELECT value FROM app_settings WHERE key = 'profile'").first<{ value: string }>(),
    db.prepare("SELECT group_concat(COALESCE(situation,'')||' '||COALESCE(task,'')||' '||COALESCE(action,'')||' '||COALESCE(result,''), ' ') AS t FROM stories WHERE COALESCE(status,'') <> 'draft'").first<{ t: string | null }>(),
    // only the Key competencies block of each tailored CV, not the whole document
    db.prepare("SELECT substr(cv_tailored, instr(lower(cv_tailored), '## key competencies'), 1200) AS c FROM jobs WHERE cv_tailored IS NOT NULL AND instr(lower(cv_tailored), '## key competencies') > 0 ORDER BY cv_tailored_at DESC LIMIT 15").all<{ c: string }>(),
  ]);
  const ads = jobs.results ?? [];
  const count = new Map<string, { label: string; n: number }>();
  for (const j of ads) {
    const seen = new Set<string>();
    for (const raw of j.ats_keywords.split(/[,;\n]/)) {
      const k = norm(raw);
      if (k.length < 2 || k.length > 40 || seen.has(k) || SKIP.test(k)) continue;
      seen.add(k);
      const e = count.get(k);
      if (e) e.n++; else count.set(k, { label: raw.trim(), n: 1 });
    }
  }
  const md = (cv?.content ?? '').toLowerCase();
  const s = sections(md);
  const knowledge = `${(prof?.value ?? '').toLowerCase()}\n${stripRich(stories?.t ?? '').toLowerCase()}`;
  // Only the 30 most-asked keywords get checked against the CV.
  const top = [...count.values()].sort((a, b) => b.n - a.n).slice(0, 30);
  const rows: KwRow[] = top.map(({ label, n }) => {
    const v = variantsFor(label);
    const state: KwState = has(s.top, v) ? 'prominent' : has(s.tools, v) ? 'tools' : has(s.body, v) ? 'body' : 'missing';
    return { kw: label, n, share: ads.length ? n / ads.length : 0, state, inProfile: state !== 'missing' || has(knowledge, v), jobs: [] };
  });

  // Competencies the agent keeps adding to tailored CVs that the main CV doesn't have.
  const baseComp = new Set(compItems(cv?.content ?? '').map(norm));
  const added = new Map<string, number>();
  for (const t of tailored.results ?? []) for (const it of compItems(t.c + '\n## end')) { const k = norm(it); if (!baseComp.has(k)) added.set(it, (added.get(it) ?? 0) + 1); }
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
