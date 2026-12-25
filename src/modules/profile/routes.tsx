import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Icon, Mi } from '../../views/icon';
import { Flash, fmtDateTime, InkNote } from '../../views/helpers';
import { renderMarkdown } from '../../lib/markdown';
import { getSetting, setSetting } from '../settings/service';
import { invalidateGaps, getFacts, saveFacts } from '../../lib/gapsStore';
import { parseProfile } from '../../lib/profileDoc';
import { FACT_FIELDS, missingFacts, type ProfileFacts } from '../../lib/gaps';
import { modesLabel } from '../../lib/workmode';
import { ProfileForm, TalkButton, readProfileForm, checkProfile } from './form';

type Vars = { user: SessionUser | null };
export const profileRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const SECTIONS = [
  { key: 'profile', title: 'Profil (iz CV-ja)', hint: 'Agent piše cover lettere i CV bulletе samo iz ovoga. Ništa što ovde ne piše ne sme da izmisli.' },
  { key: 'procedure', title: 'Postupak agenta', hint: 'Kako agent popunjava podatke: risks, plata, paketi, Gmail, odbijenice, STAR, provera legitimnosti, faze. Ovde ništa ne izbacuje oglase.' },
] as const;

const PAGES = {
  profile: { path: '/profile', active: 'profile', title: 'Profil', crumb: <><a href="/profile">Ja</a> / <b>Profil</b></>, sub: 'Ko si: iskustvo, rezultati, alati i sertifikati. Agent pre svakog rada čita profil iz baze i iz njega piše prijave.' },
  procedure: { path: '/procedure', active: 'procedure', title: 'Postupak agenta', crumb: <><a href="/agent">Agent</a> / <b>Postupak</b></>, sub: 'Pravila rada agenta. Šta agent traži i šta ulazi u tracker je u Pretrazi po grupama pretrage.' },
} as const;

function settingPage(key: 'profile' | 'procedure') {
  return async (c: any) => {
    const user = c.get('user') as SessionUser;
    const pg = PAGES[key];
    const sec = SECTIONS.find((x) => x.key === key)!;
    const editKey = key === 'profile' ? 'md' : key;
    const editing = c.req.query('edit') === editKey;
    const ok = c.req.query('ok');
    const data = await getSetting(c.env.DB, key);
    return c.html(
      <Layout title={pg.title} active={pg.active} user={user}>
        <Topbar crumb={pg.crumb} />
        <div class="content">
          {ok && <Flash>Sačuvano. Agent koristi novu verziju od sledećeg pokretanja.</Flash>}
          <div class="page-head">
            <div>
              <h1>{pg.title}</h1>
              <div class="sub">{pg.sub}</div>
            </div>
          </div>
          {key === 'procedure' && <a href="/search" class="row pl-link"><span class="ric"><Icon n="traz" /></span><span class="rt"><b>Grupe pretrage</b><span>Šta agent traži i šta ulazi među tvoje oglase piše tamo.</span></span><span class="ric"><Icon n="desno" /></span></a>}
          {key === 'profile' && raw(`<script>if(location.hash==='#procedure')location.replace('/procedure')</script>`)}
          <div class="panel" id={key}>
            <div class="panel-head">
              <h3>{sec.title}</h3>
              <span class="inline-actions">
                {data && <span class="faint">izmenjeno {fmtDateTime(data.updated_at)}</span>}
                {!editing && <a href={`${pg.path}?edit=${editKey}#${key}`} class="btn btn-line btn-sm"><Mi n="izmeni" />Izmeni</a>}
              </span>
            </div>
            <p class="lead">{sec.hint}</p>
            {editing ? (
              <form method="post" action={`/profile/${key}`}>
                <textarea name="value" class="md-edit field">{data?.value ?? ''}</textarea>
                <div class="form-actions">
                  <a href={`${pg.path}#${key}`} class="btn btn-line btn-sm">Otkaži</a>
                  <button type="submit" class="btn btn-solid btn-sm">Sačuvaj</button>
                </div>
              </form>
            ) : data ? (
              <div class="prose" style="padding:0">{raw(renderMarkdown(data.value))}</div>
            ) : (
              <div class="faint">Prazno.</div>
            )}
          </div>
        </div>
      </Layout>,
    );
  };
}

