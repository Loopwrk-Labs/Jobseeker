/** Testovi: cognitive / behavioral / skills / video assessments from applications, with result and proof of completion. */
import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, safeUrl, fmtDate } from '../../views/helpers';
import { notFoundPage } from '../../views/notfound';

/** Same-site path only: "/tests" yes, "//evil.com" and "/\\evil.com" no. */
const localPath = (v: unknown, fallback: string) => (typeof v === 'string' && /^\/(?![\/\\])/.test(v) ? v : fallback);

type Vars = { user: SessionUser | null };
export const assessmentRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const MAX_FILE = 1_500_000;

export const KINDS: Record<string, string> = {
  cognitive: 'Kognitivni',
  behavioral: 'Bihejvioralni / ličnost',
  skills: 'Veštine / zadatak',
  language: 'Jezik',
  video: 'Video intervju',
  other: 'Ostalo',
};
const STATUS: Record<string, string> = { invited: 'Pozvan', done: 'Urađen', result: 'Stigao rezultat' };
const PROVIDERS = ['Criteria (CCAT)', 'Criteria (CBST)', 'Criteria (EPP)', 'PI Cognitive', 'PI Behavioral', 'TestGorilla', 'SHL', 'Talent Q / Korn Ferry', 'Hogan', 'Thomas', 'Pymetrics', 'HireVue', 'Willo', 'Codility', 'HackerRank', 'EF SET'];

export interface AssessmentRow {
  id: number;
  job_id: number | null;
  company: string | null;
  provider: string;
  name: string | null;
  kind: string;
  status: string;
  due_at: string | null;
  taken_at: string | null;
  score: string | null;
  percentile: number | null;
  result: string | null;
  link: string | null;
  reusable: number;
  valid_until: string | null;
  proof_name: string | null;
  proof_type: string | null;
  has_proof?: number;
  notes: string | null;
  source: string;
  job_title?: string | null;
  job_company?: string | null;
}

const COLS = `a.id, a.job_id, a.company, a.provider, a.name, a.kind, a.status, a.due_at, a.taken_at, a.score, a.percentile, a.result, a.link,
  a.reusable, a.valid_until, a.proof_name, a.proof_type, (a.proof_data IS NOT NULL) AS has_proof, a.notes, a.source, j.title AS job_title, j.company AS job_company`;

export async function assessmentsForJob(db: D1Database, jobId: number): Promise<AssessmentRow[]> {
  const r = await db.prepare(`SELECT ${COLS} FROM assessments a LEFT JOIN jobs j ON j.id = a.job_id WHERE a.job_id = ? ORDER BY COALESCE(a.taken_at, a.due_at, a.created_at) DESC`).bind(jobId).all<AssessmentRow>().catch(() => ({ results: [] as AssessmentRow[] }));
  return r.results ?? [];
}

const s = (v: unknown, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '') || null;
const dateOnly = (v: unknown) => { const x = s(v, 20); return x && /^\d{4}-\d{2}-\d{2}/.test(x) ? x.slice(0, 10) : null; };

function StatusPill({ st }: { st: string }) {
  return <span class={`as-st as-${st}`}>{STATUS[st] ?? st}</span>;
}

