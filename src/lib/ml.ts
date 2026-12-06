/**
 * "Tvoj ukus" — a small learned recommender.
 * Every job is turned into a text embedding (Workers AI, bge-small, 384 dims). Jobs Alex applied to are
 * positive examples, jobs he dismissed are negative ones (dismissals for hard reasons — closed posting,
 * not remote, scam, platform filters — are left out, they say nothing about taste). A new job gets a
 * k-nearest-neighbour score: similarity-weighted share of "applied" among the most similar past decisions.
 * Text is title + company only, so both classes are described the same way (dismissed jobs rarely keep
 * their full description), and the model cannot cheat on "has a description".
 */

export const ML_MODEL = '@cf/baai/bge-small-en-v1.5';
const K = 12;
const TEMP = 0.04;

/** Dismissals that are hard filters, not taste. */
const NOT_TASTE = /zatvoren|no longer|closed|private|prevar|scam|upwork filter|nije remote|relokacij|hibrid|ne primaju|ne prima srbiju|samo za|onsite|on-site|not remote|istekao|uklonjen/i;

export interface Example { key: string; kind: 'job' | 'ex'; id: number; title: string; company: string; label: 0 | 1 | null; text: string }

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
export const exampleText = (title: string, company: string) => `${clean(title)} · ${clean(company)}`.slice(0, 300);

async function sha(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].slice(0, 10).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function examples(db: D1Database): Promise<Example[]> {
  const [jobs, ex] = await Promise.all([
    db.prepare("SELECT id, title, company, status, applied_at FROM jobs").all<{ id: number; title: string; company: string; status: string; applied_at: string | null }>(),
    db.prepare("SELECT id, title, company, reason FROM excluded WHERE title IS NOT NULL AND title <> ''").all<{ id: number; title: string; company: string; reason: string | null }>(),
  ]);
  const out: Example[] = [];
  for (const j of jobs.results ?? []) {
    const applied = !!j.applied_at || ['applied', 'interview', 'offer'].includes(j.status);
    out.push({ key: `job:${j.id}`, kind: 'job', id: j.id, title: j.title, company: j.company, label: applied ? 1 : null, text: exampleText(j.title, j.company) });
  }
  for (const e of ex.results ?? []) {
    if (e.reason && NOT_TASTE.test(e.reason)) continue;
    out.push({ key: `ex:${e.id}`, kind: 'ex', id: e.id, title: e.title, company: e.company, label: 0, text: exampleText(e.title, e.company) });
  }
  return out;
}

export function toVec(b: ArrayBuffer | number[] | Uint8Array): Float32Array {
  const u8 = b instanceof Uint8Array ? b : b instanceof ArrayBuffer ? new Uint8Array(b) : new Uint8Array(b as number[]);
  return new Float32Array(u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength));
}
function norm(v: number[]): Float32Array {
  let s = 0; for (const x of v) s += x * x;
  const n = Math.sqrt(s) || 1; const f = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) f[i] = v[i] / n;
  return f;
}
const dot = (a: Float32Array, b: Float32Array) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Embed examples that have no vector yet (or whose text changed). Reuses a vector with the same text. */
export async function refreshVectors(db: D1Database, ai: Ai, limit = 60): Promise<number> {
  const ex = await examples(db);
  const have = new Map(((await db.prepare('SELECT key, text_hash FROM ml_vectors').all<{ key: string; text_hash: string }>()).results ?? []).map((r) => [r.key, r.text_hash]));
  const todo: (Example & { h: string })[] = [];
  for (const e of ex) {
    const h = await sha(e.text);
    if (have.get(e.key) !== h) todo.push({ ...e, h });
  }
  // drop vectors of rows that no longer exist (or are no longer training examples)
  const live = new Set(ex.map((e) => e.key));
  const stale = [...have.keys()].filter((k) => !live.has(k));
  if (stale.length) await db.batch(stale.map((k) => db.prepare('DELETE FROM ml_vectors WHERE key = ?').bind(k)));
  if (!todo.length) return 0;
  const batch = todo.slice(0, limit);
  // same text already embedded under another key (e.g. a job that was just dismissed) → copy
  const byHash = new Map<string, ArrayBuffer>();
  const hs = [...new Set(batch.map((b) => b.h))];
  for (let i = 0; i < hs.length; i += 50) {
    const part = hs.slice(i, i + 50);
    const rows = (await db.prepare(`SELECT text_hash, vec FROM ml_vectors WHERE text_hash IN (${part.map(() => '?').join(',')})`).bind(...part).all<{ text_hash: string; vec: ArrayBuffer }>()).results ?? [];
    for (const r of rows) byHash.set(r.text_hash, r.vec);
  }
  const need = batch.filter((b) => !byHash.has(b.h));
  for (let i = 0; i < need.length; i += 50) {
    const part = need.slice(i, i + 50);
    const r = (await ai.run(ML_MODEL as any, { text: part.map((p) => p.text) } as any)) as { data?: number[][] };
    (r.data ?? []).forEach((v, k) => byHash.set(part[k].h, norm(v).buffer as ArrayBuffer));
  }
  const stmts = batch.filter((b) => byHash.has(b.h)).map((b) =>
    db.prepare("INSERT INTO ml_vectors (key, kind, ref_id, text_hash, vec, model) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET text_hash = excluded.text_hash, vec = excluded.vec, model = excluded.model, created_at = datetime('now')")
      .bind(b.key, b.kind, b.id, b.h, byHash.get(b.h)!, ML_MODEL));
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return stmts.length;
}

