import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, fmtDate, InkNote } from '../../views/helpers';
import { Icon, Mi } from '../../views/icon';
import { AskClaude, PROMPTS } from '../../lib/claude';
import { raw } from 'hono/html';
import { renderMarkdown } from '../../lib/markdown';
import { safeBack } from '../../lib/safe';
import { cvHtml, CV_DESIGN_CSS } from '../cv/view';
import { CvPage } from '../cv/routes';
import { marketDemand } from '../../lib/market';
import { MarketPanel } from '../../views/market';
import { invalidateGaps } from '../../lib/gapsStore';

type Vars = { user: SessionUser | null };
export const materialsRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

export interface CvRow {
  id: number;
  name: string;
  focus: string | null;
  content: string | null;
  file_name: string | null;
  file_type: string | null;
  has_file: number;
  size: number | null;
  is_default: number;
  created_at: string;
  updated_at: string;
}
// Answer library categories, matched from tags first, then from the question.
const ANS_CATS = [
  ['pay', 'Plata i uslovi', /plat|salary|compens|rate|pay|fee|budget|expect/i],
  ['logi', 'Dostupnost i logistika', /dostup|availab|start|notice|reloc|visa|authori|time ?zone|hours|location|remote|travel|lokacij/i],
  ['ops', 'Operations i delivery', /deliver|implement|operat|process|onboard|program|project|stakeholder|scope|tool|jira|quickbase|automat|\bai\b|workflow|sop|kpi|okr/i],
  ['exp', 'Iskustvo i rezultati', /experien|iskust|result|rezultat|achiev|example|time (when|you)|impact|metric|challeng|conflict|lead|team|tim/i],
  ['why', 'Motivacija i firma', /why|zašto|motiv|interest|company|firm|role|culture|values|yourself|about you|o sebi/i],
  ['other', 'Ostalo', /.^/],
] as const;
type AnsCat = (typeof ANS_CATS)[number][0];
function ansCat(a: { question: string; tags: string | null }): AnsCat {
  const tags = (a.tags ?? '').toLowerCase();
  for (const [k, label, re] of ANS_CATS) if (tags && (re.test(tags) || tags.includes(label.toLowerCase()))) return k;
  for (const [k, , re] of ANS_CATS) if (re.test(a.question)) return k;
  return 'other';
}

export interface AnswerRow {
  id: number;
  question: string;
  answer: string;
  tags: string | null;
  job_id: number | null;
  company: string | null;
  source: string;
  updated_at: string;
}

const MAX_FILE = 1_500_000;
const s = (v: unknown) => {
  const t = String(v ?? '').trim();
  return t ? t : null;
};

const TABS = [
  ['cv', 'CV verzije'],
  ['answers', 'Biblioteka odgovora'],
] as const;
type Tab = (typeof TABS)[number][0];

const OK: Record<string, string> = {
  cv: 'CV je sačuvan.',
  cvdel: 'CV verzija je obrisana.',
  ans: 'Odgovor je sačuvan.',
  ansdel: 'Odgovor je obrisan.',
  big: 'PDF je veći od 1,5 MB, nije sačuvan. Tekst jeste.',
};

