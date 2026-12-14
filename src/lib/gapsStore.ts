// Čuvanje analize oglasa i keš izveštaja o rupama (za Kanban karticu bez računanja pri svakom prikazu).
import { cvFor } from '../modules/cv/service';
import type { JobRow } from '../types';
import { gapReport, parseFacts, validateAnalysis, type GapReport, type JobAnalysis, type ProfileFacts } from './gaps';

export async function getFacts(db: D1Database): Promise<ProfileFacts> {
  const r = await db.prepare("SELECT value FROM app_settings WHERE key = 'profile_facts'").first<{ value: string }>().catch(() => null);
  return parseFacts(r?.value);
}

export async function saveFacts(db: D1Database, f: ProfileFacts): Promise<void> {
  await db
    .prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('profile_facts', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(JSON.stringify(f))
    .run();
  await invalidateGaps(db);
}

/** Briše keš izveštaja (jednog oglasa ili svih); cron ga ponovo računa. */
export async function invalidateGaps(db: D1Database, jobId?: number): Promise<void> {
  const q = jobId ? db.prepare('UPDATE job_analysis SET report_at = NULL WHERE job_id = ?').bind(jobId) : db.prepare('UPDATE job_analysis SET report_at = NULL');
  await q.run().catch(() => null);
}

export async function getAnalysis(db: D1Database, jobId: number): Promise<{ data: JobAnalysis; source: string; created_at: string } | null> {
  const r = await db.prepare('SELECT data, source, created_at FROM job_analysis WHERE job_id = ?').bind(jobId).first<{ data: string; source: string; created_at: string }>().catch(() => null);
  if (!r) return null;
  try {
    const v = validateAnalysis(JSON.parse(r.data));
    return typeof v === 'string' ? null : { data: v, source: r.source, created_at: r.created_at };
  } catch {
    return null;
  }
}

/** Izveštaj za jedan oglas, izračunat sada (strana oglasa) – i usput upisan u keš. */
export async function reportFor(db: D1Database, job: JobRow, extraCv = ''): Promise<{ report: GapReport; analysis: JobAnalysis; source: string } | null> {
  const a = await getAnalysis(db, job.id);
  if (!a) return null;
  const [cv, prof, facts] = await Promise.all([
    cvFor(db, job).catch(() => null),
    db.prepare("SELECT value FROM app_settings WHERE key = 'profile'").first<{ value: string }>().catch(() => null),
    getFacts(db),
  ]);
  const report = gapReport(a.data, cv ? `${cv.markdown}\n${extraCv}` : extraCv || null, prof?.value ?? null, facts, job.found_at);
  return { report, analysis: a.data, source: a.source };
}

export async function storeReport(db: D1Database, jobId: number, r: GapReport): Promise<void> {
  const compact = { must: r.must.filter((m) => m.state !== 'cv').map((m) => [m.req.text, m.state]), ko: r.knockout.filter((k) => k.state === 'risk').map((k) => k.label), fresh: r.fresh };
  await db
    .prepare("UPDATE job_analysis SET report = ?, must_have = ?, must_total = ?, ko_state = ?, report_at = datetime('now') WHERE job_id = ?")
    .bind(JSON.stringify(compact), r.mustHave, r.mustTotal, r.koState, jobId)
    .run();
}

export async function refreshReport(db: D1Database, jobId: number): Promise<GapReport | null> {
  const job = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job) return null;
  const r = await reportFor(db, job);
  if (!r) return null;
  await storeReport(db, jobId, r.report);
  return r.report;
}

/** Cron: nekoliko oglasa po bazi po pokretanju, da ostane u CPU limitu Free plana. */
export async function gapTick(db: D1Database, perTick = 4): Promise<number> {
  const { results } = await db
    .prepare("SELECT a.job_id FROM job_analysis a JOIN jobs j ON j.id = a.job_id WHERE a.report_at IS NULL AND j.status IN ('review','ready','applied','interview','offer') LIMIT ?")
    .bind(perTick)
    .all<{ job_id: number }>()
    .catch(() => ({ results: [] as { job_id: number }[] }));
  let n = 0;
  for (const r of results ?? []) {
    await refreshReport(db, r.job_id).catch(() => null);
    n++;
  }
  return n;
}

export interface CardGap { have: number; total: number; ko: string | null; fresh: boolean; risks: string[] }
/** Za Kanban: keširani rezultati za sve oglase odjednom. */
export async function cardGaps(db: D1Database): Promise<Map<number, CardGap>> {
  // Ne čekaj cron za par najnovijih promena: do 3 izveštaja se preračunaju odmah.
  await gapTick(db, 3).catch(() => 0);
  const { results } = await db
    .prepare('SELECT job_id, must_have, must_total, ko_state, report FROM job_analysis WHERE report_at IS NOT NULL')
    .all<{ job_id: number; must_have: number; must_total: number; ko_state: string | null; report: string | null }>()
    .catch(() => ({ results: [] as { job_id: number; must_have: number; must_total: number; ko_state: string | null; report: string | null }[] }));
  const m = new Map<number, CardGap>();
  for (const r of results ?? []) {
    let rep: { ko?: string[]; fresh?: boolean } = {};
    try { rep = JSON.parse(r.report ?? '{}'); } catch { /* none */ }
    m.set(r.job_id, { have: r.must_have, total: r.must_total, ko: r.ko_state, fresh: !!rep.fresh, risks: rep.ko ?? [] });
  }
  return m;
}