export interface Neighbor { title: string; company: string; label: 0 | 1; sim: number }

export function knn(q: Float32Array, train: { v: Float32Array; label: 0 | 1; title: string; company: string }[], skip = -1): { score: number; nb: Neighbor[] } {
  const sims = train.map((t, i) => ({ i, s: i === skip ? -2 : dot(q, t.v) })).sort((a, b) => b.s - a.s).slice(0, K);
  const top = sims[0]?.s ?? 0;
  let num = 0, den = 0;
  for (const { i, s } of sims) { const w = Math.exp((s - top) / TEMP); num += w * train[i].label; den += w; }
  return { score: den ? num / den : 0.5, nb: sims.slice(0, 3).map(({ i, s }) => ({ title: train[i].title, company: train[i].company, label: train[i].label, sim: s })) };
}

/** Score every job without a decision yet (review/ready) and store ml_score + a short explanation. */
export async function rescore(db: D1Database): Promise<{ scored: number; train: number }> {
  const ex = await examples(db);
  const vecs = new Map(((await db.prepare('SELECT key, vec FROM ml_vectors').all<{ key: string; vec: ArrayBuffer }>()).results ?? []).map((r) => [r.key, toVec(r.vec)]));
  const train = ex.filter((e) => e.label !== null && vecs.has(e.key)).map((e) => ({ v: vecs.get(e.key)!, label: e.label as 0 | 1, title: e.title, company: e.company }));
  const pos = train.filter((t) => t.label === 1).length;
  if (train.length < 30 || pos < 10 || train.length - pos < 10) return { scored: 0, train: train.length };
  const open = ex.filter((e) => e.kind === 'job' && e.label === null && vecs.has(e.key));
  const stmts = open.map((e) => {
    const { score, nb } = knn(vecs.get(e.key)!, train);
    const explain = nb.map((n) => `${n.label ? '✓ prijavio' : '✗ izbacio'}: ${n.title} · ${n.company}`).join('\n');
    return db.prepare('UPDATE jobs SET ml_score = ?, ml_explain = ? WHERE id = ?').bind(Math.round(score * 100), explain, e.id);
  });
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return { scored: stmts.length, train: train.length };
}

/** Hourly from the cron, owner database only. */
export async function mlTick(db: D1Database, ai: Ai | undefined): Promise<void> {
  if (!ai) return;
  const last = await db.prepare("SELECT value FROM app_settings WHERE key = 'ml_last_run'").first<{ value: string }>().catch(() => null);
  if (last && Date.now() - Date.parse(last.value) < 55 * 60 * 1000) return;
  await db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('ml_last_run', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(new Date().toISOString()).run();
  await refreshVectors(db, ai, 60);
  await rescore(db);
}
