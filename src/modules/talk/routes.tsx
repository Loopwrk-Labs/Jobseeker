// Talk track (Ja → Talk track): sve za razgovor na jednom mestu, samo u buletima.
// Red (26.12.2026): Uvod, Karijera, Brojke, STAR priče kao Cover Flow (public/coverflow.js). Podaci i pravila: src/lib/talkTrack.ts.
// Svaki deo se menja na licu mesta (olovčica), ceo tekst priče je u pop-upu, a crveno dugme snima bilo šta:
// AI rasporedi snimak i pošalje predloge, koji se ovde potvrđuju. Ponašanje strane: public/talktrack.js.
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout } from '../../views/layout';
import { InkNote } from '../../views/helpers';
import { Icon, Mi, ToneDot } from '../../views/icon';
import { AskClaude, PROMPTS } from '../../lib/claude';
import { renderMarkdown } from '../../lib/markdown';
import { NEW_STORY, TALK_PART, acceptProposal, diffLines, loadProposals, loadTalk, partLines, rejectProposal, saveTalkPart, storyFields, talkView, waitingNotes, type Note, type Proposal, type StarKey, type StoryText, type TalkView } from '../../lib/talkTrack';
import { toLatin } from '../../lib/latin';

type Vars = { user: SessionUser | null };
export const talkRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** [praznina] je podvučena, da se odmah vidi šta fali. */
const gaps = (html: string) => html.replace(/\[([^\]<>]{3,})\]/g, '<mark class="gap">[$1]</mark>');
const B = ({ t }: { t: string }) => raw(gaps(esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<i>$2</i>')));
const Rich = ({ t }: { t: string | null }) => raw(t ? gaps(renderMarkdown(t, { breaks: true })) : '');
const plural = (n: number, a: string, b: string, c: string) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? a : d >= 2 && d <= 4 && (h < 12 || h > 14) ? b : c; };

const STAR: [StarKey, string, 'situation' | 'task' | 'action' | 'result'][] = [['s', 'Situation', 'situation'], ['t', 'Task', 'task'], ['a', 'Action', 'action'], ['r', 'Result', 'result']];

/** U pop-upu nema data-tip: oblačić bi ostao iza prozora, pa tamo stoji title. */
const Pen = ({ what, tip }: { what: string; tip?: boolean }) => <button type="button" class="tt-pen" data-edit aria-label={`Izmeni: ${what}`} data-tip={tip ? 'Izmeni' : undefined} title={tip ? undefined : 'Izmeni'}><Icon n="olovka" /></button>;
const Bullets = ({ list, cls = 'tt-b' }: { list: string[]; cls?: string }) => <ul class={cls}>{list.map((t) => <li><B t={t} /></li>)}</ul>;

function CoverFlow({ list }: { list: TalkView['stories'] }) {
  return (
    <section class="cf" data-cf tabindex={0} role="group" aria-roledescription="karusel" aria-label="STAR priče">
      <div class="cf-s">
        {list.map((x, i) => (
          <article class={`cf-c${i === 0 ? ' on' : ''}`} data-cf-c data-prica={String(x.id)} aria-label={`${i + 1} od ${list.length}: ${x.title}`}>
            <header><h3>{x.title}</h3>{x.big && <b>{x.big}</b>}</header>
            <dl>
              {STAR.filter(([k]) => x.b[k].length).map(([k, name]) => (
                <div><dt title={name}>{k.toUpperCase()}</dt><dd><Bullets list={x.b[k]} cls="" /></dd></div>
              ))}
            </dl>
            <footer>{x.gaps > 0 && <span class="cf-g"><ToneDot t="warn" />{x.gaps === 1 ? 'Fali 1 podatak' : `Fali ${x.gaps} ${plural(x.gaps, 'podatak', 'podatka', 'podataka')}`}</span>}<button type="button" data-open-prica={String(x.id)}>Cela priča</button></footer>
          </article>
        ))}
      </div>
      {list.length > 1 && (
        <nav class="cf-n" aria-label="Izbor priče">
          <button type="button" class="rnd" data-cf-go="-1" aria-label="Prethodna priča"><Icon n="levo" /></button>
          <div class="cf-d">{list.map((x, i) => <button type="button" data-cf-i={String(i)} class={i === 0 ? 'on' : ''} data-tip={x.title} aria-label={x.title}>{x.big ?? i + 1}</button>)}</div>
          <button type="button" class="rnd" data-cf-go="1" aria-label="Sledeća priča"><Icon n="des" /></button>
        </nav>
      )}
    </section>
  );
}

/** Sadržaj pop-upa: ceo tekst priče. Isti oblik služi i za izmenu, samo se polja otključaju. */
function StorySheet({ st, v }: { st?: StoryText; v?: TalkView['stories'][number] }) {
  return (
    <article class="st" data-st={st ? String(st.id) : 'nova'} data-own={v?.own ? '1' : undefined}>
      <header>
        <h2 data-f="title" data-ph="Naslov priče">{st?.title ?? ''}</h2>
        {v?.big && <b class="st-n">{v.big}</b>}
        <div class="st-a">
          {st && <button type="button" class="tt-pen" data-copy-text={[st.title, ...STAR.map(([, n, k]) => `${n}: ${(st[k] ?? '').replace(/\*\*/g, '')}`)].join('\n\n')} aria-label="Kopiraj" title="Kopiraj"><Mi n="kopiraj" /></button>}
          {st && <Pen what={st.title} />}
          <button type="button" class="tt-pen" data-close aria-label="Zatvori"><Icon n="x" /></button>
        </div>
      </header>
      <div class="st-b">
        {STAR.map(([k, name, col]) => (
          <section>
            <span class="st-k" title={name}>{k.toUpperCase()}</span>
            <div>
              <div class="st-t" data-f={col} data-ph={name}><Rich t={st?.[col] ?? null} /></div>
              <div class="st-l"><small>Na kartici</small><div data-l={k} data-ph="Kratki buleti"><Bullets list={v?.b[k] ?? []} /></div></div>
            </div>
          </section>
        ))}
      </div>
    </article>
  );
}

/** Predlozi AI-ja: šta je novo, šta nestaje, i jedan klik za svaki. */
function Proposals({ list, v, stories }: { list: Proposal[]; v: TalkView; stories: StoryText[] }) {
  return (
    <section class="panel tt-pr" data-predlozi={String(list.length)}>
      <div class="ch"><h2>AI predlaže</h2>{list.length > 1 && <button type="button" class="btn btn-go btn-sm" data-pr-all>Prihvati sve ({list.length})</button>}</div>
      {list.map((p) => {
        const id = Number(/(\d+)/.exec(p.part)?.[1] ?? 0), fresh = NEW_STORY.test(p.part);
        const name = fresh ? `Nova priča: ${p.story?.title ?? ''}` : id ? stories.find((x) => x.id === id)?.title ?? p.part : p.part;
        const d = diffLines(fresh ? [] : partLines(v, p.part), p.body);
        return (
          <article data-pr={String(p.id)} data-pr-novi={fresh ? '1' : undefined}>
            <h3>{name}</h3>
            <ul class="tt-b">{d.map((x) => <li class={x.k === 'same' ? 'is-same' : x.k === 'gone' ? 'is-gone' : 'is-new'}>{x.k === 'gone' ? <s><B t={x.t} /></s> : <B t={x.t} />}</li>)}</ul>
            {p.story && <details><summary>{fresh ? 'Ceo tekst' : 'Menja se i ceo tekst'}</summary>{STAR.filter(([, , k]) => p.story![k]).map(([l, , k]) => <p><b>{l.toUpperCase()}</b> <B t={p.story![k]!} /></p>)}</details>}
            <div class="tt-pr-a"><button type="button" class="btn btn-go btn-sm" data-pr-da>Prihvati</button><button type="button" class="btn btn-line btn-sm" data-pr-ne>Odbaci</button></div>
          </article>
        );
      })}
    </section>
  );
}

talkRoutes.get('/talk', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const [src, notes, proposals, ai] = await Promise.all([
    loadTalk(db), waitingNotes(db), loadProposals(db),
    db.prepare("SELECT value FROM app_settings WHERE key = 'ai_app'").first<{ value: string }>(),
  ]);
  const v = talkView(src.md, src.profile, src.cv, src.stories);
  const missing = v.stories.filter((x) => !x.own).length;
  return c.html(
    <Layout title="Talk track" active="talk" user={user}>
      <div class="content tt" data-tt data-ai={/chatgpt/i.test(ai?.value ?? '') ? 'chatgpt' : 'claude'} data-msg={PROMPTS.talkNotes()}>
        <h1 class="vh">Talk track</h1>
        <div class="tt-live" data-tt-live data-at={src.at ?? ''}>
          {proposals.length > 0 && <Proposals list={proposals} v={v} stories={src.stories} />}
          {notes.length > 0 && <Waiting notes={notes} />}
          {(!v.written || missing > 0) && (v.stories.length > 0 || v.roles.length > 0) && (
            <InkNote title={v.written ? `${missing} ${plural(missing, 'priča nema', 'priče nemaju', 'priča nema')} svoje bulete` : 'Ovo je skraćeno iz tvog CV-a i priča'} sub="Tvoj AI može da napiše prave kratke bulete. Ništa ne kucaš, samo pritisneš Enter.">
              <AskClaude prompt={PROMPTS.talkTrack()} label="Napravi bulete" />
            </InkNote>
          )}

          <section class="panel tt-intro" data-part="Uvod">
            <div class="ch"><h2>Uvod</h2><Pen what="Uvod" tip /></div>
            <div data-e="list" data-ph="Tell me about yourself: 3–4 kratka buleta"><Bullets list={v.intro} /></div>
          </section>

          <section class="panel tt-car" data-part="Karijera">
            <div class="ch"><h2>Karijera</h2><Pen what="Karijera" tip /></div>
            <ol data-e="roles">
              {v.roles.map((r, i) => (
                <li>
                  <span class="tt-p" data-r="period" data-ph="Od – Do">{r.period}</span>
                  <div><h3 data-r="title" data-ph="Pozicija">{r.title}</h3><span class={`faint tt-co${!r.company || r.company === v.roles[i - 1]?.company ? ' rep' : ''}`} data-r="company" data-ph="Firma" data-pii>{r.company}</span><div data-r="wins" data-ph="Najviše 3 rezultata"><Bullets list={r.wins} /></div></div>
                </li>
              ))}
            </ol>
            {v.roles.length === 0 && <p class="faint">Nisam našao pozicije u CV-u. Dodaj ih olovčicom ili ih ispričaj.</p>}
          </section>

          <section class="tus tt-num" aria-label="Brojke" data-part="Brojke">
            <div class="ch"><h2>Brojke</h2><Pen what="Brojke" tip /></div>
            <ul data-e="numbers">{v.numbers.map((x) => <li><b data-n data-ph="50%">{x.n}</b><span data-l data-ph="Šta znači"><B t={x.l} /></span></li>)}</ul>
          </section>

          <section class="tt-star">
            <div class="ch"><h2>STAR priče</h2><button type="button" class="tt-pen" data-new-prica aria-label="Nova priča" data-tip="Nova priča"><Icon n="plus" /></button></div>
            {v.stories.length > 0 ? <CoverFlow list={v.stories} /> : <div class="panel tt-none"><p class="faint">Još nema priča. Pritisni crveno dugme i ispričaj jednu, ili neka AI predloži iz profila.</p><AskClaude prompt={PROMPTS.stories()} label="Predloži priče" /></div>}
          </section>
          {src.stories.map((st) => <template data-prica-tpl={String(st.id)}><StorySheet st={st} v={v.stories.find((x) => x.id === st.id)} /></template>)}
          <template data-prica-tpl="nova"><StorySheet /></template>
        </div>

        <button type="button" class="rec-b" data-rec aria-label="Snimi" data-tip="Ispričaj bilo šta, AI ga stavi gde treba"><i></i></button>
        <dialog class="tt-dlg" data-dlg="prica" tabindex={-1} aria-label="Cela priča"></dialog>
        <dialog class="tt-dlg rec-d" data-dlg="snimi" tabindex={-1} aria-label="Snimanje">
          <button type="button" class="tt-pen" data-close aria-label="Zatvori"><Icon n="x" /></button>
          <div class="rec-1">
            <button type="button" class="rec-go" data-rec-go aria-label="Snimaj"><i></i></button>
            <p class="rec-s" data-rec-s aria-live="polite">Pritisni i pričaj</p>
            <p class="faint">Uvod, karijera, brojke ili priča. AI sam nađe gde šta ide.</p>
            <button type="button" class="rec-l" data-rec-l aria-label="Jezik na kom pričaš">SR</button>
          </div>
          <div class="rec-2">
            <h2>Šta si rekao</h2>
            <textarea data-no-mic rows={7} data-rec-t aria-label="Tekst snimka"></textarea>
            <div class="form-actions"><button type="button" class="btn btn-line btn-sm" data-rec-more>Snimi još</button><button type="button" class="btn btn-go btn-sm" data-rec-send>Rasporedi</button></div>
          </div>
          <div class="rec-3">
            <h2 data-rec-h>Pritisni Enter u svom AI-ju</h2>
            <p class="faint" data-rec-p>Otvorio se u novom tabu sa spremnom porukom. Kad završi, predlozi se pojave na ovoj strani. Snimak je već sačuvan.</p>
            <div class="form-actions"><a class="btn btn-line btn-sm" data-rec-again target="_blank" rel="noopener">Otvori ponovo</a><button type="button" class="btn btn-go btn-sm" data-close>U redu</button></div>
          </div>
        </dialog>
      </div>
      <script src="/coverflow.js" defer></script>
      <script src="/profile-edit.js" defer></script>
      <script src="/talktrack.js" defer></script>
    </Layout>,
  );
});

