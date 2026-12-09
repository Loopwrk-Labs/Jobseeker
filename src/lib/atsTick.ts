// Hourly: stores the ATS match (CV ↔ ad) per open job, so the Kanban card can show it
// without scanning text on every page view. A few jobs per tick keeps the cron under
// the Free plan CPU limit; new or changed jobs get a score within a few hours.
import { atsScan } from './ats';
import { cvFor } from '../modules/cv/service';
import type { JobRow } from '../types';

export async function atsTick(db: D1Database, perTick = 4): Promise<number> {
  const { results } = await db
    .prepare(
      `SELECT * FROM jobs WHERE status IN ('review','ready','applied','interview') AND ats_score IS NULL
         AND (description IS NOT NULL OR ats_keywords IS NOT NULL) ORDER BY id DESC LIMIT ?`,
    )
    .bind(perTick)
    .all<JobRow>()
    .catch(() => ({ results: [] as JobRow[] }));
  let n = 0;
  for (const job of results ?? []) {
    const cv = await cvFor(db, job).catch(() => null);
    const r = atsScan(job.description, cv?.markdown ?? null, job.ats_keywords);
    await db.prepare('UPDATE jobs SET ats_score = ? WHERE id = ?').bind(r ? r.score : -1, job.id).run();
    n++;
  }
  return n;
}
