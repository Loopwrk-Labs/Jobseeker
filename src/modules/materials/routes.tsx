import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, fmtDate } from '../../views/helpers';
import { AskClaude, PROMPTS } from '../../lib/claude';
import { raw } from 'hono/html';
import { renderMarkdown } from '../../lib/markdown';
import { safeBack } from '../../lib/safe';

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
export interface StoryRow {
  id: number;
  title: string;
  tags: string | null;
  situation: string | null;
  task: string | null;
  action: string | null;
  result: string | null;
  source: string;
  updated_at: string;
  raw: string | null;
  status: 'draft' | 'final';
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
  ['stories', 'STAR priče'],
  ['answers', 'Biblioteka odgovora'],
] as const;
type Tab = (typeof TABS)[number][0];

const OK: Record<string, string> = {
  cv: 'CV je sačuvan.',
  cvdel: 'CV verzija je obrisana.',
  story: 'Priča je sačuvana.',
  storydel: 'Priča je obrisana.',
  dict: 'Beleška je sačuvana i čeka da je Claude sredi u STAR format.',
  voice: 'Snimak je prepoznat i čeka da ga Claude sredi u STAR format.',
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

materialsRoutes.get('/materials', async (c) => {
  const user = c.get('user') as SessionUser;
  const q = c.req.query('tab');
  const search0 = (c.req.query('q') ?? '').trim();
  const like0 = `%${search0}%`;
  const counts: Record<Tab, number> | null = search0
    ? await (async () => {
        const r = await c.env.DB.prepare(
          `SELECT (SELECT count(*) FROM cv_versions WHERE name LIKE ?1 OR focus LIKE ?1 OR content LIKE ?1) AS cv,
                  (SELECT count(*) FROM stories WHERE title LIKE ?1 OR tags LIKE ?1 OR situation LIKE ?1 OR task LIKE ?1 OR action LIKE ?1 OR result LIKE ?1) AS stories,
                  (SELECT count(*) FROM answers WHERE question LIKE ?1 OR answer LIKE ?1 OR tags LIKE ?1 OR company LIKE ?1) AS answers`,
        ).bind(like0).first<Record<Tab, number>>();
        return r ?? { cv: 0, stories: 0, answers: 0 };
      })()
    : null;
  const explicit = TABS.find(([k]) => k === q)?.[0] as Tab | undefined;
  const tab: Tab = explicit ?? (counts ? ((TABS.find(([k]) => counts[k] > 0)?.[0] as Tab) ?? 'answers') : 'cv');
  const has = (...vals: (string | null | undefined)[]) => vals.some((v) => (v ?? '').toLowerCase().includes(search0.toLowerCase()));
  const ok = c.req.query('ok');
  const edit = Number(c.req.query('edit') || 0);
  const search = (c.req.query('q') ?? '').trim();
  const tag = (c.req.query('tag') ?? '').trim();

  let ansCount = 0;
  let bodyCv: any = null;
  let bodyStories: any = null;
  let bodyAnswers: any = null;

  {
    const allCvs = await listCvs(c.env.DB);
    const cvs = search0 ? allCvs.filter((x) => has(x.name, x.focus, x.content)) : allCvs;
    const editing = tab === 'cv' ? allCvs.find((x) => x.id === edit) : undefined;
    bodyCv = (
      <>
        {!search0 && <div class="panel">
          <div class="panel-head">
            <h3>{editing ? `Izmeni: ${editing.name}` : 'Nova CV verzija'}</h3>
          </div>
          <form method="post" action={editing ? `/materials/cv/${editing.id}` : '/materials/cv'} enctype="multipart/form-data" id="cvForm">
            <div class="form-grid">
              <div class="field"><label>Naziv *</label><input name="name" required placeholder="npr. Head of Delivery, Mid PM, Quickbase" value={editing?.name ?? ''} /></div>
              <div class="field"><label>Kada je koristiti (agent čita ovo)</label><input name="focus" placeholder="npr. head/senior delivery i implementation uloge" value={editing?.focus ?? ''} /></div>
            </div>
            <div class="field">
              <label>PDF {editing?.has_file ? '(prazno = zadrži postojeći)' : ''}</label>
              <input type="file" name="file" accept="application/pdf,.pdf" id="cvFile" />
              <div class="faint" id="cvStatus" style="font-size:.8rem;margin-top:4px">Tekst iz PDF-a se izvuče automatski u polje ispod.</div>
            </div>
            <div class="cv-editor">
              <div class="field">
                <label>CV (Markdown: # ime, ## sekcija, ### firma — datumi, - stavka)</label>
                <textarea name="content" id="cvText" rows={18} class="mono-ta">{editing?.content ?? ''}</textarea>
              </div>
              <div class="field">
                <label>Pregled</label>
                <div id="cvPreview" class="cv-doc prose"></div>
              </div>
            </div>
            <label class="check"><input type="checkbox" name="is_default" value="1" checked={!!editing?.is_default || (!editing && cvs.length === 0)} /> Podrazumevana verzija</label>
            <div class="form-actions">
              {editing && <a href="/materials" class="btn btn-line btn-sm">Otkaži</a>}
              <button type="submit" class="btn btn-solid btn-sm">Sačuvaj</button>
            </div>
          </form>
        </div>}
        {cvs.length === 0 ? (
          <div class="panel"><div class="faint">{search0 ? 'Nijedna CV verzija ne odgovara pretrazi.' : 'Još nema CV verzija. Dodaj PDF iznad; agent posle bira pravu verziju za svaki oglas.'}</div></div>
        ) : (
          <div class="mat-grid cvs">
            {cvs.map((cv) => (
              <div class="panel mat-card">
                <div class="mat-top">
                  <div>
                    <div class="mat-title">{cv.name} {cv.is_default ? <span class="tag-default">podrazumevani</span> : null}</div>
                    <div class="faint" style="font-size:.84rem">{cv.focus ?? 'Bez opisa kada se koristi'}</div>
                  </div>
                </div>
                <div class="mat-meta mono">
                  {cv.has_file ? <a href={`/materials/cv/${cv.id}/file`}>{cv.file_name ?? 'CV.pdf'} ↓</a> : <span>bez PDF-a</span>}
                  <span>{cv.content ? `${cv.content.length.toLocaleString('sr-RS')} znakova teksta` : 'bez teksta'}</span>
                  <span>izmenjen {fmtDate(cv.updated_at)}</span>
                </div>
                {cv.content && (
                  <details class="cv-view">
                    <summary class="panel-sum">Pregled CV-a</summary>
                    <div class="cv-doc prose">{raw(renderMarkdown(cv.content))}</div>
                  </details>
                )}
                <div class="mat-actions">
                  <AskClaude prompt={PROMPTS.cvFormat(cv.id)} label="Sredi sa Claude-om" />
                  <AskClaude prompt={PROMPTS.cv(cv.id)} label="Popuni profil iz CV-a" />
                  <a href={`/materials?edit=${cv.id}`} class="btn btn-line btn-sm">Izmeni</a>
                  <form method="post" action={`/materials/cv/${cv.id}/delete`} onsubmit="return confirm('Obrisati ovu CV verziju?')">
                    <button class="btn btn-line btn-sm" type="submit">Obriši</button>
                  </form>
                </div>
              </div>
            ))}
          </div>
        )}
        <script type="module" src="/cv-upload.js"></script>
      </>
    );
  }

  {
    const { results } = await c.env.DB.prepare('SELECT * FROM stories ORDER BY updated_at DESC, id DESC').all<StoryRow>();
    const all = results ?? [];
    const tags = [...new Set(all.flatMap((x) => tagList(x.tags)))].sort();
    const rows = (tag ? all.filter((x) => tagList(x.tags).includes(tag)) : all).filter((x) => (search0 ? has(x.title, x.tags, x.situation, x.task, x.action, x.result, x.raw) : x.status !== 'draft'));
    const editing = tab === 'stories' ? all.find((x) => x.id === edit) : undefined;
    const drafts = all.filter((x) => x.status === 'draft');
    bodyStories = (
      <>
        {!search0 && !editing && (
          <div class="panel voice" id="voice">
            <div class="panel-head">
              <h3>Snimi priču glasom</h3>
              <select id="voiceLang" class="voice-lang" aria-label="Jezik">
                <option value="sr">Srpski</option>
                <option value="en">English</option>
                <option value="">Auto</option>
              </select>
            </div>
            <div class="voice-row">
              <button type="button" class="voice-btn" id="voiceBtn" aria-label="Počni snimanje"><span class="voice-dot"></span><span id="voiceLabel">Snimi</span></button>
              <div class="voice-info">
                <div class="mono voice-time" id="voiceTime">0:00</div>
                <div class="faint" id="voiceStatus">Ispričaj priču kao da si na intervjuu: šta je bila situacija, šta si ti uradio i kako se završilo. Claude je posle sredi u STAR format na engleskom.</div>
              </div>
            </div>
            <form method="post" action="/materials/stories/dictate" class="voice-dictate">
              <label for="dictateText" class="k">Ili izdiktiraj ovde (FluidVoice na Macu, diktiranje na telefonu) ili nalepi tekst</label>
              <textarea id="dictateText" name="raw" rows={4} placeholder="Klikni ovde, pa pritisni prečicu za FluidVoice i pričaj…" required></textarea>
              <div class="form-actions"><button type="submit" class="btn btn-solid btn-sm">Sačuvaj za sređivanje</button></div>
            </form>
          </div>
        )}
        {!search0 && drafts.length > 0 && !editing && (
          <div class="panel voice-drafts">
            <div class="panel-head">
              <h3>Čeka sređivanje ({drafts.length})</h3>
              <AskClaude prompt={PROMPTS.storyDrafts()} label="Sredi sa Claude-om" />
            </div>
            <div class="faint" style="font-size:.82rem;margin:-4px 0 10px">Sređuju se i same pri sledećem pokretanju agenta ili provere mejla.</div>
            {drafts.map((d) => (
              <div class="voice-draft">
                <div class="mat-top">
                  <div class="mat-title">{d.title}</div>
                  <div class="mat-actions">
                    <a href={`/materials?tab=stories&edit=${d.id}`} class="btn btn-line btn-sm">Uredi</a>
                    <form method="post" action={`/materials/stories/${d.id}/delete`} onsubmit="return confirm('Obrisati snimak?')"><button class="btn btn-line btn-sm" type="submit">Obriši</button></form>
                  </div>
                </div>
                <div class="voice-raw">{d.raw}</div>
              </div>
            ))}
          </div>
        )}
        <script src="/voice.js" defer></script>
        {!search0 && <div class="panel">
          <div class="panel-head">
            <h3>{editing ? 'Izmeni priču' : 'Nova STAR priča'}</h3>
            {!editing && <AskClaude prompt={PROMPTS.stories()} label="Neka Claude predloži priče" />}
          </div>
          <form method="post" action={editing ? `/materials/stories/${editing.id}` : '/materials/stories'}>
            <div class="form-grid">
              <div class="field"><label>Naslov *</label><input name="title" required placeholder="npr. Go-live pod pritiskom za US lanac" value={editing?.title ?? ''} /></div>
              <div class="field"><label>Tagovi (zarezom)</label><input name="tags" placeholder="liderstvo, konflikt, isporuka" value={editing?.tags ?? ''} /></div>
            </div>
            <div class="form-grid">
              <div class="field"><label>S – Situacija</label><textarea name="situation" rows={3}>{editing?.situation ?? ''}</textarea></div>
              <div class="field"><label>T – Zadatak</label><textarea name="task" rows={3}>{editing?.task ?? ''}</textarea></div>
            </div>
            <div class="form-grid">
              <div class="field"><label>A – Akcija</label><textarea name="action" rows={4}>{editing?.action ?? ''}</textarea></div>
              <div class="field"><label>R – Rezultat</label><textarea name="result" rows={4}>{editing?.result ?? ''}</textarea></div>
            </div>
            {editing?.raw && (
              <div class="field"><label>Transkript glasovne beleške</label><textarea name="raw" rows={4}>{editing.raw}</textarea></div>
            )}
            <div class="form-actions">
              {editing && <a href="/materials?tab=stories" class="btn btn-line btn-sm">Otkaži</a>}
              <button type="submit" class="btn btn-solid btn-sm">Sačuvaj</button>
            </div>
          </form>
        </div>}
        {tags.length > 0 && (
          <div class="chips" style="margin-bottom:12px">
            <a href="/materials?tab=stories" class="chip" style={!tag ? 'border-color:var(--ink);color:var(--ink)' : ''}>Sve ({all.length})</a>
            {tags.map((t) => <a href={`/materials?tab=stories&tag=${encodeURIComponent(t)}${search0 ? `&q=${encodeURIComponent(search0)}` : ''}`} class="chip" style={tag === t ? 'border-color:var(--ink);color:var(--ink)' : ''}>{t}</a>)}
          </div>
        )}
        {rows.length === 0 && <div class="panel"><div class="faint">{search0 ? 'Nijedna priča ne odgovara pretrazi.' : 'Još nema priča. Dodaj ručno ili pusti Claude da predloži iz tvog profila.'}</div></div>}
        <div class="stack">
          {rows.map((st) => {
            const text = `${st.title}\n\nSituation: ${st.situation ?? ''}\nTask: ${st.task ?? ''}\nAction: ${st.action ?? ''}\nResult: ${st.result ?? ''}`;
            return (
              <div class="panel story">
                <div class="mat-top">
                  <div>
                    <div class="mat-title">{st.title}</div>
                    <div class="story-tags">{tagList(st.tags).map((t) => <span class="chip-s">{t}</span>)}{st.source === 'agent' && <span class="chip-s faint">Claude</span>}</div>
                  </div>
                  <div class="mat-actions">
                    <button type="button" class="btn btn-line btn-sm" data-copy-text={text}>Kopiraj</button>
                    <a href={`/materials?tab=stories&edit=${st.id}`} class="btn btn-line btn-sm">Izmeni</a>
                    <form method="post" action={`/materials/stories/${st.id}/delete`} onsubmit="return confirm('Obrisati priču?')"><button class="btn btn-line btn-sm" type="submit">Obriši</button></form>
                  </div>
                </div>
                <div class="star">
                  {(['situation', 'task', 'action', 'result'] as const).map((k, i) => (
                    <div><div class="k">{'STAR'[i]} · {['Situacija', 'Zadatak', 'Akcija', 'Rezultat'][i]}</div><div class="v">{st[k] ?? <span class="faint">—</span>}</div></div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  }

  {
    const like = `%${search}%`;
    const { results } = await c.env.DB
      .prepare(
        search
          ? 'SELECT * FROM answers WHERE question LIKE ?1 OR answer LIKE ?1 OR tags LIKE ?1 OR company LIKE ?1 ORDER BY updated_at DESC LIMIT 200'
          : 'SELECT * FROM answers ORDER BY updated_at DESC LIMIT 200',
      )
      .bind(...(search ? [like] : []))
      .all<AnswerRow>();
    const rows = results ?? [];
    const editing = tab === 'answers' && edit ? rows.find((x) => x.id === edit) ?? (await c.env.DB.prepare('SELECT * FROM answers WHERE id = ?').bind(edit).first<AnswerRow>()) : null;
    const showForm = !!editing || (tab === 'answers' && c.req.query('new') === '1');
    const groups = ANS_CATS.map(([k, label]) => ({ k, label, items: rows.filter((r) => ansCat(r) === k) })).filter((g) => g.items.length);
    ansCount = rows.length;
    bodyAnswers = (
      <>
        <div class="ans-bar">
          <div class="ans-chips">
            {groups.map((g) => <a href={`#cat-${g.k}`} class="chip-s">{g.label} <b>{g.items.length}</b></a>)}
          </div>
          {!showForm && <a href="/materials?tab=answers&new=1" class="btn btn-go btn-sm">+ Novi odgovor</a>}
        </div>
        {showForm && (
          <div class="panel ans-form">
            <div class="panel-head">
              <h3>{editing ? 'Izmeni odgovor' : 'Novi odgovor'}</h3>
              {!editing && <AskClaude prompt={PROMPTS.answersImport()} label="Uvezi iz paketa za prijavu" />}
            </div>
            <form method="post" action={editing ? `/materials/answers/${editing.id}` : '/materials/answers'}>
              <div class="field"><label>Pitanje *</label><input name="question" required placeholder="npr. Tell us about a time you managed a complex calendar" value={editing?.question ?? ''} /></div>
              <div class="field"><label>Odgovor *</label><textarea name="answer" required rows={editing ? 10 : 6}>{editing?.answer ?? ''}</textarea></div>
              <div class="form-grid">
                <div class="field"><label>Tagovi (zarezom; kategoriju možeš i ovde da zadaš, npr. „plata“)</label><input name="tags" placeholder="motivacija, remote, plata" value={editing?.tags ?? ''} /></div>
                <div class="field"><label>Firma (opciono)</label><input name="company" value={editing?.company ?? ''} /></div>
              </div>
              <div class="form-actions">
                <a href="/materials?tab=answers" class="btn btn-line btn-sm">Otkaži</a>
                <button type="submit" class="btn btn-go btn-sm">Sačuvaj</button>
              </div>
            </form>
          </div>
        )}
        {rows.length === 0 && <div class="panel"><div class="faint">{search ? 'Ništa ne odgovara pretrazi.' : 'Biblioteka je prazna. Odgovori koje pišemo za forme se čuvaju ovde.'}</div></div>}
        {groups.map((g) => (
          <section class="ans-cat" id={`cat-${g.k}`}>
            <div class="ans-cat-h"><span class={`ans-dot c-${g.k}`}></span>{g.label}<span class="faint">{g.items.length}</span></div>
            <div class="ans-grid">
              {g.items.map((a) => (
                <details class={`ans-card c-${g.k}`} open={!!search0}>
                  <summary>
                    <span class="q">{a.question}</span>
                    <span class="meta">{[a.company, ...tagList(a.tags)].filter(Boolean).join(' · ')}</span>
                  </summary>
                  <div class="prewrap ans-text">{a.answer}</div>
                  <div class="mat-actions">
                    <button type="button" class="btn btn-go btn-sm" data-copy-text={a.answer}>Kopiraj</button>
                    {a.job_id && <a href={`/jobs/${a.job_id}`} class="btn btn-line btn-sm">Oglas</a>}
                    <a href={`/materials?tab=answers&edit=${a.id}`} class="btn btn-line btn-sm">Izmeni</a>
                    <form method="post" action={`/materials/answers/${a.id}/delete`} onsubmit="return confirm('Obrisati odgovor?')"><button class="btn btn-line btn-sm" type="submit">Obriši</button></form>
                  </div>
                </details>
              ))}
            </div>
          </section>
        ))}
      </>
    );
  }

  return c.html(
    <Layout title="Materijali" active="materials" user={user}>
      <Topbar crumb={<><a href="/profile">Ja</a> / <b>CV i materijali</b></>} />
      <div class="content" style="max-width:1100px">
        {ok && OK[ok] && <Flash kind={ok === 'big' ? 'warn' : 'ok'}>{OK[ok]}</Flash>}
        <div class="page-head">
          <div>
            <h1>Materijali</h1>
            <div class="sub">CV verzije, STAR priče i odgovori koje si već dao. Agent ih koristi kad pravi pakete.</div>
          </div>
        </div>
        <form method="get" action="/materials" class="mat-search" role="search">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"></circle><path d="M16 16l4.5 4.5"></path></svg>
          <input type="search" name="q" value={search0} placeholder="Pretraži CV verzije, STAR priče i odgovore…" autocomplete="off" id="matQ" />
          {explicit && <input type="hidden" name="tab" value={explicit} />}
          {search0 && <a href={explicit && explicit !== 'cv' ? `/materials?tab=${explicit}` : '/materials'} class="mat-clear" title="Očisti pretragu">✕</a>}
          <button class="btn btn-solid btn-sm" type="submit">Traži</button>
        </form>
        <nav class="mat-nav">
          {TABS.map(([k, l]) => (
            <a href={`#mat-${k}`} class={`mat-chip m-${k}`}>{l}{counts && <span class={`tab-n ${counts[k] ? 'hit' : ''}`}>{counts[k]}</span>}</a>
          ))}
        </nav>
        {search0 && <div class="faint" style="font-size:.84rem;margin:-6px 0 12px">Rezultati za „{search0}“. Forme za dodavanje su sakrivene dok pretražuješ.</div>}
        <section class="mat-sec m-cv" id="mat-cv">
          <div class="mat-sec-h"><span class="mat-dot"></span><h2>CV verzije</h2><span class="faint">Osnova za svaki prilagođen CV</span></div>
          {bodyCv}
        </section>
        <section class="mat-sec m-stories" id="mat-stories">
          <div class="mat-sec-h"><span class="mat-dot"></span><h2>STAR priče</h2><span class="faint">Primeri za intervjue i odgovore</span></div>
          {bodyStories}
        </section>
        <section class="mat-sec m-answers" id="mat-answers">
          <div class="mat-sec-h"><span class="mat-dot"></span><h2>Biblioteka odgovora</h2><span class="faint">{ansCount} odgovora iz formi</span></div>
          {bodyAnswers}
        </section>
        {explicit && raw(`<script>document.getElementById('mat-${explicit}')?.scrollIntoView({block:'start'})</script>`)}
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
  return c.redirect(`/materials?ok=${tooBig ? 'big' : 'cv'}`);
}

materialsRoutes.post('/materials/cv', (c) => saveCv(c, null));
materialsRoutes.post('/materials/cv/:id', (c) => saveCv(c, Number(c.req.param('id'))));
materialsRoutes.post('/materials/cv/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM cv_versions WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/materials?ok=cvdel');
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

// ------------------------------------------------------------------ stories

async function saveStory(c: any, id: number | null) {
  const b = await c.req.parseBody();
  const title = s(b.title);
  if (!title) return c.redirect('/materials?tab=stories');
  const star = [s(b.situation), s(b.task), s(b.action), s(b.result)];
  const status = star.some(Boolean) || !s(b.raw) ? 'final' : 'draft';
  const vals = [title, s(b.tags), ...star, s(b.raw), status];
  if (id) await c.env.DB.prepare(`UPDATE stories SET title=?, tags=?, situation=?, task=?, action=?, result=?, raw=?, status=?, updated_at=datetime('now') WHERE id=?`).bind(...vals, id).run();
  else await c.env.DB.prepare('INSERT INTO stories (title, tags, situation, task, action, result, raw, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(...vals).run();
  return c.redirect('/materials?tab=stories&ok=story');
}

// Voice note → Whisper (Workers AI, free allocation) → draft story with the raw transcript.
// The browser sends the recording in ~2-minute segments so each stays small.
const VOICE_MAX_BYTES = 12 * 1024 * 1024;
function toB64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(bin);
}
// Dictated or pasted text (e.g. FluidVoice on the Mac): same draft as a voice note.
materialsRoutes.post('/materials/stories/dictate', async (c) => {
  const b = await c.req.parseBody();
  const raw = s(b.raw);
  if (!raw) return c.redirect('/materials?tab=stories');
  const now = new Intl.DateTimeFormat('sr-RS', { timeZone: 'Europe/Belgrade', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date());
  await c.env.DB.prepare("INSERT INTO stories (title, raw, status) VALUES (?, ?, 'draft')").bind(`Diktirana beleška ${now}`, raw).run();
  return c.redirect('/materials?tab=stories&ok=dict');
});

materialsRoutes.post('/materials/stories/voice', async (c) => {
  if (!c.env.AI) return c.json({ error: 'Prepoznavanje govora nije uključeno (Workers AI).' }, 503);
  const b = await c.req.parseBody({ all: true });
  const files = ([] as unknown[]).concat(b.audio ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (!files.length) return c.json({ error: 'Snimak je prazan.' }, 400);
  if (files.reduce((n, f) => n + f.size, 0) > VOICE_MAX_BYTES) return c.json({ error: 'Snimak je predugačak (najviše oko 20 minuta).' }, 413);
  const lang = ['sr', 'en'].includes(String(b.lang)) ? String(b.lang) : undefined;
  const parts: string[] = [];
  try {
    for (const f of files) {
      const out = (await c.env.AI.run('@cf/openai/whisper-large-v3-turbo' as any, { audio: toB64(await f.arrayBuffer()), ...(lang ? { language: lang } : {}) } as any)) as { text?: string };
      if (out?.text?.trim()) parts.push(out.text.trim());
    }
  } catch (e) {
    console.error('whisper failed', e);
    return c.json({ error: 'Prepoznavanje govora nije uspelo (možda je dnevna besplatna kvota potrošena). Pokušaj kasnije.' }, 502);
  }
  const raw = parts.join(' ').trim();
  if (!raw) return c.json({ error: 'Nisam prepoznao govor. Probaj ponovo, bliže mikrofonu.' }, 422);
  const now = new Intl.DateTimeFormat('sr-RS', { timeZone: 'Europe/Belgrade', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date());
  const r = await c.env.DB.prepare("INSERT INTO stories (title, raw, status) VALUES (?, ?, 'draft')").bind(`Glasovna beleška ${now}`, raw).run();
  return c.json({ ok: true, id: r.meta.last_row_id });
});

materialsRoutes.post('/materials/stories', (c) => saveStory(c, null));
materialsRoutes.post('/materials/stories/:id', (c) => saveStory(c, Number(c.req.param('id'))));
materialsRoutes.post('/materials/stories/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM stories WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/materials?tab=stories&ok=storydel');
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
