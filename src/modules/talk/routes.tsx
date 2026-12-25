// Talk track (Ja → Talk track, 25.12.2026): sve za razgovor na jednom mestu, samo u buletima.
// Uvod, karijera po pozicijama, brojke i STAR priče kao Cover Flow (public/coverflow.js). Podaci i pravila: src/lib/talkTrack.ts.
// Ispod stoji „Priče, ceo tekst“: glasovne beleške, puna STAR verzija i izmena (ranije u CV i materijali).
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout } from '../../views/layout';
import { Flash, InkNote } from '../../views/helpers';
import { Icon, Mi, ToneDot } from '../../views/icon';
import { AskClaude, PROMPTS } from '../../lib/claude';
import { TalkButton } from '../profile/form';
import { loadTalk, talkView, type StarKey, type TalkView } from '../../lib/talkTrack';
import { toLatin } from '../../lib/latin';

type Vars = { user: SessionUser | null };
export const talkRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

interface StoryRow { id: number; title: string; tags: string | null; situation: string | null; task: string | null; action: string | null; result: string | null; source: string; raw: string | null; status: 'draft' | 'final'; updated_at: string }
const s = (v: unknown) => { const t = String(v ?? '').trim(); return t ? t : null; };
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Bulet: [praznina] je podvučena, da se odmah vidi šta fali. */
const B = ({ t }: { t: string }) => raw(esc(t).replace(/\[([^\]]{3,})\]/g, '<mark class="gap">$1</mark>'));
const gapsOf = (r: StoryRow) => ([r.situation, r.task, r.action, r.result].join(' ').match(/\[[^\]]{3,}\]/g) ?? []).length;
const plural = (n: number, a: string, b: string, c: string) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? a : d >= 2 && d <= 4 && (h < 12 || h > 14) ? b : c; };

const OK: Record<string, string> = {
  story: 'Priča je sačuvana.', storydel: 'Priča je obrisana.', dict: 'Priča je sačuvana i čeka da je AI sredi u STAR i bulete.', talk: 'Talk track je sačuvan.',
};
const STAR: [StarKey, string][] = [['s', 'Situation'], ['t', 'Task'], ['a', 'Action'], ['r', 'Result']];