export async function listCvs(db: D1Database): Promise<CvRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, name, focus, content, file_name, file_type, (file_data IS NOT NULL) AS has_file, length(file_data) AS size,
              is_default, created_at, updated_at FROM cv_versions ORDER BY is_default DESC, name`,
    )
    .all<CvRow>();
  return results ?? [];
}

function tagList(t: string | null): string[] {
  return (t ?? '').split(',').map((x) => x.trim()).filter(Boolean);
}

const gaps = (...v: (string | null | undefined)[]) => v.reduce((n, x) => n + ((x ?? '').match(/\[[^\]]{3,}\]/g)?.length ?? 0), 0);
const IC = {
  cv: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 16.5h6M10 9.5h2"/>',
  stories: '<path d="M5 5h14v10H9l-4 4z"/><path d="M9 9h6M9 12h4"/>',
  answers: '<path d="M4 6h16M4 12h10M4 18h7"/><path d="M17 15l2 2 3-4"/>',
};
const Ico = ({ k }: { k: keyof typeof IC }) => raw(`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[k]}</svg>`);

// "Šta tržište traži" — loaded separately so the CV page never waits on (or dies with) it.
materialsRoutes.get('/market/panel', async (c) => {
  const m = await marketDemand(c.env.DB);
  return c.html(<MarketPanel {...m} compact={c.req.query('compact') === '1'} />);
});

materialsRoutes.get('/materials', async (c) => {
  if (c.req.query('tab') === 'stories') return c.redirect('/talk'); // od 25.12. priče su u Talk track-u
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const tab: Tab = (TABS.find(([k]) => k === c.req.query('tab'))?.[0] as Tab) ?? 'cv';
  const ok = c.req.query('ok');
  const edit = Number(c.req.query('edit') || 0);
  const isNew = c.req.query('new') === '1';
  const search = tab === 'answers' ? (c.req.query('q') ?? '').trim() : '';

  const [cvs, ansRes] = await Promise.all([
    listCvs(db),
    db.prepare(search ? 'SELECT * FROM answers WHERE question LIKE ?1 OR answer LIKE ?1 OR tags LIKE ?1 OR company LIKE ?1 ORDER BY updated_at DESC LIMIT 300' : 'SELECT * FROM answers ORDER BY updated_at DESC LIMIT 300')
      .bind(...(search ? [`%${search}%`] : [])).all<AnswerRow>(),
  ]);
  const answers = ansRes.results ?? [];
  const ansTotal = search ? ((await db.prepare('SELECT COUNT(*) n FROM answers').first<{ n: number }>())?.n ?? answers.length) : answers.length;
  const def = cvs.find((x) => x.is_default) ?? cvs[0];
  const groups = ANS_CATS.map(([k, label]) => ({ k, label, items: answers.filter((r) => ansCat(r) === k) })).filter((g) => g.items.length);

  // "Prvo ovo": the single most useful thing to do here
  type Next = { kind: string; k: string; title: string; sub: string; cta: string; href?: string; ask?: string };
  const next: Next | null = !cvs.length
    ? { kind: 'cv', k: 'CV', title: 'Dodaj svoj CV', sub: 'Bez CV-a agent ne može da pravi prilagođene CV-eve ni pakete.', cta: 'Dodaj CV', href: '/materials?new=1#cvForm' }
    : null;

  const tiles: { k: Tab; title: string; big: string; sub: string }[] = [
    { k: 'cv', title: 'CV verzije', big: String(cvs.length), sub: def ? `Glavni: ${def.name}` : 'Još nema CV-a' },
    { k: 'answers', title: 'Odgovori', big: String(ansTotal), sub: ansTotal ? `${groups.length} ${groups.length === 1 ? 'tema' : 'teme'}, za forme i intervjue` : 'Biblioteka je prazna' },
  ];
  const lede = !cvs.length
    ? 'Ovde je sve od čega agent pravi tvoje prijave. Kreni od CV-a.'
    : `Agent iz ovoga pravi prilagođene CV-eve, pakete i odgovore. ${ansTotal} ${ansTotal === 1 ? 'odgovor' : 'odgovora'} je u biblioteci.`;

  // ---------------- CV
  const editingCv = tab === 'cv' ? cvs.find((x) => x.id === edit) : undefined;
  const cvForm = (
    <details class="panel more-p" id="cvAdd" open={!!editingCv || (tab === 'cv' && isNew) || cvs.length === 0}>
      <summary class="fold">{editingCv ? `Izmeni: ${editingCv.name}` : 'Nova CV verzija'}</summary>
      <form method="post" action={editingCv ? `/materials/cv/${editingCv.id}` : '/materials/cv'} enctype="multipart/form-data" id="cvForm" data-full>
        <div class="form-grid">
          <div class="field"><label>Naziv *</label><input name="name" required placeholder="npr. Head of Delivery, Mid PM, Quickbase" value={editingCv?.name ?? ''} /></div>
          <div class="field"><label>Kada je koristiti (agent čita ovo)</label><input name="focus" placeholder="npr. head/senior delivery i implementation uloge" value={editingCv?.focus ?? ''} /></div>
        </div>
        <div class="field">
          <label>PDF {editingCv?.has_file ? '(prazno = zadrži postojeći)' : ''}</label>
          <input type="file" name="file" accept="application/pdf,.pdf" id="cvFile" />
          <div class="faint" id="cvStatus" style="font-size:.9rem;margin-top:4px">Tekst iz PDF-a se izvuče automatski u polje ispod.</div>
        </div>
        <div class="cv-editor">
          <div class="field"><label>CV (Markdown: # ime, ## sekcija, ### uloga — datumi, - stavka)</label><textarea name="content" id="cvText" rows={18} class="mono-ta">{editingCv?.content ?? ''}</textarea></div>
          <div class="field"><label>Pregled</label><div id="cvPreview" class="cv-doc prose"></div></div>
        </div>
        <label class="check"><input type="checkbox" name="is_default" value="1" checked={!!editingCv?.is_default || (!editingCv && cvs.length === 0)} /> Glavna verzija (agent je koristi kad ne zna koju)</label>
        <div class="form-actions">
          {editingCv && <a href="/materials" class="btn btn-line btn-sm">Otkaži</a>}
          <button type="submit" class="btn btn-go btn-sm">Sačuvaj</button>
        </div>
      </form>
    </details>
  );
  const bodyCv = (
    <>
      {def?.content && (
        <div class="panel mock-iv">
          <div><b>Pregled CV-a kao od recruitera</b><span class="faint">Claude čita „{def.name}“ za 30 sekundi kao recruiter: prvi utisak, 5 najvećih problema sa boljom verzijom, šta ATS ne vidi i šta ne dirati.</span></div>
          <AskClaude prompt={PROMPTS.cvReview(def.name, def.content)} label="Pregledaj CV" />
        </div>
      )}
      <div class="mt-cvs">
        {cvs.map((cv) => (
          <article class="mt-cv">
            <div class="mt-paper">
              {cv.content ? <div class="mt-paper-in">{raw(cvHtml(cv.content).replace(/<a\b[^>]*>|<\/a>/g, ''))}</div> : <div class="mt-paper-empty">Nema teksta.<br />Dodaj PDF ili tekst.</div>}
              {cv.content && <a class="mt-paper-a" href={`/materials/cv/${cv.id}/view`} target="_blank" rel="noopener" data-tip="Otvori CV u punoj veličini" aria-label="Otvori CV"></a>}
            </div>
            <div class="mt-cv-b">
              <div class="ch"><h2>{cv.name}</h2>{cv.is_default ? <span class="tag">Glavni CV</span> : null}</div>
              <p class="mt-cv-f">{cv.focus ?? 'Nije navedeno kada se koristi. Dodaj to u „Izmeni“, da agent zna kad da je izabere.'}</p>
              <ul class="mt-facts">
                <li><Icon n={cv.has_file ? 'ok' : 'upozorenje'} />{cv.has_file ? 'PDF original je sačuvan' : 'Nema PDF originala'}</li>
                <li><Icon n={cv.content ? 'ok' : 'upozorenje'} />{cv.content ? 'Tekst za agenta je tu' : 'Nema teksta za agenta'}</li>
                <li><Icon n="sat" />Izmenjen {fmtDate(cv.updated_at)}</li>
              </ul>
              <div class="mt-acts">
                {cv.has_file ? <a href={`/materials/cv/${cv.id}/file`} class="btn btn-go btn-sm"><Mi n="download" />Preuzmi PDF</a> : null}
                <a href={`/materials?edit=${cv.id}#cvAdd`} class="btn btn-line btn-sm"><Mi n="izmeni" />Izmeni</a>
                <AskClaude prompt={PROMPTS.cvFormat(cv.id)} label="Sredi sa Claude-om" />
                <AskClaude prompt={PROMPTS.cv(cv.id)} label="Popuni profil iz CV-a" />
                <form method="post" action={`/materials/cv/${cv.id}/delete`} data-full><button class="btn btn-line btn-sm " type="submit" data-confirm="Obriši ovu CV verziju?"><Mi n="obrisi" />Obriši</button></form>
              </div>
            </div>
          </article>
        ))}
      </div>
      <div class="mk-lazy" data-src="/market/panel"><p class="faint" style="margin:28px 0 8px">Učitavam „Šta tržište traži“…</p></div>
      <script>{raw(`(function(){var d=document.querySelector('.mk-lazy');if(!d)return;fetch(d.dataset.src).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(h){d.innerHTML=h}).catch(function(){d.innerHTML='<p class="faint">„Šta tržište traži“ trenutno ne može da se izračuna.</p>'})})();`)}</script>
      {cvForm}
      <script type="module" src="/cv-upload.js"></script>
    </>
  );

  // ---------------- Odgovori
  const editingAns = tab === 'answers' && edit ? answers.find((x) => x.id === edit) ?? (await db.prepare('SELECT * FROM answers WHERE id = ?').bind(edit).first<AnswerRow>()) : null;
  const showAnsForm = !!editingAns || (tab === 'answers' && isNew);
  const bodyAnswers = (
    <>
      <div class="ch mt-sec">
        <h2>Biblioteka odgovora</h2>
        <form method="get" action="/materials" class="mt-find" role="search">
          <input type="hidden" name="tab" value="answers" />
          <input type="search" name="q" value={search} placeholder="Nađi odgovor, npr. remote, plata, conflict…" autocomplete="off" />
          {search && <a href="/materials?tab=answers" class="faint" style="font-size:.9rem">očisti</a>}
        </form>
        <span style="margin-left:auto;display:flex;gap:8px"><AskClaude prompt={PROMPTS.answersImport()} label="Uvezi iz paketa" /><a href="/materials?tab=answers&new=1#ansForm" class="btn btn-go btn-sm">Novi odgovor</a></span>
      </div>
      {showAnsForm && (
        <div class="panel ans-form" id="ansForm">
          <div class="panel-head"><h3>{editingAns ? 'Izmeni odgovor' : 'Novi odgovor'}</h3></div>
          <form method="post" action={editingAns ? `/materials/answers/${editingAns.id}` : '/materials/answers'}>
            <div class="field"><label>Pitanje *</label><input name="question" required placeholder="npr. Tell us about a time you managed a complex calendar" value={editingAns?.question ?? ''} /></div>
            <div class="field"><label>Odgovor *</label><textarea name="answer" required rows={editingAns ? 10 : 6}>{editingAns?.answer ?? ''}</textarea></div>
            <div class="form-grid">
              <div class="field"><label>Tagovi (zarezom; npr. „plata“ određuje temu)</label><input name="tags" placeholder="motivacija, remote, plata" value={editingAns?.tags ?? ''} /></div>
              <div class="field"><label>Firma (opciono)</label><input name="company" value={editingAns?.company ?? ''} /></div>
            </div>
            <div class="form-actions"><a href="/materials?tab=answers" class="btn btn-line btn-sm">Otkaži</a><button type="submit" class="btn btn-go btn-sm">Sačuvaj</button></div>
          </form>
        </div>
      )}
      {answers.length === 0 && <div class="panel faint">{search ? `Ništa za „${search}“.` : 'Biblioteka je prazna. Odgovori koje pišemo za forme se čuvaju ovde, pa ih sledeći put samo kopiraš.'}</div>}
      <div class="mt-ans">
        {groups.map((g) => (
          <section class="mt-ans-col">
            <div class="ans-cat-h">{g.label}<span class="faint">{g.items.length}</span></div>
            {g.items.map((a) => (
              <details class="ans-card" open={!!search}>
                <summary><span class="q">{a.question}</span><span class="meta">{[a.company, ...tagList(a.tags)].filter(Boolean).join(', ')}</span></summary>
                <div class="prewrap ans-text">{a.answer}</div>
                <div class="mat-actions">
                  <button type="button" class="btn btn-go btn-sm" data-copy-text={a.answer}><Mi n="kopiraj" />Kopiraj</button>
                  {a.job_id && <a href={`/jobs/${a.job_id}`} class="btn btn-line btn-sm">Oglas</a>}
                  <a href={`/materials?tab=answers&edit=${a.id}#ansForm`} class="btn btn-line btn-sm"><Mi n="izmeni" />Izmeni</a>
                  <form method="post" action={`/materials/answers/${a.id}/delete`} data-full><button class="btn btn-line btn-sm" type="submit" data-confirm="Obriši odgovor?"><Mi n="obrisi" />Obriši</button></form>
                </div>
              </details>
            ))}
          </section>
        ))}
      </div>
    </>
  );

  return c.html(
    <Layout title="CV i materijali" active="materials" user={user}>
      <style>{raw(CV_DESIGN_CSS.replace(/\.sheet/g, '.mt-paper-in'))}</style>
      <div class="content">
        {ok && OK[ok] && <Flash kind={ok === 'big' ? 'warn' : 'ok'}>{OK[ok]}</Flash>}
        <div class="page-head"><div><h1>CV i materijali</h1><p class="sub">{lede}</p></div></div>
        {next && <InkNote title={next.title} sub={next.sub}>{next.ask ? <AskClaude prompt={next.ask} label={next.cta} /> : <a href={next.href} class="btn">{next.cta}</a>}</InkNote>}
        <nav class="mt-tiles" aria-label="Delovi">
          {tiles.map((t) => (
            <a href={`/materials?tab=${t.k}`} class={`mt-tile${tab === t.k ? ' on' : ''}`} aria-current={tab === t.k ? 'page' : undefined}>
              <span class="ric"><Icon n={t.k === 'cv' ? 'cv' : 'zad'} /></span>
              <span class="rt"><b>{t.title}</b><span>{t.sub}</span></span><b class="mt-n">{t.big}</b>
            </a>
          ))}
        </nav>
        <section class="mt-body">{tab === 'cv' ? bodyCv : bodyAnswers}</section>
      </div>
    </Layout>,
  );
});