export function AssessmentList({ rows, compact, back }: { rows: AssessmentRow[]; compact?: boolean; back: string }) {
  if (!rows.length) return <div class="faint" style="padding:6px 0">{compact ? 'Nema testova za ovaj oglas.' : 'Još nema testova.'}</div>;
  return (
    <div class="as-list">
      {rows.map((r) => {
        const co = r.company || r.job_company;
        const link = r.link && safeUrl(r.link);
        return (
          <div class="as-item" id={`as-${r.id}`}>
            <div class="as-main">
              <div class="as-top">
                <b>{r.provider}</b>{r.name && <span class="faint"> · {r.name}</span>}
                <span class="as-kind">{KINDS[r.kind] ?? r.kind}</span>
                <StatusPill st={r.status} />
                {r.reusable ? <span class="as-reuse" data-tip={r.valid_until ? `Važi do ${fmtDate(r.valid_until)}` : 'Rezultat može da se pošalje i drugim firmama'}>↻ može ponovo</span> : null}
              </div>
              {!compact && co && <div class="as-co">{r.job_id ? <a href={`/jobs/${r.job_id}?tab=intervjui`}>{co}{r.job_title ? ` · ${r.job_title}` : ''}</a> : co}</div>}
              {(r.score || r.percentile != null || r.result) && (
                <div class="as-res">
                  {r.score && <span class="as-score">{r.score}</span>}
                  {r.percentile != null && <span class="as-pct">{r.percentile}. percentil</span>}
                  {r.result && <span class="as-txt">{r.result}</span>}
                </div>
              )}
              {r.notes && <div class="as-notes">{r.notes}</div>}
            </div>
            <div class="as-side">
              <div class="mono as-date">
                {r.status === 'invited' ? (r.due_at ? <>rok {fmtDate(r.due_at)}</> : 'bez roka') : r.taken_at ? fmtDate(r.taken_at) : '—'}
              </div>
              <div class="as-act">
                {r.has_proof ? <a class="btn btn-line btn-sm" href={`/tests/${r.id}/proof`} target="_blank" rel="noopener">Dokaz ↗</a> : null}
                {link && <a class="btn btn-line btn-sm" href={link} target="_blank" rel="noopener noreferrer">Link ↗</a>}
                <a class="btn btn-line btn-sm" href={`/tests/${r.id}?back=${encodeURIComponent(back)}`}>Izmeni</a>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function TestForm({ r, jobs, back, jobId }: { r?: AssessmentRow; jobs: { id: number; company: string; title: string }[]; back: string; jobId?: number }) {
  const sel = r?.job_id ?? jobId ?? null;
  return (
    <form method="post" action={r ? `/tests/${r.id}` : '/tests'} enctype="multipart/form-data" class="as-form" data-full>
      <input type="hidden" name="back" value={back} />
      <div class="form-grid">
        <label>Alat / test
          <input name="provider" list="as-providers" required value={r?.provider ?? ''} placeholder="npr. Criteria (CCAT), PI Cognitive, Willo" />
          <datalist id="as-providers">{PROVIDERS.map((p) => <option value={p} />)}</datalist>
        </label>
        <label>Vrsta
          <select name="kind">{Object.entries(KINDS).map(([k, v]) => <option value={k} selected={(r?.kind ?? 'cognitive') === k}>{v}</option>)}</select>
        </label>
        <label>Status
          <select name="status">{Object.entries(STATUS).map(([k, v]) => <option value={k} selected={(r?.status ?? 'done') === k}>{v}</option>)}</select>
        </label>
        <label>Oglas
          <select name="job_id"><option value="">— nije vezan za oglas —</option>{jobs.map((j) => <option value={j.id} selected={sel === j.id}>{j.company} · {j.title}</option>)}</select>
        </label>
        <label>Firma (ako nije oglas iz Jobseekera)<input name="company" value={r?.company ?? ''} /></label>
        <label>Naziv testa (opciono)<input name="name" value={r?.name ?? ''} placeholder="npr. Cognitive Assessment, Numerical" /></label>
        <label>Urađen<input type="date" name="taken_at" value={r?.taken_at?.slice(0, 10) ?? ''} /></label>
        <label>Rok (ako si pozvan)<input type="date" name="due_at" value={r?.due_at?.slice(0, 10) ?? ''} /></label>
        <label>Skor<input name="score" value={r?.score ?? ''} placeholder="npr. 38/50, 7/10, B2" /></label>
        <label>Percentil<input type="number" min="0" max="100" name="percentile" value={r?.percentile ?? ''} /></label>
        <label class="span2">Rezultat / opis<input name="result" value={r?.result ?? ''} placeholder="npr. Above average, profil Controller, prošao u sledeći krug" /></label>
        <label class="span2">Link (rezultat, sertifikat ili poziv)<input name="link" type="url" value={r?.link ?? ''} /></label>
        <label class="chk"><input type="checkbox" name="reusable" value="1" checked={!!r?.reusable} /> Rezultat može ponovo da se koristi kod drugih firmi</label>
        <label>Važi do<input type="date" name="valid_until" value={r?.valid_until?.slice(0, 10) ?? ''} /></label>
        <label class="span2">Dokaz (screenshot ili PDF, do 1,5 MB){r?.proof_name ? <span class="faint"> · sada: {r.proof_name}</span> : null}
          <input type="file" name="proof" accept="image/*,application/pdf" />
        </label>
        <label class="span2">Beleške<textarea name="notes" rows={3} placeholder="Koliko je trajao, šta je bilo teško, šta da spremiš sledeći put">{r?.notes ?? ''}</textarea></label>
      </div>
      <div class="form-actions" style="justify-content:space-between">
        <button type="submit" class="btn btn-go">{r ? 'Sačuvaj' : 'Dodaj test'}</button>
        {r && <button type="submit" formaction={`/tests/${r.id}/delete`} class="btn btn-line btn-sm ex-purge" data-confirm="Obriši test?">Obriši</button>}
      </div>
    </form>
  );
}

assessmentRoutes.get('/tests', async (c) => {
  const user = c.get('user') as SessionUser;
  const job = Number(c.req.query('job') || 0) || undefined;
  const [{ results }, jobsRes] = await Promise.all([
    c.env.DB.prepare(`SELECT ${COLS} FROM assessments a LEFT JOIN jobs j ON j.id = a.job_id ORDER BY COALESCE(a.taken_at, a.due_at, a.created_at) DESC`).all<AssessmentRow>(),
    c.env.DB.prepare("SELECT id, company, title FROM jobs WHERE status <> 'rejected' OR id = ? ORDER BY company").bind(job ?? 0).all<{ id: number; company: string; title: string }>(),
  ]);
  const rows = results ?? [];
  const invited = rows.filter((r) => r.status === 'invited').sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'));
  const done = rows.filter((r) => r.status !== 'invited');
  const pct = done.filter((r) => r.percentile != null).map((r) => r.percentile!);
  const ok = c.req.query('ok');
  const today = new Date().toISOString().slice(0, 10);
  const daysTo = (d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 864e5);
  const first = invited[0];
  const byKind = Object.entries(KINDS).map(([k, label]) => {
    const list = rows.filter((r) => r.kind === k);
    const best = list.filter((r) => r.percentile != null).sort((a, b) => b.percentile! - a.percentile!)[0];
    const withRes = list.filter((r) => r.score || r.result || r.percentile != null).length;
    return { k, label, list, best, withRes };
  }).filter((x) => x.list.length);
  const lede = rows.length
    ? `${done.length} ${done.length === 1 ? 'urađen test' : 'urađenih testova'}${invited.length ? `, ${invited.length} ${invited.length === 1 ? 'čeka' : 'čekaju'} tebe` : ''}. ${pct.length ? `Prosečan percentil ${Math.round(pct.reduce((a, b) => a + b, 0) / pct.length)}.` : 'Većina alata ne šalje rezultat kandidatu; dodaj screenshot kad ga dobiješ.'}`
    : 'Ovde se skupljaju kognitivni, bihejvioralni i ostali testovi iz prijava, sa rezultatom i dokazom. Agent dodaje pozive na testove iz Gmail-a.';
  return c.html(
    <Layout title="Testovi" active="me" user={user}>
      <Topbar crumb={<><a href="/profile">Ja</a> / <b>Testovi</b></>} />
      <div class="content dz mt">
        {ok && <Flash>{ok === 'del' ? 'Test je obrisan.' : ok === 'big' ? 'Sačuvano, ali dokaz je veći od 1,5 MB pa nije dodat.' : 'Test je sačuvan.'}</Flash>}
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Ja · Testovi</div>
            <h1>{invited.length ? `${invited.length} ${invited.length === 1 ? 'test te čeka' : 'testa te čekaju'}` : 'Testovi i rezultati'}</h1>
            <p class="dz-lede">{lede}</p>
          </div>
        </header>
        {first && (
          <section class={`dz-next k-${first.due_at && daysTo(first.due_at) <= 2 ? 'follow' : 'todo'}${first.due_at && daysTo(first.due_at) < 0 ? ' urgent' : ''}`}>
            <div class="dz-next-l">
              <span class="dz-next-k">Prvo ovo · {KINDS[first.kind] ?? 'Test'}</span>
              <div class="dz-next-t">{first.provider} · {first.company || first.job_company || 'bez firme'}</div>
              <div class="dz-next-s">{first.due_at ? (daysTo(first.due_at) < 0 ? `Rok je prošao ${fmtDate(first.due_at)}.` : daysTo(first.due_at) === 0 ? 'Rok je danas.' : `Rok ${fmtDate(first.due_at)}, za ${daysTo(first.due_at)} ${daysTo(first.due_at) === 1 ? 'dan' : 'dana'}.`) : 'Bez roka.'} Kad ga uradiš, prebaci status na „urađen“.</div>
            </div>
            <div class="dz-next-a">
              {first.link && safeUrl(first.link) && <a href={safeUrl(first.link)!} target="_blank" rel="noopener noreferrer" class="btn btn-go">Otvori test →</a>}
              <a href={`/tests/${first.id}?back=/tests`} class={`btn ${first.link ? 'btn-line' : 'btn-go'}`}>Označi urađen</a>
            </div>
          </section>
        )}
        {byKind.length > 0 && (
          <nav class="mt-tiles as-tiles" aria-label="Vrste testova">
            {byKind.map((x) => (
              <a href={`#k-${x.k}`} class="mt-tile">
                <span class="mt-tile-b">
                  <span class="mt-tile-t">{x.label}</span>
                  <b>{x.list.length}</b>
                  <span class="mt-tile-s">{x.best ? `najbolje ${x.best.percentile}. percentil (${x.best.provider})` : x.withRes ? `${x.withRes} sa rezultatom` : 'bez rezultata'}</span>
                </span>
              </a>
            ))}
          </nav>
        )}
        <details class="mt-add" open={!!job || rows.length === 0}>
          <summary class="mt-add-s">+ Dodaj test</summary>
          <TestForm jobs={jobsRes.results ?? []} back={job ? `/jobs/${job}?tab=intervjui` : '/tests'} jobId={job} />
        </details>
        {byKind.map((x) => (
          <section class="as-sec" id={`k-${x.k}`}>
            <div class="mt-sec-h"><h2>{x.label}</h2><span class="faint">{x.list.length}</span></div>
            <div class="panel"><AssessmentList rows={x.list} back="/tests" /></div>
          </section>
        ))}
      </div>
    </Layout>,
  );
});

assessmentRoutes.get('/tests/:id', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const r = await c.env.DB.prepare(`SELECT ${COLS} FROM assessments a LEFT JOIN jobs j ON j.id = a.job_id WHERE a.id = ?`).bind(id).first<AssessmentRow>();
  if (!r) return notFoundPage(c, 'Ovaj test ne postoji.', '/tests', 'Na testove');
  const jobs = (await c.env.DB.prepare('SELECT id, company, title FROM jobs ORDER BY company').all<{ id: number; company: string; title: string }>()).results ?? [];
  const back = localPath(c.req.query('back'), '/tests');
  return c.html(
    <Layout title={`Test · ${r.provider}`} active="me" user={user}>
      <Topbar crumb={<><a href="/profile">Ja</a> / <a href="/tests">Testovi</a> / <b>{r.provider}</b></>} />
      <div class="content">
        <div class="page-head"><div><h1>{r.provider}</h1><div class="sub">{[KINDS[r.kind], r.company || r.job_company].filter(Boolean).join(' · ')}</div></div></div>
        <div class="panel"><TestForm r={r} jobs={jobs} back={back} /></div>
      </div>
    </Layout>,
  );
});

async function save(c: any, id: number | null) {
  const b = await c.req.parseBody();
  const db: D1Database = c.env.DB;
  const provider = s(b.provider, 120);
  const back = localPath(b.back, '/tests');
  if (!provider) return c.redirect(back);
  const file = b.proof instanceof File && b.proof.size > 0 ? (b.proof as File) : null;
  const tooBig = !!file && file.size > MAX_FILE;
  const data = file && !tooBig ? await file.arrayBuffer() : null;
  const pct = Number(b.percentile);
  const vals = [
    Number(b.job_id) || null, s(b.company, 160), provider, s(b.name, 160), KINDS[String(b.kind)] ? String(b.kind) : 'other',
    STATUS[String(b.status)] ? String(b.status) : 'done', dateOnly(b.due_at), dateOnly(b.taken_at), s(b.score, 80),
    b.percentile !== '' && Number.isFinite(pct) ? Math.max(0, Math.min(100, Math.round(pct))) : null, s(b.result, 400), s(b.link, 600),
    b.reusable ? 1 : 0, dateOnly(b.valid_until), s(b.notes, 3000),
  ];
  let rid = id;
  if (id) {
    await db.prepare(`UPDATE assessments SET job_id=?, company=?, provider=?, name=?, kind=?, status=?, due_at=?, taken_at=?, score=?, percentile=?, result=?, link=?, reusable=?, valid_until=?, notes=?, updated_at=datetime('now') WHERE id=?`).bind(...vals, id).run();
  } else {
    const r = await db.prepare('INSERT INTO assessments (job_id, company, provider, name, kind, status, due_at, taken_at, score, percentile, result, link, reusable, valid_until, notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').bind(...vals).run();
    rid = Number(r.meta.last_row_id);
  }
  if (data && rid) await db.prepare('UPDATE assessments SET proof_name=?, proof_type=?, proof_data=? WHERE id=?').bind(file!.name.slice(0, 160), file!.type || 'application/octet-stream', data, rid).run();
  const sep = back.includes('?') ? '&' : '?';
  return c.redirect(back === '/tests' ? `/tests?ok=${tooBig ? 'big' : 'saved'}` : `${back}${sep}ok=test#as-${rid}`);
}

assessmentRoutes.post('/tests', (c) => save(c, null));
assessmentRoutes.post('/tests/:id', (c) => save(c, Number(c.req.param('id'))));
assessmentRoutes.post('/tests/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM assessments WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/tests?ok=del');
});
assessmentRoutes.get('/tests/:id/proof', async (c) => {
  const row = await c.env.DB.prepare('SELECT proof_name, proof_type, proof_data FROM assessments WHERE id = ?').bind(Number(c.req.param('id'))).first<{ proof_name: string; proof_type: string; proof_data: ArrayBuffer | number[] }>();
  if (!row?.proof_data) return c.text('Nema dokaza.', 404);
  const bytes = row.proof_data instanceof ArrayBuffer ? new Uint8Array(row.proof_data) : new Uint8Array(row.proof_data as number[]);
  const type = /^(image\/(png|jpe?g|gif|webp)|application\/pdf)$/.test(row.proof_type) ? row.proof_type : 'application/octet-stream';
  const name = (row.proof_name || 'dokaz').replace(/[^\w.\- ]+/g, '_');
  return new Response(bytes, { headers: { 'content-type': type, 'content-disposition': `inline; filename="${name}"`, 'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff' } });
});
