// Tester databases (DB_U1..DB_U4) are migrated by the app itself, from the same files
// wrangler uses for the owner's database. Add a new migration file → add it to this list.
import m0 from '../../migrations/0001_init.sql';
import m1 from '../../migrations/0002_salary.sql';
import m2 from '../../migrations/0003_workspace.sql';
import m3 from '../../migrations/0004_feedback.sql';
import m4 from '../../migrations/0005_rejections.sql';
import m5 from '../../migrations/0006_story_voice.sql';
import m6 from '../../migrations/0007_trust.sql';
import m7 from '../../migrations/0008_stage_todo.sql';
import m8 from '../../migrations/0009_platforms.sql';
import m9 from '../../migrations/0010_prep_ats_cv.sql';
import m10 from '../../migrations/0011_cv_request.sql';
import m11 from '../../migrations/0012_emails.sql';
import m12 from '../../migrations/0013_i18n.sql';
import m13 from '../../migrations/0014_process.sql';
import m14 from '../../migrations/0015_market.sql';
import m15 from '../../migrations/0016_excluded_more.sql';
import m16 from '../../migrations/0017_tenants.sql';
import m17 from '../../migrations/0018_follow_up_text.sql';
import m18 from '../../migrations/0019_assessments.sql';
import m19 from '../../migrations/0020_ml.sql';
import m20 from '../../migrations/0021_excluded_level.sql';
import m21 from '../../migrations/0022_ats_score.sql';
import m22 from '../../migrations/0023_job_analysis.sql';
import m23 from '../../migrations/0024_impersonation.sql';
import m24 from '../../migrations/0025_platform_checks.sql';

const MIGRATIONS: [string, string][] = [
  ['0001_init.sql', m0],
  ['0002_salary.sql', m1],
  ['0003_workspace.sql', m2],
  ['0004_feedback.sql', m3],
  ['0005_rejections.sql', m4],
  ['0006_story_voice.sql', m5],
  ['0007_trust.sql', m6],
  ['0008_stage_todo.sql', m7],
  ['0009_platforms.sql', m8],
  ['0010_prep_ats_cv.sql', m9],
  ['0011_cv_request.sql', m10],
  ['0012_emails.sql', m11],
  ['0013_i18n.sql', m12],
  ['0014_process.sql', m13],
  ['0015_market.sql', m14],
  ['0016_excluded_more.sql', m15],
  ['0017_tenants.sql', m16],
  ['0018_follow_up_text.sql', m17],
  ['0019_assessments.sql', m18],
  ['0020_ml.sql', m19],
  ['0021_excluded_level.sql', m20],
  ['0022_ats_score.sql', m21],
  ['0023_job_analysis.sql', m22],
  ['0024_impersonation.sql', m23],
  ['0025_platform_checks.sql', m24],
];

/** Split a migration file into statements (no triggers in this project, so ';' at line end is safe). */
function statements(sql: string): string[] {
  return sql
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n')
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Applies every migration this database has not seen yet. Returns the names applied. */
export async function migrate(db: D1Database): Promise<string[]> {
  await db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)').run();
  const { results } = await db.prepare('SELECT name FROM d1_migrations').all<{ name: string }>();
  const done = new Set((results ?? []).map((r) => r.name));
  const applied: string[] = [];
  for (const [name, sql] of MIGRATIONS) {
    if (done.has(name)) continue;
    const stmts = statements(sql).map((s) => db.prepare(s));
    stmts.push(db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(name));
    await db.batch(stmts);
    applied.push(name);
  }
  return applied;
}

/** Name of the newest migration this build knows about. */
export const LATEST_MIGRATION = MIGRATIONS[MIGRATIONS.length - 1][0];

const upToDate = new Set<string>();
/**
 * Tester databases catch up on schema changes by themselves: once per isolate and database,
 * one cheap read compares the newest applied migration with this build's newest; only if they
 * differ are the missing migrations applied.
 */
export async function ensureMigrated(key: string, db: D1Database): Promise<void> {
  if (upToDate.has(key)) return;
  const last = await db.prepare('SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1').first<{ name: string }>().catch(() => null);
  if (last?.name !== LATEST_MIGRATION) await migrate(db);
  upToDate.add(key);
}