/** Profile as a page about you: hero, result cards, sections as cards. Raw text stays behind "Izmeni". */
function splitSections(md: string) {
  const lines = md.replace(/\r/g, '').split('\n');
  const name = (lines.find((l) => /^#\s/.test(l)) ?? '').replace(/^#\s+/, '').trim();
  const intro: string[] = [];
  const secs: { title: string; body: string }[] = [];
  let cur: { title: string; body: string } | null = null;
  for (const l of lines) {
    if (/^#\s/.test(l)) continue;
    if (/^##\s/.test(l)) { cur = { title: l.replace(/^##\s+/, '').trim(), body: '' }; secs.push(cur); continue; }
    if (cur) cur.body += l + '\n'; else intro.push(l);
  }
  return { name, intro: intro.join('\n').trim(), secs };
}
const bullets = (b: string) => b.split('\n').filter((l) => /^\s*[-*]\s/.test(l) && !/^\s{2,}/.test(l)).map((l) => l.replace(/^\s*[-*]\s+/, '').trim());
const strip = (t: string) => t.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
function bigOf(t: string): string | null {
  const m = t.match(/(\d+\s*%|more than \d+ points|\d+\+?\s*(people|employees|members|apps|teams|years)|0 to \d+\+?)/i);
  if (!m) return null;
  return m[1].replace(/more than (\d+) points/i, '+$1 poena').replace(/0 to (\d+\+?)/i, '0 do $1');
}

profileRoutes.get('/profile', async (c) => {
  const user = c.get('user') as SessionUser;
  if (c.req.query('edit') === 'md') return settingPage('profile')(c);
  if (c.req.query('edit') === 'profile') {
    const [pd, facts, app] = await Promise.all([getSetting(c.env.DB, 'profile'), getFacts(c.env.DB), getSetting(c.env.DB, 'ai_app')]);
    const ai = /chatgpt/i.test(app?.value ?? '') ? 'chatgpt' : 'claude';
    const doc = parseProfile(pd?.value ?? `# ${user.name}\n`);
    // Prefill uslova iz postojećeg profila (jezici, lokacija, godine) ako još nisu upisani.
    const pre: ProfileFacts = { ...facts };
    const lang = doc.other.find((x) => /^(jezici|languages)/i.test(x.title));
    if (!pre.languages && lang) pre.languages = lang.body.replace(/^[-*]\s+/gm, '').replace(/\n+/g, ', ').slice(0, 200);
    if (!pre.years) { const m = (doc.intro + ' ' + doc.fixed.summary.body).match(/(\d{1,2})\+?\s*(godina|years)/i); if (m) pre.years = Number(m[1]); }
    if (!pre.location) { const m = doc.intro.match(/([A-ZČĆŠĐŽ][\wčćšđž]+,\s*[A-ZČĆŠĐŽ][\wčćšđž]+)/); if (m) pre.location = m[1]; }
    return c.html(
      <Layout title="Izmeni profil" active="profile" user={user}>
        <Topbar crumb={<><a href="/profile">Ja</a> / <a href="/profile">Profil</a> / <b>Izmeni</b></>} />
        <div class="content pe-page">
          <div class="page-head"><div><h1>Tvoj profil</h1><div class="sub">Agent piše prijave samo iz ovoga i ništa ne izmišlja. Što je profil potpuniji, to su bolji oglasi i prijave. Polja sa * su obavezna.</div></div></div>
          <ProfileForm doc={doc} facts={pre} ai={ai} />
        </div>
      </Layout>,
    );
  }
  const [data, cv, facts] = await Promise.all([
    getSetting(c.env.DB, 'profile'),
    c.env.DB.prepare('SELECT name, updated_at FROM cv_versions ORDER BY is_default DESC, updated_at DESC LIMIT 1').first<{ name: string; updated_at: string }>(),
    getFacts(c.env.DB),
  ]);
  const aiApp = await c.env.DB.prepare("SELECT value FROM app_settings WHERE key = 'ai_app'").first<{ value: string }>();
  const factGaps = missingFacts(facts);
  const ok = c.req.query('ok');
  const md = data?.value ?? '';
  const { name, intro, secs } = splitSections(md);
  const get = (re: RegExp) => secs.find((x) => re.test(x.title));
  const headline = strip(get(/^headline/i)?.body.trim() ?? '');
  const summary = strip(get(/^summary/i)?.body.trim() ?? '');
  const results = bullets(get(/^results?|rezultat/i)?.body ?? '').map(strip);
  const comps = (get(/competenc|kompeten/i)?.body ?? '').split(/[;\n]/).map((x) => strip(x).replace(/^[-*]\s*/, '').trim()).filter(Boolean);
  const tools = (get(/^tools|alati/i)?.body ?? '').split(/[,\n·]/).map((x) => strip(x).replace(/^(AI|[A-Za-z ]{2,12}):\s*/, '').trim()).filter((x) => x && x.length < 40);
  const shown = /^(headline|summary|results?|rezultat|key competencies|competencies|kompetencije|tools|alati)/i;
  const rest = secs.filter((x) => !shown.test(x.title) && x.body.trim());
  const stale = cv && data && Date.parse(cv.updated_at.replace(' ', 'T') + 'Z') > Date.parse(data.updated_at.replace(' ', 'T') + 'Z');
  return c.html(
    <Layout title="Profil" active="profile" user={user}>
      <Topbar right={<a href="/profile?edit=profile" class="btn btn-go btn-sm"><Mi n="izmeni" />Izmeni profil</a>} />
      {raw(`<script>if(location.hash==='#procedure')location.replace('/procedure')</script>`)}
      <div class="content pf" data-talk-root data-ai={/chatgpt/i.test(aiApp?.value ?? '') ? 'chatgpt' : 'claude'}>
        {ok && <Flash>Sačuvano. Agent koristi novu verziju od sledećeg pokretanja.</Flash>}
        <header class="pf-top">
          <h1 data-pii>{name || user.name}</h1>
          <p>{headline || 'Dodaj naziv pozicije u profil.'}</p>
          <span class="faint" data-pii>{[intro ? strip(intro.split('\n')[0]) : '', data ? `izmenjeno ${fmtDateTime(data.updated_at)}` : ''].filter(Boolean).join(', ')}</span>
        </header>
        {stale && <InkNote title={<>CV „{cv!.name}“ je noviji od profila</>} sub="Agent piše prijave iz profila, a ne iz CV-a. Proveri da li je u profilu sve što je novo u CV-u."><a href="/profile?edit=profile" class="btn">Ažuriraj profil</a></InkNote>}
        {factGaps.length > 0 && <InkNote title="Upiši uslove" sub={`Fali: ${factGaps.map((x) => x.label.toLowerCase()).join(', ')}. Na ovome kandidati najčešće automatski ispadaju, pa ih agent proverava za svaki oglas.`}><a href="/profile?edit=profile#uslovi" class="btn">Upiši uslove</a></InkNote>}
        {results.length > 0 && (
          <section class="pf-results">
            {results.slice(0, 6).map((r) => {
              const big = bigOf(r);
              return <div class="pf-res">{big && <b>{big}</b>}<span>{r}</span></div>;
            })}
          </section>
        )}
        {summary && <div class="panel pf-sum"><div class="ch"><h2>Ukratko</h2><TalkButton section="summary" label="Ukratko o tebi" /></div><p>{summary}</p></div>}
        <div class="pf-grid">
          {rest.map((x) => (
            <div class="panel pf-card">
              <div class="ch"><h2>{x.title}</h2><TalkButton section={`sec:${x.title}`} label={x.title} /></div>
              <div class="prose" style="padding:0">{raw(renderMarkdown(x.body))}</div>
            </div>
          ))}
          {comps.length > 0 && (
            <div class="panel pf-card">
              <div class="ch"><h2>Ključne kompetencije</h2><TalkButton section="competencies" label="Ključne kompetencije" /></div>
              <div class="pf-chips">{comps.map((t) => <span>{t}</span>)}</div>
            </div>
          )}
          {FACT_FIELDS.some((x) => facts[x.key] != null && facts[x.key] !== '') && (
            <div class="panel pf-card" id="uslovi">
              <div class="ch"><h2>Uslovi</h2><TalkButton section="uslovi" label="Uslovi" /></div>
              <dl class="pf-facts"><dt>Način rada</dt><dd>{modesLabel(facts.work_modes)}</dd>{FACT_FIELDS.filter((x) => facts[x.key] != null && facts[x.key] !== '').map((x) => <><dt>{x.label}</dt><dd>{String(facts[x.key])}</dd></>)}</dl>
            </div>
          )}
          {tools.length > 0 && (
            <div class="panel pf-card">
              <div class="ch"><h2>Alati</h2><TalkButton section="tools" label="Alati i veštine" /></div>
              <div class="pf-chips sm">{tools.map((t) => <span>{t}</span>)}</div>
            </div>
          )}
        </div>
        {!md && <div class="panel faint">Profil je prazan. Klikni „Izmeni profil“ ili ga popuni iz CV-a na stranici CV i materijali.</div>}
        <p class="faint" style="font-size:.9rem;margin:0">Agent pre svakog rada čita ovaj profil i iz njega piše cover lettere, odgovore i prilagođene CV-eve. Ništa što ovde ne piše ne sme da izmisli.</p>
      </div>
      <script src="/talk.js" defer></script>
    </Layout>,
  );
});
profileRoutes.get('/procedure', settingPage('procedure'));

// „Pričaj“ (#2): stranica proverava da li je korisnikov AI upisao izmenu u profil.
profileRoutes.get('/profile/updated', async (c) => {
  const r = await c.env.DB.prepare("SELECT MAX(updated_at) AS at FROM app_settings WHERE key IN ('profile', 'profile_facts', 'talk_track')").first<{ at: string | null }>();
  return c.json({ at: r?.at ?? null });
});

profileRoutes.post('/profile/form', async (c) => {
  const user = c.get('user') as SessionUser;
  const b = await c.req.parseBody({ all: true });
  const prev = parseProfile((await getSetting(c.env.DB, 'profile'))?.value ?? '');
  const { doc, facts, md } = readProfileForm(b, prev);
  const { missing, factMissing } = checkProfile(doc, facts);
  if (missing.length || factMissing.length) {
    return c.html(
      <Layout title="Izmeni profil" active="profile" user={user}>
        <Topbar crumb={<><a href="/profile">Ja</a> / <a href="/profile">Profil</a> / <b>Izmeni</b></>} />
        <div class="content pe-page">
          <div class="page-head"><div><h1>Tvoj profil</h1><div class="sub">Agent piše prijave samo iz ovoga i ništa ne izmišlja. Polja sa * su obavezna.</div></div></div>
          <ProfileForm doc={doc} facts={facts} missing={missing} factMissing={factMissing} />
        </div>
      </Layout>,
      422,
    );
  }
  await setSetting(c.env.DB, 'profile', md);
  await saveFacts(c.env.DB, facts);
  return c.redirect('/profile?ok=1');
});

profileRoutes.post('/profile/:key', async (c) => {
  const key = c.req.param('key');
  if (!SECTIONS.some((s) => s.key === key)) return c.text('Nepoznato.', 404);
  const body = await c.req.parseBody();
  await setSetting(c.env.DB, key, String(body.value ?? '').replace(/\r\n/g, '\n'));
  if (key === 'profile') await invalidateGaps(c.env.DB);
  return c.redirect(`${key === 'procedure' ? '/procedure' : '/profile'}?ok=1#${key}`);
});