// ------------------------------------------------------------------ CV

async function saveCv(c: any, id: number | null) {
  const b = await c.req.parseBody();
  const name = s(b.name);
  if (!name) return c.redirect('/materials');
  const isDefault = b.is_default ? 1 : 0;
  const file = b.file instanceof File && b.file.size > 0 ? (b.file as File) : null;
  let tooBig = false;
  let data: ArrayBuffer | null = null;
  if (file) {
    if (file.size > MAX_FILE) tooBig = true;
    else data = await file.arrayBuffer();
  }
  const db: D1Database = c.env.DB;
  if (isDefault) await db.prepare('UPDATE cv_versions SET is_default = 0').run();
  if (id) {
    await db.prepare(`UPDATE cv_versions SET name=?, focus=?, content=?, is_default=?, updated_at=datetime('now') WHERE id=?`).bind(name, s(b.focus), s(b.content), isDefault, id).run();
    if (data) await db.prepare('UPDATE cv_versions SET file_name=?, file_type=?, file_data=? WHERE id=?').bind(file!.name, file!.type || 'application/pdf', data, id).run();
  } else {
    await db
      .prepare('INSERT INTO cv_versions (name, focus, content, file_name, file_type, file_data, is_default) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(name, s(b.focus), s(b.content), data ? file!.name : null, data ? file!.type || 'application/pdf' : null, data, isDefault)
      .run();
  }
  await invalidateGaps(db);
  return c.redirect(`/materials?ok=${tooBig ? 'big' : 'cv'}`);
}

materialsRoutes.post('/materials/cv', (c) => saveCv(c, null));
materialsRoutes.post('/materials/cv/:id', (c) => saveCv(c, Number(c.req.param('id'))));
materialsRoutes.post('/materials/cv/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM cv_versions WHERE id = ?').bind(Number(c.req.param('id'))).run();
  await invalidateGaps(c.env.DB);
  return c.redirect('/materials?ok=cvdel');
});
materialsRoutes.get('/materials/cv/:id/view', async (c) => {
  const row = await c.env.DB.prepare('SELECT name, content FROM cv_versions WHERE id = ?').bind(Number(c.req.param('id'))).first<{ name: string; content: string | null }>();
  if (!row?.content) return c.redirect('/materials');
  return c.html(<CvPage title={row.name} md={row.content} bar={<div class="bar"><a href="/materials">← Materijali</a></div>} />);
});

