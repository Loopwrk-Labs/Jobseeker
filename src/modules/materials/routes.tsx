import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, fmtDate } from '../../views/helpers';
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
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const tab: Tab = (TABS.find(([k]) => k === c.req.query('tab'))?.[0] as Tab) ?? 'cv';
  const ok = c.req.query('ok');
  const edit = Number(c.req.query('edit') || 0);
  const isNew = c.req.query('new') === '1';
  const search = tab === 'answers' ? (c.req.query('q') ?? '').trim() : '';

  const [cvs, storiesRes, ansRes] = await Promise.all([
    listCvs(db),
    db.prepare('SELECT * FROM stories ORDER BY updated_at DESC, id DESC').all<StoryRow>(),
    db.prepare(search ? 'SELECT * FROM answers WHERE question LIKE ?1 OR answer LIKE ?1 OR tags LIKE ?1 OR company LIKE ?1 ORDER BY updated_at DESC LIMIT 300' : 'SELECT * FROM answers ORDER BY updated_at DESC LIMIT 300')
      .bind(...(search ? [`%${search}%`] : [])).all<AnswerRow>(),
  ]);
  const allStories = storiesRes.results ?? [];
  const stories = allStories.filter((x) => x.status !== 'draft');
  const drafts = allStories.filter((x) => x.status === 'draft');
  const answers = ansRes.results ?? [];
  const ansTotal = search ? ((await db.prepare('SELECT COUNT(*) n FROM answers').first<{ n: number }>())?.n ?? answers.length) : answers.length;
  const def = cvs.find((x) => x.is_default) ?? cvs[0];
  const storyGaps = stories.map((st) => ({ st, g: gaps(st.situation, st.task, st.action, st.result) }));
  const ready = storyGaps.filter((x) => x.g === 0).length;
  const withGaps = storyGaps.filter((x) => x.g > 0);
  const groups = ANS_CATS.map(([k, label]) => ({ k, label, items: answers.filter((r) => ansCat(r) === k) })).filter((g) => g.items.length);

  // "Prvo ovo": the single most useful thing to do here
  type Next = { kind: string; k: string; title: string; sub: string; cta: string; href?: string; ask?: string };
  const next: Next | null = !cvs.length
    ? { kind: 'cv', k: 'CV', title: 'Dodaj svoj CV', sub: 'Bez CV-a agent ne može da pravi prilagođene CV-eve ni pakete.', cta: 'Dodaj CV', href: '/materials?new=1#cvForm' }
    : drafts.length
      ? { kind: 'voice', k: 'Glasovne beleške', title: `${drafts.length} ${drafts.length === 1 ? 'beleška čeka' : 'beleške čekaju'} da postanu STAR priče`, sub: 'Sređuju se i same pri sledećem pokretanju agenta, ili odmah sa Claude-om.', cta: 'Sredi sa Claude-om', ask: PROMPTS.storyDrafts() }
      : withGaps.length
        ? { kind: 'gap', k: 'STAR priče', title: `${withGaps.length} ${withGaps.length === 1 ? 'priča ima' : 'priče imaju'} praznine u [zagradama]`, sub: `Popuni stvarne detalje, pa agent sme da ih koristi u odgovorima. Prva: „${withGaps[0].st.title}“.`, cta: 'Popuni', href: `/materials?tab=stories&edit=${withGaps[0].st.id}#storyForm` }
        : null;

  const tiles: { k: Tab; title: string; big: string; sub: string }[] = [
    { k: 'cv', title: 'CV verzije', big: String(cvs.length), sub: def ? `Glavni: ${def.name}` : 'Još nema CV-a' },
    { k: 'stories', title: 'STAR priče', big: String(stories.length), sub: stories.length ? `${ready} spremno${withGaps.length ? ` · ${withGaps.length} sa prazninama` : ''}${drafts.length ? ` · ${drafts.length} na čekanju` : ''}` : drafts.length ? `${drafts.length} beleški na čekanju` : 'Još nema priča' },
    { k: 'answers', title: 'Odgovori', big: String(ansTotal), sub: ansTotal ? `${groups.length} ${groups.length === 1 ? 'tema' : 'teme'} · za forme i intervjue` : 'Biblioteka je prazna' },
  ];
  const lede = !cvs.length
    ? 'Ovde je sve od čega agent pravi tvoje prijave. Kreni od CV-a.'
    : `Agent iz ovoga pravi prilagođene CV-eve, pakete i odgovore. ${ready} ${ready === 1 ? 'priča je spremna' : 'priča je spremno'} za intervju, ${ansTotal} ${ansTotal === 1 ? 'odgovor' : 'odgovora'} je u biblioteci.`;

  // ---------------- CV
  const editingCv = tab === 'cv' ? cvs.find((x) => x.id === edit) : undefined;
  const cvForm = (
    <details class="mt-add" id="cvAdd" open={!!editingCv || (tab === 'cv' && isNew) || cvs.length === 0}>
      <summary class="mt-add-s">{editingCv ? `Izmeni: ${editingCv.name}` : '+ Nova CV verzija'}</summary>
      <form method="post" action={editingCv ? `/materials/cv/${editingCv.id}` : '/materials/cv'} enctype="multipart/form-data" id="cvForm" data-full>
        <div class="form-grid">
          <div class="field"><label>Naziv *</label><input name="name" required placeholder="npr. Head of Delivery, Mid PM, Quickbase" value={editingCv?.name ?? ''} /></div>
          <div class="field"><label>Kada je koristiti (agent čita ovo)</label><input name="focus" placeholder="npr. head/senior delivery i implementation uloge" value={editingCv?.focus ?? ''} /></div>
        </div>
        <div class="field">
          <label>PDF {editingCv?.has_file ? '(prazno = zadrži postojeći)' : ''}</label>
          <input type="file" name="file" accept="application/pdf,.pdf" id="cvFile" />
          <div class="faint" id="cvStatus" style="font-size:.8rem;margin-top:4px">Tekst iz PDF-a se izvuče automatski u polje ispod.</div>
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
        <div class="mock-iv" style="margin-bottom:14px">
          <div><b>Pregled CV-a kao od recruitera</b><span class="faint">Claude čita „{def.name}“ za 30 sekundi kao recruiter: prvi utisak, 5 najvećih problema sa boljom verzijom, šta ATS ne vidi i šta ne dirati.</span></div>
          <AskClaude prompt={PROMPTS.cvReview(def.name, def.content)} label="Pregledaj CV" />
        </div>
      )}
      <div class="mt-cvs">
        {cvs.map((cv) => (
          <article class={`mt-cv${cv.is_default ? ' main' : ''}`}>
            <div class="mt-paper">
              {cv.content ? <div class="mt-paper-in">{raw(cvHtml(cv.content).replace(/<a\b[^>]*>|<\/a>/g, ''))}</div> : <div class="mt-paper-empty">Nema teksta.<br />Dodaj PDF ili tekst.</div>}
              {cv.content && <a class="mt-paper-a" href={`/materials/cv/${cv.id}/view`} target="_blank" rel="noopener" data-tip="Otvori CV u punoj veličini" aria-label="Otvori CV"></a>}
            </div>
            <div class="mt-cv-b">
              <div class="mt-cv-k">{cv.is_default ? 'Glavni CV' : 'CV verzija'}</div>
              <h3 class="mt-cv-t">{cv.name}</h3>
              <p class="mt-cv-f">{cv.focus ?? 'Nije navedeno kada se koristi. Dodaj to u „Izmeni“, da agent zna kad da je izabere.'}</p>
              <div class="mt-facts">
                <span class={cv.has_file ? 'ok' : 'warn'}>{cv.has_file ? 'PDF original sačuvan' : 'Nema PDF originala'}</span>
                <span class={cv.content ? 'ok' : 'warn'}>{cv.content ? `${Math.round(cv.content.length / 100) / 10}k znakova teksta` : 'Nema teksta za agenta'}</span>
                <span>Izmenjen {fmtDate(cv.updated_at)}</span>
              </div>
              <div class="mt-acts">
                {cv.has_file ? <a href={`/materials/cv/${cv.id}/file`} class="btn btn-go btn-sm">Preuzmi PDF</a> : null}
                <a href={`/materials?edit=${cv.id}#cvAdd`} class="btn btn-line btn-sm">Izmeni</a>
                <AskClaude prompt={PROMPTS.cvFormat(cv.id)} label="Sredi sa Claude-om" />
                <AskClaude prompt={PROMPTS.cv(cv.id)} label="Popuni profil iz CV-a" />
                <form method="post" action={`/materials/cv/${cv.id}/delete`} data-full><button class="btn btn-line btn-sm ex-purge" type="submit" data-confirm="Obriši ovu CV verziju?">Obriši</button></form>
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

  // ---------------- STAR
  const editingSt = tab === 'stories' ? allStories.find((x) => x.id === edit) : undefined;
  const bodyStories = (
    <>
      <div class="mt-two">
        <div class="panel voice" id="voice">
          <div class="panel-head">
            <h3>Ispričaj priču glasom</h3>
            <select id="voiceLang" class="voice-lang" aria-label="Jezik"><option value="sr">Srpski</option><option value="en">English</option><option value="">Auto</option></select>
          </div>
          <div class="voice-row">
            <button type="button" class="voice-btn" id="voiceBtn" aria-label="Počni snimanje"><span class="voice-dot"></span><span id="voiceLabel">Snimi</span></button>
            <div class="voice-info">
              <div class="mono voice-time" id="voiceTime">0:00</div>
              <div class="faint" id="voiceStatus">Pričaj kao na intervjuu: situacija, šta si ti uradio, kako se završilo. Claude posle napravi STAR na engleskom.</div>
            </div>
          </div>
          <details class="mt-dict">
            <summary>Ili izdiktiraj / nalepi tekst</summary>
            <form method="post" action="/materials/stories/dictate" class="voice-dictate">
              <textarea id="dictateText" name="raw" rows={4} placeholder="Klikni ovde, pa pritisni prečicu za FluidVoice i pričaj…" required></textarea>
              <div class="form-actions"><button type="submit" class="btn btn-solid btn-sm">Sačuvaj za sređivanje</button></div>
            </form>
          </details>
        </div>
        <div class="panel voice-drafts">
          <div class="panel-head">
            <h3>Čeka sređivanje{drafts.length ? <span class="dz-n" style="margin-left:8px">{drafts.length}</span> : null}</h3>
            {drafts.length > 0 && <AskClaude prompt={PROMPTS.storyDrafts()} label="Sredi sa Claude-om" />}
          </div>
          {drafts.length === 0 && <div class="faint" style="font-size:.88rem">Nema beleški na čekanju. Snimi priču levo, pa je Claude pretvori u STAR.</div>}
          {drafts.map((d) => (
            <div class="voice-draft">
              <div class="mat-top">
                <div class="mat-title">{d.title}</div>
                <div class="mat-actions">
                  <a href={`/materials?tab=stories&edit=${d.id}#storyForm`} class="btn btn-line btn-sm">Uredi</a>
                  <form method="post" action={`/materials/stories/${d.id}/delete`} data-full><button class="btn btn-line btn-sm" type="submit" data-confirm="Obriši?">Obriši</button></form>
                </div>
              </div>
              <div class="voice-raw">{d.raw}</div>
            </div>
          ))}
        </div>
      </div>
      <script src="/voice.js" defer></script>
      <div class="mt-sec-h"><h2>Tvoje priče</h2><span class="faint">{stories.length ? `${ready} od ${stories.length} spremno za intervju` : ''}</span><span style="margin-left:auto;display:flex;gap:8px"><AskClaude prompt={PROMPTS.stories()} label="Neka Claude predloži priče" /><a href="/materials?tab=stories&new=1#storyForm" class="btn btn-go btn-sm">+ Nova priča</a></span></div>
      {stories.length === 0 && <div class="panel faint">Još nema priča. Snimi jednu glasom ili pusti Claude da predloži iz tvog profila.</div>}
      <div class="mt-stories">
        {storyGaps.map(({ st, g }) => {
          const text = `${st.title}\n\nSituation: ${st.situation ?? ''}\nTask: ${st.task ?? ''}\nAction: ${st.action ?? ''}\nResult: ${st.result ?? ''}`;
          return (
            <article class={`mt-story${g ? ' gap' : ''}`}>
              <div class="mt-story-top">
                <span class={`mt-pill ${g ? 'warn' : 'ok'}`}>{g ? `${g} ${g === 1 ? 'praznina' : 'praznine'}` : 'Spremna'}</span>
                <span class="mt-tags">{[...tagList(st.tags), st.source === 'agent' ? 'Claude' : ''].filter(Boolean).join(' · ')}</span>
              </div>
              <h3>{st.title}</h3>
              <div class="mt-result"><span class="k">Rezultat</span>{st.result ?? <span class="faint">—</span>}</div>
              <details class="mt-star">
                <summary>Cela priča (S · T · A · R)</summary>
                <div class="star">
                  {(['situation', 'task', 'action', 'result'] as const).map((k, i) => (
                    <div><div class="k">{'STAR'[i]} · {['Situacija', 'Zadatak', 'Akcija', 'Rezultat'][i]}</div><div class="v">{st[k] ?? <span class="faint">—</span>}</div></div>
                  ))}
                </div>
              </details>
              <div class="mt-acts">
                <button type="button" class="btn btn-line btn-sm" data-copy-text={text}>Kopiraj</button>
                <a href={`/materials?tab=stories&edit=${st.id}#storyForm`} class="btn btn-line btn-sm">{g ? 'Popuni' : 'Izmeni'}</a>
                <form method="post" action={`/materials/stories/${st.id}/delete`} data-full><button class="btn btn-line btn-sm ex-purge" type="submit" data-confirm="Obriši priču?">Obriši</button></form>
              </div>
            </article>
          );
        })}
      </div>
      {(editingSt || isNew) && (
        <div class="panel mt-form" id="storyForm">
          <div class="panel-head"><h3>{editingSt ? (editingSt.status === 'draft' ? 'Sredi belešku u STAR' : 'Izmeni priču') : 'Nova STAR priča'}</h3></div>
          <form method="post" action={editingSt ? `/materials/stories/${editingSt.id}` : '/materials/stories'}>
            <div class="form-grid">
              <div class="field"><label>Naslov *</label><input name="title" required placeholder="npr. Go-live pod pritiskom za US lanac" value={editingSt?.title ?? ''} /></div>
              <div class="field"><label>Tagovi (zarezom)</label><input name="tags" placeholder="liderstvo, konflikt, isporuka" value={editingSt?.tags ?? ''} /></div>
            </div>
            <div class="form-grid">
              <div class="field"><label>S – Situacija</label><textarea name="situation" rows={3}>{editingSt?.situation ?? ''}</textarea></div>
              <div class="field"><label>T – Zadatak</label><textarea name="task" rows={3}>{editingSt?.task ?? ''}</textarea></div>
            </div>
            <div class="form-grid">
              <div class="field"><label>A – Akcija</label><textarea name="action" rows={5}>{editingSt?.action ?? ''}</textarea></div>
              <div class="field"><label>R – Rezultat</label><textarea name="result" rows={5}>{editingSt?.result ?? ''}</textarea></div>
            </div>
            {editingSt?.raw && <div class="field"><label>Transkript glasovne beleške</label><textarea name="raw" rows={4}>{editingSt.raw}</textarea></div>}
            <div class="form-actions">
              <a href="/materials?tab=stories" class="btn btn-line btn-sm">Otkaži</a>
              <button type="submit" class="btn btn-go btn-sm">Sačuvaj</button>
            </div>
          </form>
        </div>
      )}
    </>
  );

  // ---------------- Odgovori
  const editingAns = tab === 'answers' && edit ? answers.find((x) => x.id === edit) ?? (await db.prepare('SELECT * FROM answers WHERE id = ?').bind(edit).first<AnswerRow>()) : null;
  const showAnsForm = !!editingAns || (tab === 'answers' && isNew);
  const bodyAnswers = (
    <>
      <div class="mt-sec-h">
        <h2>Biblioteka odgovora</h2>
        <form method="get" action="/materials" class="mt-find" role="search">
          <input type="hidden" name="tab" value="answers" />
          <input type="search" name="q" value={search} placeholder="Nađi odgovor, npr. remote, plata, conflict…" autocomplete="off" />
          {search && <a href="/materials?tab=answers" class="faint" style="font-size:.8rem">očisti</a>}
        </form>
        <span style="margin-left:auto;display:flex;gap:8px"><AskClaude prompt={PROMPTS.answersImport()} label="Uvezi iz paketa" /><a href="/materials?tab=answers&new=1#ansForm" class="btn btn-go btn-sm">+ Novi odgovor</a></span>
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
            <div class="ans-cat-h"><span class={`ans-dot c-${g.k}`}></span>{g.label}<span class="faint">{g.items.length}</span></div>
            {g.items.map((a) => (
              <details class={`ans-card c-${g.k}`} open={!!search}>
                <summary><span class="q">{a.question}</span><span class="meta">{[a.company, ...tagList(a.tags)].filter(Boolean).join(' · ')}</span></summary>
                <div class="prewrap ans-text">{a.answer}</div>
                <div class="mat-actions">
                  <button type="button" class="btn btn-go btn-sm" data-copy-text={a.answer}>Kopiraj</button>
                  {a.job_id && <a href={`/jobs/${a.job_id}`} class="btn btn-line btn-sm">Oglas</a>}
                  <a href={`/materials?tab=answers&edit=${a.id}#ansForm`} class="btn btn-line btn-sm">Izmeni</a>
                  <form method="post" action={`/materials/answers/${a.id}/delete`} data-full><button class="btn btn-line btn-sm" type="submit" data-confirm="Obriši odgovor?">Obriši</button></form>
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
      <Topbar crumb={<><a href="/profile">Ja</a> / <b>CV i materijali</b></>} />
      <style>{raw(CV_DESIGN_CSS.replace(/\.sheet/g, '.mt-paper-in'))}</style>
      <div class="content dz mt">
        {ok && OK[ok] && <Flash kind={ok === 'big' ? 'warn' : 'ok'}>{OK[ok]}</Flash>}
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Ja · CV i materijali</div>
            <h1>Tvoj materijal za prijave</h1>
            <p class="dz-lede">{lede}</p>
          </div>
        </header>
        {next && (
          <section class={`dz-next mt-next k-${next.kind}`}>
            <div class="dz-next-l">
              <span class="dz-next-k">Prvo ovo · {next.k}</span>
              <div class="dz-next-t">{next.title}</div>
              <div class="dz-next-s">{next.sub}</div>
            </div>
            <div class="dz-next-a">{next.ask ? <AskClaude prompt={next.ask} label={next.cta} /> : <a href={next.href} class="btn btn-go">{next.cta} →</a>}</div>
          </section>
        )}
        <nav class="mt-tiles" aria-label="Delovi">
          {tiles.map((t) => (
            <a href={`/materials?tab=${t.k}`} class={`mt-tile t-${t.k}${tab === t.k ? ' on' : ''}`} aria-current={tab === t.k ? 'page' : undefined}>
              <span class="mt-ic"><Ico k={t.k} /></span>
              <span class="mt-tile-b"><span class="mt-tile-t">{t.title}</span><b>{t.big}</b><span class="mt-tile-s">{t.sub}</span></span>
            </a>
          ))}
        </nav>
        <section class="mt-body">{tab === 'cv' ? bodyCv : tab === 'stories' ? bodyStories : bodyAnswers}</section>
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
