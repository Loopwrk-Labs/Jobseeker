/**
 * D1 u memoriji za testove: pravi SQLite (node:sqlite) iza istog interfejsa koji koristi aplikacija.
 * batch() je jedna transakcija, kao na D1: ako jedna naredba padne, nijedna ne ostaje.
 */
import { migrate } from '../../src/lib/migrate';

type Row = Record<string, unknown>;

export function memD1(): D1Database {
  const { DatabaseSync } = (process as any).getBuiltinModule('node:sqlite');
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const val = (v: unknown) => {
    if (v === undefined) throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported");
    return typeof v === 'boolean' ? Number(v) : v;
  };
  const stmt = (sql: string, args: unknown[] = []): any => {
    const exec = () => {
      const s = db.prepare(sql);
      const a = args.map(val);
      const before = db.prepare('SELECT total_changes() AS n').get() as { n: number };
      const results = s.columns().length ? (s.all(...a) as Row[]).map((r) => ({ ...r })) : (s.run(...a), []);
      const after = db.prepare('SELECT total_changes() AS n, last_insert_rowid() AS id').get() as { n: number; id: number };
      return { results, success: true, meta: { changes: after.n - before.n, last_row_id: after.id } };
    };
    return {
      exec,
      bind: (...a: unknown[]) => stmt(sql, a),
      all: async () => exec(),
      run: async () => exec(),
      first: async (col?: string) => { const r = exec().results[0]; return r ? (col ? r[col] : r) : null; },
    };
  };
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (list: any[]) => {
      db.exec('BEGIN');
      try { const out = list.map((s) => s.exec()); db.exec('COMMIT'); return out; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    exec: async (sql: string) => { db.exec(sql); return { count: 1, duration: 0 }; },
  } as unknown as D1Database;
}

/** Prazna baza sa svim migracijama aplikacije. */
export async function freshDb(): Promise<D1Database> {
  const db = memD1();
  await migrate(db);
  await db.prepare('DELETE FROM jobs').run();
  return db;
}

export async function addJob(db: D1Database, j: Partial<Record<string, unknown>> = {}): Promise<number> {
  const row: Row = { company: 'Primer', title: 'Program Manager', level: 'mid', status: 'review', ...j };
  const k = Object.keys(row);
  const r = await db.prepare(`INSERT INTO jobs (${k.join(', ')}) VALUES (${k.map(() => '?').join(', ')})`).bind(...k.map((x) => row[x])).run();
  return r.meta.last_row_id as number;
}
export const job = (db: D1Database, id: number) => db.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<any>();
export const setting = (db: D1Database, key: string, value: string) =>
  db.prepare("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").bind(key, value).run();