function Waiting({ notes }: { notes: Note[] }) {
  return (
    <details class="panel tt-wait">
      <summary><ToneDot t="wait" /><span>{notes.length} {plural(notes.length, 'snimak čeka', 'snimka čekaju', 'snimaka čeka')} da ga AI rasporedi</span></summary>
      <AskClaude prompt={PROMPTS.talkNotes()} label="Rasporedi" />
      {notes.map((n) => <div class="voice-draft"><div class="voice-raw">{n.raw}</div><button type="button" class="btn btn-line btn-sm" data-note-x={String(n.id)} data-confirm="Obriši snimak?"><Mi n="obrisi" />Obriši</button></div>)}
    </details>
  );
}

// ------------------------------------------------------------------ izmene (šalje ih public/talktrack.js, odgovor je JSON)

const body = async (c: any): Promise<Record<string, any>> => { try { const j = await c.req.json(); return j && typeof j === 'object' ? j : {}; } catch { return {}; } };

/** Jedan deo: Uvod, Karijera ili Brojke. */
talkRoutes.post('/talk/deo', async (c) => {
  const b = await body(c), part = String(b.part ?? '');
  if (!TALK_PART.test(part) || /^pri/i.test(part)) return c.json({ error: 'Nepoznat deo.' }, 400);
  if (!(await saveTalkPart(c.env.DB, part, String(b.body ?? '').slice(0, 8000)))) return c.json({ error: 'Nije sačuvano, probaj ponovo.' }, 409);
  return c.json({ ok: true });
});
/** Priča: ceo tekst i, ako su menjani, buleti sa kartice. Bez id pravi novu. */
talkRoutes.post('/talk/prica', async (c) => {
  const b = await body(c), db = c.env.DB, f = storyFields(b);
  if (!f.title) return c.json({ error: 'Priči treba naslov.' }, 400);
  const vals = [f.title, f.situation ?? null, f.task ?? null, f.action ?? null, f.result ?? null];
  let id = Number(b.id) || 0;
  if (id) {
    const r = await db.prepare("UPDATE stories SET title = ?, situation = ?, task = ?, action = ?, result = ?, status = 'final', updated_at = datetime('now') WHERE id = ?").bind(...vals, id).run();
    if (!r.meta.changes) return c.json({ error: 'Ova priča više ne postoji.' }, 404);
  } else id = Number((await db.prepare("INSERT INTO stories (title, situation, task, action, result, status) VALUES (?, ?, ?, ?, ?, 'final')").bind(...vals).run()).meta.last_row_id);
  if (typeof b.bullets === 'string') await saveTalkPart(db, `Priča ${id}`, b.bullets.slice(0, 4000));
  return c.json({ ok: true, id });
});
talkRoutes.post('/talk/prica/:id/obrisi', async (c) => {
  await c.env.DB.prepare('DELETE FROM stories WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.json({ ok: true });
});
/** Snimak se čuva odmah, pre nego što ga AI rasporedi. */
talkRoutes.post('/talk/snimak', async (c) => {
  const text = String((await body(c)).raw ?? '').trim().slice(0, 20000);
  if (text.length < 3) return c.json({ error: 'Snimak je prazan.' }, 400);
  const now = new Intl.DateTimeFormat('sr-RS', { timeZone: 'Europe/Belgrade', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date());
  const r = await c.env.DB.prepare("INSERT INTO stories (title, raw, status) VALUES (?, ?, 'draft')").bind(`Glasovna beleška ${now}`, text).run();
  return c.json({ ok: true, id: r.meta.last_row_id });
});
/** Strana pita dok čeka AI: koji predlozi postoje. */
talkRoutes.get('/talk/predlozi', async (c) => {
  const [list, t] = await Promise.all([loadProposals(c.env.DB), c.env.DB.prepare("SELECT updated_at AS at FROM app_settings WHERE key = 'talk_track'").first<{ at: string }>()]);
  return c.json({ ids: list.map((p) => p.id), at: t?.at ?? '' });
});
talkRoutes.post('/talk/predlog/:id', async (c) => {
  const id = Number(c.req.param('id'));
  if ((await body(c)).da) return c.json(await acceptProposal(c.env.DB, id));
  await rejectProposal(c.env.DB, id);
  return c.json({ ok: true });
});

// ------------------------------------------------------------------ govor → tekst (public/govor.js, mikrofon uz svako polje)
// Samo vlasnik: Whisper na Workers AI (besplatna dnevna kvota). Testerima govor prepoznaje njihov browser.
const VOICE_MAX_BYTES = 12 * 1024 * 1024;
function toB64(buf: ArrayBuffer): string {
  const u = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(bin);
}
talkRoutes.post('/voice/text', async (c) => {
  if (!c.env.AI) return c.json({ error: 'Prepoznavanje govora ovde nije uključeno.' }, 503);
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
    return c.json({ error: 'Prepoznavanje govora nije uspelo. Možda je potrošena dnevna besplatna kvota.' }, 502);
  }
  const text = toLatin(parts.join(' ').trim());
  if (!text) return c.json({ error: 'Nisam čuo govor. Probaj ponovo, bliže mikrofonu.' }, 422);
  return c.json({ ok: true, text });
});
