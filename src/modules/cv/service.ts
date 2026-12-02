import type { JobRow } from '../../types';

export interface CvSource {
  markdown: string;
  origin: 'tailored' | 'version' | 'default';
  versionName: string | null;
}

/** The CV that goes with a job: its tailored CV, else the chosen CV version, else the default one. */
export async function cvFor(db: D1Database, job: JobRow): Promise<CvSource | null> {
  if (job.cv_tailored?.trim()) return { markdown: job.cv_tailored, origin: 'tailored', versionName: null };
  const row = job.cv_version_id
    ? await db.prepare('SELECT name, content FROM cv_versions WHERE id = ?').bind(job.cv_version_id).first<{ name: string; content: string | null }>()
    : null;
  if (row?.content?.trim()) return { markdown: row.content, origin: 'version', versionName: row.name };
  const def = await db
    .prepare('SELECT name, content FROM cv_versions WHERE content IS NOT NULL ORDER BY is_default DESC, id LIMIT 1')
    .first<{ name: string; content: string }>();
  return def?.content?.trim() ? { markdown: def.content, origin: 'default', versionName: def.name } : null;
}

export interface CvLinkRow {
  id: number;
  token: string;
  job_id: number | null;
  label: string | null;
  active: number;
  views: number;
  last_view_at: string | null;
  notified_at: string | null;
  created_at: string;
}

export async function jobCvLinks(db: D1Database, jobId: number): Promise<CvLinkRow[]> {
  const { results } = await db.prepare('SELECT * FROM cv_links WHERE job_id = ? ORDER BY id DESC').bind(jobId).all<CvLinkRow>();
  return results ?? [];
}

export function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