function CoverFlow({ list }: { list: TalkView['stories'] }) {
  return (
    <section class="cf" data-cf tabindex={0} role="group" aria-roledescription="karusel" aria-label="STAR priče">
      <div class="cf-s">
        {list.map((x, i) => (
          <article class={`cf-c${i === 0 ? ' on' : ''}`} data-cf-c aria-label={`${i + 1} od ${list.length}: ${x.title}`}>
            <header><h3>{x.title}</h3>{x.big && <b>{x.big}</b>}</header>
            <dl>
              {STAR.filter(([k]) => x.b[k].length).map(([k, name]) => (
                <div><dt title={name}>{k.toUpperCase()}</dt><dd><ul>{x.b[k].map((t) => <li><B t={t} /></li>)}</ul></dd></div>
              ))}
            </dl>
            <footer>{x.gaps > 0 && <span class="cf-g"><ToneDot t="warn" />{x.gaps === 1 ? 'Fali 1 podatak' : `Fali ${x.gaps} ${plural(x.gaps, 'podatak', 'podatka', 'podataka')}`}</span>}<a href={`#prica-${x.id}`} data-cf-full={String(x.id)}>Ceo tekst</a></footer>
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

talkRoutes.get('/talk', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const edit = Number(c.req.query('edit') || 0), isNew = c.req.query('new') === '1', ok = c.req.query('ok');
  const [src, all] = await Promise.all([loadTalk(db), db.prepare('SELECT * FROM stories ORDER BY id').all<StoryRow>()]);
  const rows = all.results ?? [], finals = rows.filter((r) => r.status !== 'draft'), drafts = rows.filter((r) => r.status === 'draft');
  const v = talkView(src.md, src.profile, src.cv, src.stories);
  const missing = v.stories.filter((x) => !x.own).length;
  const ai = await db.prepare("SELECT value FROM app_settings WHERE key = 'ai_app'").first<{ value: string }>();
  const editing = rows.find((r) => r.id === edit);
  return c.html(
    <Layout title="Talk track" active="talk" user={user}>
      <div class="content tt" data-talk-root data-ai={/chatgpt/i.test(ai?.value ?? '') ? 'chatgpt' : 'claude'}>
        <h1 class="vh">Talk track</h1>
        {ok && OK[ok] && <Flash>{OK[ok]}</Flash>}
        {(!v.written || missing > 0) && (v.stories.length > 0 || v.roles.length > 0) && (
          <InkNote title={v.written ? `${missing} ${plural(missing, 'priča nema', 'priče nemaju', 'priča nema')} svoje bulete` : 'Ovo je skraćeno iz tvog CV-a i priča'} sub="Tvoj AI može da napiše prave kratke bulete. Ništa ne kucaš, samo pritisneš Enter.">
            <AskClaude prompt={PROMPTS.talkTrack()} label="Napravi bulete" />
          </InkNote>
        )}

        {v.stories.length > 0 ? <CoverFlow list={v.stories} /> : <div class="panel faint">Još nema STAR priča. Ispričaj jednu ispod, a AI je sredi u bulete.</div>}

        <div class="tt-g">
          {v.numbers.length > 0 && (
            <section class="tus tt-num" aria-label="Brojke">
              <div class="ch"><h2>Brojke</h2><TalkButton section="talk:Brojke" label="Brojke" /></div>
              <ul>{v.numbers.map((x) => <li><b>{x.n}</b><span><B t={x.l} /></span></li>)}</ul>
            </section>
          )}
          <section class="panel tt-intro">
            <div class="ch"><h2>Uvod</h2><TalkButton section="talk:Uvod" label="Uvod" /></div>
            <p class="faint">Tell me about yourself</p>
            {v.intro.length ? <ul class="tt-b">{v.intro.map((t) => <li><B t={t} /></li>)}</ul> : <p class="faint">Popuni „Ukratko“ u profilu ili pritisni „Pričaj“.</p>}
          </section>
        </div>

        <section class="panel tt-car">
          <div class="ch"><h2>Karijera</h2><TalkButton section="talk:Karijera" label="Karijera" /></div>
          {v.roles.length === 0 && <p class="faint">Nisam našao pozicije u CV-u. Dodaj CV ili pritisni „Pričaj“.</p>}
          <ol>
            {v.roles.map((r, i) => (
              <li>
                <span class="tt-p">{r.period}</span>
                <div><h3>{r.title}</h3>{r.company && r.company !== v.roles[i - 1]?.company && <span class="faint" data-pii>{r.company}</span>}<ul class="tt-b">{r.wins.map((t) => <li><B t={t} /></li>)}</ul></div>
              </li>
            ))}
          </ol>
        </section>

        <section class="panel" id="snimi">
          <div class="ch"><h2>Ispričaj novu priču</h2></div>
          <form method="post" action="/materials/stories/dictate" class="tt-rec" data-full>
            <textarea name="raw" rows={4} required data-govor-big placeholder="Pritisni mikrofon i pričaj kao na intervjuu: šta se desilo, šta si ti uradio, kako se završilo i koliko."></textarea>
            <div class="form-actions"><button type="submit" class="btn btn-go btn-sm">Sačuvaj priču</button></div>
          </form>
          {drafts.length > 0 && (
            <div class="voice-drafts">
              <div class="ch"><h3>Čeka da postane STAR, {drafts.length}</h3><AskClaude prompt={PROMPTS.storyDrafts()} label="Sredi sad" /></div>
              {drafts.map((d) => (
                <div class="voice-draft">
                  <div class="mat-top"><div class="mat-title">{d.title}</div>
                    <div class="mat-actions"><a href={`/talk?edit=${d.id}#storyForm`} class="btn btn-line btn-sm">Uredi</a><form method="post" action={`/materials/stories/${d.id}/delete`} data-full><button class="btn btn-line btn-sm" type="submit" data-confirm="Obriši?"><Mi n="obrisi" />Obriši</button></form></div>
                  </div>
                  <div class="voice-raw">{d.raw}</div>
                </div>
              ))}
            </div>
          )}
        </section>

        <details class="panel tt-all" id="price" open={!!editing || isNew}>
          <summary class="fold">Priče, ceo tekst ({finals.length})</summary>
          <div class="mt-acts" style="margin:12px 0"><a href="/talk?new=1#storyForm" class="btn btn-line btn-sm">Nova priča ručno</a><AskClaude prompt={PROMPTS.stories()} label="Predloži priče iz profila" /></div>
          {finals.map((st) => {
            const g = gapsOf(st);
            return (
              <article class="tt-full" id={`prica-${st.id}`}>
                <div class="ch"><h3>{st.title}</h3>{g > 0 && <span class="tag"><ToneDot t="warn" />{g} {plural(g, 'praznina', 'praznine', 'praznina')}</span>}</div>
                <div class="star">{(['situation', 'task', 'action', 'result'] as const).map((k, i) => <div><div class="k">{['Situacija', 'Zadatak', 'Akcija', 'Rezultat'][i]}</div><div class="v">{st[k] ? <B t={st[k]!} /> : <span class="faint">—</span>}</div></div>)}</div>
                <div class="mt-acts">
                  <a href={`/talk?edit=${st.id}#storyForm`} class="btn btn-line btn-sm">{g ? 'Popuni' : 'Izmeni'}</a>
                  <button type="button" class="btn btn-line btn-sm" data-copy-text={`${st.title}\n\nSituation: ${st.situation ?? ''}\nTask: ${st.task ?? ''}\nAction: ${st.action ?? ''}\nResult: ${st.result ?? ''}`}><Mi n="kopiraj" />Kopiraj</button>
                  <form method="post" action={`/materials/stories/${st.id}/delete`} data-full><button class="btn btn-line btn-sm" type="submit" data-confirm="Obriši priču?"><Mi n="obrisi" />Obriši</button></form>
                </div>
              </article>
            );
          })}
        </details>
        {(editing || isNew) && (
          <div class="panel mt-form" id="storyForm">
            <div class="panel-head"><h3>{editing ? (editing.status === 'draft' ? 'Sredi belešku u STAR' : 'Izmeni priču') : 'Nova STAR priča'}</h3></div>
            <form method="post" action={editing ? `/materials/stories/${editing.id}` : '/materials/stories'}>
              <div class="form-grid">
                <div class="field"><label>Naslov *</label><input name="title" required placeholder="npr. Go-live pod pritiskom za US lanac" value={editing?.title ?? ''} /></div>
                <div class="field"><label>Tagovi (zarezom)</label><input name="tags" placeholder="liderstvo, konflikt, isporuka" value={editing?.tags ?? ''} /></div>
              </div>
              <div class="form-grid">
                <div class="field"><label>S, situacija</label><textarea name="situation" rows={3}>{editing?.situation ?? ''}</textarea></div>
                <div class="field"><label>T, zadatak</label><textarea name="task" rows={3}>{editing?.task ?? ''}</textarea></div>
              </div>
              <div class="form-grid">
                <div class="field"><label>A, akcija</label><textarea name="action" rows={5}>{editing?.action ?? ''}</textarea></div>
                <div class="field"><label>R, rezultat</label><textarea name="result" rows={5}>{editing?.result ?? ''}</textarea></div>
              </div>
              {editing?.raw && <div class="field"><label>Šta si ispričao</label><textarea name="raw" rows={4}>{editing.raw}</textarea></div>}
              <div class="form-actions"><a href="/talk" class="btn btn-line btn-sm">Otkaži</a><button type="submit" class="btn btn-go btn-sm">Sačuvaj</button></div>
            </form>
          </div>
        )}
      </div>
      <script src="/coverflow.js" defer></script>
      <script src="/talk.js" defer></script>
    </Layout>,
  );
});

// ------------------------------------------------------------------ priče (adrese su ostale iste)

async function saveStory(c: any, id: number | null) {
  const b = await c.req.parseBody();
  const title = s(b.title);
  if (!title) return c.redirect('/talk');
  const star = [s(b.situation), s(b.task), s(b.action), s(b.result)];
  const status = star.some(Boolean) || !s(b.raw) ? 'final' : 'draft';
  const vals = [title, s(b.tags), ...star, s(b.raw), status];
  if (id) await c.env.DB.prepare(`UPDATE stories SET title=?, tags=?, situation=?, task=?, action=?, result=?, raw=?, status=?, updated_at=datetime('now') WHERE id=?`).bind(...vals, id).run();
  else await c.env.DB.prepare('INSERT INTO stories (title, tags, situation, task, action, result, raw, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(...vals).run();
  return c.redirect('/talk?ok=story');
}
talkRoutes.post('/materials/stories/dictate', async (c) => {
  const text = s((await c.req.parseBody()).raw);
  if (!text) return c.redirect('/talk#snimi');
  const now = new Intl.DateTimeFormat('sr-RS', { timeZone: 'Europe/Belgrade', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date());
  await c.env.DB.prepare("INSERT INTO stories (title, raw, status) VALUES (?, ?, 'draft')").bind(`Glasovna beleška ${now}`, text).run();
  return c.redirect('/talk?ok=dict#snimi');
});
talkRoutes.post('/materials/stories', (c) => saveStory(c, null));
talkRoutes.post('/materials/stories/:id', (c) => saveStory(c, Number(c.req.param('id'))));
talkRoutes.post('/materials/stories/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM stories WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/talk?ok=storydel');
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