materialsRoutes.get('/materials/cv/:id/file', async (c) => {
  const row = await c.env.DB.prepare('SELECT file_name, file_type, file_data FROM cv_versions WHERE id = ?').bind(Number(c.req.param('id'))).first<{ file_name: string; file_type: string; file_data: ArrayBuffer | number[] }>();
  if (!row?.file_data) return c.text('Nema fajla.', 404);
  const bytes = row.file_data instanceof ArrayBuffer ? new Uint8Array(row.file_data) : new Uint8Array(row.file_data as number[]);
  const name = (row.file_name || 'CV.pdf').replace(/[^\w.\- ]+/g, '_');
  return new Response(bytes, {
    headers: { 'content-type': row.file_type || 'application/pdf', 'content-disposition': `inline; filename="${name}"`, 'cache-control': 'private, no-store' },
  });
});

// ------------------------------------------------------------------ answers

async function saveAnswer(c: any, id: number | null) {
  const b = await c.req.parseBody();
  const q = s(b.question);
  const a = s(b.answer);
  if (!q || !a) return c.redirect('/materials?tab=answers');
  const back = s(b.back);
  if (id) await c.env.DB.prepare(`UPDATE answers SET question=?, answer=?, tags=?, company=?, updated_at=datetime('now') WHERE id=?`).bind(q, a, s(b.tags), s(b.company), id).run();
  else {
    const jobId = Number(b.job_id) || null;
    await c.env.DB.prepare('INSERT INTO answers (question, answer, tags, company, job_id) VALUES (?, ?, ?, ?, ?)').bind(q, a, s(b.tags), s(b.company), jobId).run();
  }
  return c.redirect(safeBack(back, '/materials?tab=answers&ok=ans'));
}
materialsRoutes.post('/materials/answers', (c) => saveAnswer(c, null));
materialsRoutes.post('/materials/answers/:id', (c) => saveAnswer(c, Number(c.req.param('id'))));
materialsRoutes.post('/materials/answers/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM answers WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/materials?tab=answers&ok=ansdel');
});
