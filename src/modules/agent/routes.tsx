import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser, RunRow } from '../../types';
import { ConnectAI, ConnectState, aiStatus } from '../onboarding/connect';
import { TesterNote } from '../users/routes';
import { belgradeDayOf, belgradeDayStartUtc, todayISO, addDaysISO } from '../../lib/format';
import { refererPath } from '../../lib/safe';
import { Layout, Topbar } from '../../views/layout';
import { Flash, fmtDateTime } from '../../views/helpers';
import { renderMarkdown } from '../../lib/markdown';
import { TASKS } from '../../lib/claude';
import { getFire, saveFire, fire, validUrl, type Which } from './fire';
import { safeBack } from '../../lib/safe';
import { Icon, type IconName, Mi, ToneDot } from '../../views/icon';
import { saidWhen } from '../../lib/tz';
import { langOf } from '../../lib/i18n';
import { agentLive, liveText, doneText } from '../../lib/agentLive';

type Vars = { user: SessionUser | null };
export const agentRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

function agoText(at: string): string {
  const t = Date.parse(at.replace(' ', 'T') + (at.includes('Z') ? '' : 'Z'));
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 60) return `pre ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `pre ${h} ${h === 1 ? 'sat' : h < 5 ? 'sata' : 'sati'}`;
  const d = Math.round(h / 24);
  return d === 1 ? 'juče' : `pre ${d} dana`;
}
/** Big-agent schedule in Belgrade time: MacBook on Tue and Thu, cloud on Mon, Wed and Fri. */
const RUNS: Record<string, { where: string; h: number; m: number }> = {
  Mon: { where: 'cloud', h: 7, m: 20 }, Tue: { where: 'MacBook', h: 7, m: 43 }, Wed: { where: 'cloud', h: 7, m: 20 },
  Thu: { where: 'MacBook', h: 7, m: 43 }, Fri: { where: 'cloud', h: 7, m: 20 },
};
export function nextRun(now = new Date()): string {
  for (let i = 0; i < 8; i++) {
    const d = new Date(now.getTime() + i * 864e5);
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(d).map((p) => [p.type, p.value]));
    const run = RUNS[parts.weekday as string];
    if (!run || (i === 0 && Number(parts.hour) * 60 + Number(parts.minute) >= run.h * 60 + run.m)) continue;
    const label = i === 0 ? 'danas' : i === 1 ? 'sutra' : d.toLocaleDateString('sr-Latn-RS', { timeZone: 'Europe/Belgrade', weekday: 'long' });
    return `${label} u ${run.h}:${run.m} (${run.where})`;
  }
  return 'radnim danima ujutru';
}

const RUN_LINKS: [IconName, string, string, string][] = [
  ['mac', 'Veliki agent, MacBook', 'https://claude.ai/scheduled-task/trig_01Qa3VEqC2UANXcwQzdY7Raj', 'Sve, uz browser. Traje 15 do 40 minuta. Radi utorkom i četvrtkom u 7:43.'],
  ['oblak', 'Veliki agent, cloud', 'https://claude.ai/scheduled-task/trig_01B5VJP91dTxhFiQw34G4owj', 'Isti posao bez browsera. Radi ponedeljkom, sredom i petkom u 7:20.'],
  ['mejl', 'Brza Gmail provera', 'https://claude.ai/scheduled-task/trig_01TvCAqHAqRyYPSd6t8gFRtG', 'Statusi, intervjui, kontakti i CV-evi koje si tražio. Par minuta.'],
];
const runIso = (at: string) => at.replace(' ', 'T') + (at.includes('Z') ? '' : 'Z');
const plural = (n: number, one: string, few: string, many: string) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many; };
/** Četiri broja jednog pokretanja (ili zbir). */
const Nums = ({ r }: { r: { added: number; updated: number; drafts: number; closed: number } }) => (
  <div class="nums">
    <div><b>{r.added}</b><span>{plural(r.added, 'nov oglas', 'nova oglasa', 'novih oglasa')}</span></div>
    <div><b>{r.updated}</b><span>{plural(r.updated, 'promena', 'promene', 'promena')}</span></div>
    <div><b>{r.drafts}</b><span>{plural(r.drafts, 'nacrt', 'nacrta', 'nacrta')} u Gmailu</span></div>
    <div><b>{r.closed}</b><span>{plural(r.closed, 'zatvoren', 'zatvorena', 'zatvorenih')}</span></div>
  </div>
);

/** The secret link of this account. While the owner looks at a tester's account it is never put on the page at all. */
export function mcpLinkFor(user: SessionUser, url: string, token: string | null | undefined): { link: string | null; hidden: boolean } {
  return { link: token && !user.imp ? `${new URL(url).origin}/mcp/${token}` : null, hidden: !!token && !!user.imp };
}

export function McpPanel({ link, hidden, tester }: { link: string | null; hidden?: boolean; tester: boolean }) {
  const has = !!link || !!hidden;
  return (
    <div class="panel mcp-panel" id="mcp">
      <div class="panel-head"><h3>Veza za AI (MCP)</h3>{has ? <span class="tag"><Icon n="ok" />link postoji</span> : <span class="tag"><span class="reddot"></span>nije napravljen</span>}</div>
      <p class="lead">
        {tester
          ? 'Lični link preko kog tvoj AI (Claude) radi sa tvojim Jobseeker-om: čita tvoja pravila, upisuje oglase i vodi dnevnik. Vidi samo tvoje podatke.'
          : 'Link preko kog agent radi sa Jobseeker-om kroz proverene alate (add_job, update_job, close_job…) umesto da sam piše SQL. Svaki alat vidi samo tvoju bazu i sam proverava tvrde filtere.'}
        {' '}U Claude-u ga dodaješ kao prilagođeni konektor (custom connector). Čuvaj ga kao lozinku: ko ima link, ima pristup.
      </p>
      {hidden && <p class="faint">Link je skriven dok gledaš kao korisnik. Vidi ga i menja samo vlasnik naloga.</p>}
      {link && <div class="share-url"><code>{link}</code><button type="button" class="btn btn-line btn-sm ask-copy" data-copy-text={link}><Mi n="kopiraj" />Kopiraj</button></div>}
      {!hidden && <form method="post" action="/agent/mcp/new" style="margin-top:10px">
        <button class="btn btn-line btn-sm" type="submit" {...(link ? { 'data-confirm': 'Stari link prestaje da radi. Sigurno?' } : {})}>{link ? 'Napravi novi link (stari se gasi)' : 'Napravi link'}</button>
      </form>}
    </div>
  );
}

agentRoutes.post('/agent/lessons', async (c) => {
  const b = await c.req.parseBody();
  const lines = String(b.lessons ?? '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 40).join('\n');
  await c.env.DB.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('lessons', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(lines).run();
  return c.redirect('/agent');
});

agentRoutes.post('/agent/mcp/new', async (c) => {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  await c.env.DB.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('mcp_token', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(token).run();
  return c.redirect(`${refererPath(c.req.header('referer'), c.req.url, '/veze')}#mcp`);
});

agentRoutes.get('/agent', async (c) => {
  const user = c.get('user') as SessionUser;
  const tok = await c.env.DB.prepare("SELECT value FROM app_settings WHERE key = 'mcp_token'").first<{ value: string }>();
  const mcp = mcpLinkFor(user, c.req.url, tok?.value);
  if ((user.db ?? 'DB') !== 'DB') {
    // Tester: agenti rade u njegovom AI nalogu (Claude ili ChatGPT), povezani kroz OAuth i agent_setup.
    const st = await aiStatus(c.env.DB);
    const ob = await c.env.DB.prepare("SELECT value FROM app_settings WHERE key = 'onboarding'").first<{ value: string }>();
    let ai = 'claude';
    try { ai = JSON.parse(ob?.value ?? '{}').ai ?? 'claude'; } catch { /* default */ }
    const pick = c.req.query('ai');
    if (pick === 'claude' || pick === 'chatgpt') ai = pick;
    return c.html(
      <Layout title="Agent" active="agent" user={user}>
        <Topbar crumb={<b>Agent</b>} />
        <div class="content narrow">
          {c.req.query('welcome') && <Flash>Profil je sačuvan i tvoj Jobseeker je spreman. Ostao je još jedan korak: poveži svoj AI.</Flash>}
          <div class="page-head"><div><h1>Automatska pretraga</h1><div class="sub">Agent sam traži oglase po tvojim grupama pretrage i prati mejlove o prijavama. Radi u tvom Claude ili ChatGPT nalogu, sa tvojim podacima; drugi testeri ih ne vide.</div></div></div>
          {st.connected && <ConnectState ai={st.app === 'ChatGPT' ? 'chatgpt' : ai} st={st} />}
          {!(st.agents.length && st.runs) && (
            <div class="panel">
              <div class="panel-head"><h3>Poveži svoj AI</h3>{!st.connected && <span class="tag"><span class="reddot"></span>oko 10 minuta, jednom</span>}</div>
              <p class="ag-phone">Ovo se radi sa računara. Kad sedneš za računar, otvori jobseeker.aleks-lukovic.workers.dev/agent</p>
              {!st.connected && (
                <div class="ag-pick">
                  <a href="/agent?ai=claude" class={ai !== 'chatgpt' ? 'on' : ''}><b>Claude</b><span>Preporučeno. Sa plaćenim planom (Pro ili Max) sam radi svako jutro. Na besplatnom ga pokrećeš porukom.</span></a>
                  <a href="/agent?ai=chatgpt" class={ai === 'chatgpt' ? 'on' : ''}><b>ChatGPT</b><span>Treba Plus ili Pro. Pokrećeš ga porukom i nije dovoljno proveren.</span></a>
                </div>
              )}
              <ConnectAI origin={new URL(c.req.url).origin} ai={st.app === 'ChatGPT' ? 'chatgpt' : ai} st={st} />
            </div>
          )}
          {!st.runs && <div class="panel"><TesterNote /></div>}
          <div class="inline-actions" style="margin:4px 0 16px"><a href="/search" class="btn btn-line btn-sm">Grupe pretrage</a><a href="/platforms" class="btn btn-line btn-sm">Platforme</a><a href="/agent/log" class="btn btn-line btn-sm">Dnevnik agenta</a></div>
          <details class="panel ag-adv"><summary class="panel-sum">Napredno: lični link za AI</summary><McpPanel {...mcp} tester /></details>
        </div>
      </Layout>,
    );
  }
  const { results: recent } = await c.env.DB.prepare('SELECT * FROM agent_runs ORDER BY started_at DESC, id DESC LIMIT 24').all<RunRow>();
  const lessons = (await c.env.DB.prepare("SELECT value FROM app_settings WHERE key = 'lessons'").first<{ value: string }>())?.value ?? '';
  const runs = recent ?? [];
  const last = runs[0];
  const today = todayISO();
  const monday = addDaysISO(today, -((new Date(today + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const perDay = new Map<string, number>();
  for (const r of runs) { const d = belgradeDayOf(r.started_at); if (d && d >= monday) perDay.set(d, (perDay.get(d) ?? 0) + (Number(r.added) || 0)); }
  const week = ['pon', 'uto', 'sre', 'čet', 'pet', 'sub', 'ned'].map((l, i) => { const d = addDaysISO(monday, i); return { l, d, n: perDay.get(d) }; }).filter((x, i) => i < 5 || x.n != null);
  const added = week.reduce((s, x) => s + (x.n ?? 0), 0), top = Math.max(1, ...week.map((x) => x.n ?? 0));
  const { results: stuck } = await c.env.DB.prepare("SELECT name, last_result FROM platforms WHERE in_search = 1 AND last_result IN ('login','error') ORDER BY last_result DESC, name LIMIT 3").all<{ name: string; last_result: string }>();
  const live = await agentLive(c.env.DB);
  const stale = !live.on && !!last && Date.now() - Date.parse(runIso(last.started_at)) > 96 * 3600e3;
  const firstLines = (md: string | null) => (md ?? '').split('\n').filter((l) => l.trim() && !/^\*\*Brza Gmail provera\*\*/.test(l.trim())).slice(0, 4).join('\n');
  return c.html(
    <Layout title="Agent" active="agent" user={user}>
      <div class="content">
        <h1 class="vh">Agent, pokretanje</h1>
        <div class="g12">
          <section class="tus s7 ag-last">
            <div class="ch"><h2>{last ? `Radio je ${agoText(last.started_at)}` : 'Agent još nije radio'}</h2><span>sledeće: {nextRun()}</span></div>
            {last ? <Nums r={{ added: last.added || 0, updated: last.updated || 0, drafts: last.drafts || 0, closed: last.closed || 0 }} /> : <p>Čim prvi put radi, ovde vidiš šta je našao i promenio.</p>}
            {last?.summary && <div class="prose ag-sum">{raw(renderMarkdown(firstLines(last.summary)))}</div>}
            <div class="hero-actions"><a href="/agent/log" class="btn">Ceo rezime</a><a href="/jobs?col=review" class="btn btn-line">Pogledaj nove oglase</a></div>
          </section>
          <section class="panel s5">
            <div class="ch"><h2>Novi oglasi ove nedelje</h2><span class="tag">{added}</span></div>
            <div class="week">
              {week.map((x) => <div class="wd5"><div class="tube">{x.n != null && <i class={x.d === today ? 'k' : ''} style={`height:${Math.max(24, Math.round((x.n / top) * 100))}%`}>{x.n}</i>}</div><b>{x.l}</b></div>)}
            </div>
          </section>
          <section class="panel s7">
            <div class="ch"><h2>Pokreni sada</h2><span class="tag ag-live" data-agent-live={live.on ? '1' : '0'}><Mi n="agent" /><span data-agent-text>{live.on ? liveText(live.n) : ''}</span></span><span class="faint">otvori pa klikni „Run now“</span></div>
            <div class="rows">
              {RUN_LINKS.map(([ic, t, href, d]) => <a href={href} target="_blank" rel="noopener noreferrer" class="row"><span class="ric"><Icon n={ic} /></span><span class="rt"><b>{t}</b><span>{d}</span></span><span class="btn btn-sm"><span class="lb">Otvori</span><span class="ar"><Icon n="desno" /></span></span></a>)}
            </div>
          </section>
          <section class="panel s5 ag-att">
            <div class="ch"><h2>Traži tvoju pažnju</h2></div>
            <div class="rows">
              {stale && <a href="/veze" class="row"><span class="ric"><Icon n="agent" /><ToneDot t="wait" /></span><span class="rt"><b>Agent dugo nije radio</b><span>Pokreni ga ručno ili proveri raspored u Claude-u.</span></span></a>}
              {(stuck ?? []).map((p) => <a href="/platforms" class="row"><span class="ric"><Icon n="link" /><ToneDot t={p.last_result === 'login' ? 'wait' : 'warn'} /></span><span class="rt"><b>{p.name}</b><span>{p.last_result === 'login' ? 'Traži da se ponovo prijaviš.' : 'Poslednja provera je javila grešku.'}</span></span></a>)}
              {!stale && !(stuck ?? []).length && <p class="quiet">Ništa. Sve platforme i veze rade.</p>}
            </div>
            <p class="ag-never">Agent nikad ne šalje mejlove, ne klikće Apply i ne popunjava formulare. To uvek radiš ti.</p>
          </section>
          <section class="panel s7">
            <div class="ch"><h2>Lekcije</h2></div>
            <p class="lead">Šta je agent naučio iz ishoda prijava. Čita ih na početku svakog pokretanja.</p>
            <form method="post" action="/agent/lessons" class="lessons-box" data-full>
              <textarea name="lessons" rows={7} aria-label="Lekcije" placeholder="Još nema lekcija. Agent ih dodaje kad stigne odbijenica, poziv ili ponuda. Možeš i sam da upišeš pravilo, jedan red po lekciji.">{lessons}</textarea>
              <div class="form-l"><button class="btn btn-sm" type="submit">Sačuvaj lekcije</button><span class="faint">Čuva se najviše 40 najnovijih redova.</span></div>
            </form>
          </section>
          <section class="panel s5">
            <div class="ch"><h2>Šta radi sam</h2></div>
            <dl class="kvl">
              {[
                ['Gmail', 'Čita mejlove i ažurira statuse, intervjue, testove, kontakte i prepisku.'],
                ['Provera', 'Ponovo proverava otvorene oglase i izbacuje zatvorene.'],
                ['Pretraga', 'Traži nove oglase po grupama i upisuje samo žive i proverene.'],
                ['Prijave', 'Za oglase sa ocenom 7 i više sprema CV, pismo i odgovore.'],
                ['Nacrti', 'Piše podsetnike i odgovore na odbijenice. Šalješ ih ti.'],
              ].map(([k, d]) => <div><dt>{k}</dt><dd>{d}</dd></div>)}
            </dl>
          </section>
        </div>
      </div>
    </Layout>,
  );
});

/** Danas i Agent pitaju ovo dok agent radi (public/mikro.js). */
agentRoutes.get('/agent/live', async (c) => {
  const live = await agentLive(c.env.DB);
  const last = live.on ? null : await c.env.DB.prepare('SELECT added FROM agent_runs ORDER BY started_at DESC, id DESC LIMIT 1').first<{ added: number }>();
  const en = langOf(c.req.header('cookie')) === 'en'; // JSON does not pass through the translator
  c.header('cache-control', 'no-store');
  return c.json({ on: live.on, text: live.on ? liveText(live.n, en) : doneText(last?.added ?? 0, en) });
});

agentRoutes.get('/agent/log', async (c) => {
  const user = c.get('user') as SessionUser;
  const isDay = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const od = isDay(c.req.query('od')) ? c.req.query('od')! : null;
  const doo = isDay(c.req.query('do')) ? c.req.query('do')! : null;
  const all = c.req.query('all') === '1';
  const where: string[] = [];
  const args: string[] = [];
  // Days are Belgrade days, the same as the headings below.
  if (od) { where.push('datetime(started_at) >= ?'); args.push(belgradeDayStartUtc(od)); }
  if (doo) { where.push('datetime(started_at) < ?'); args.push(belgradeDayStartUtc(addDaysISO(doo, 1))); }
  const lim = all || where.length ? 500 : 30;
  const { results } = await c.env.DB.prepare(`SELECT * FROM agent_runs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC, id DESC LIMIT ${lim + 1}`).bind(...args).all<RunRow>();
  const more = (results ?? []).length > lim;
  const runs = (results ?? []).slice(0, lim);
  const days = new Map<string, RunRow[]>();
  for (const r of runs) { const d = belgradeDayOf(r.started_at) || r.started_at.slice(0, 10); days.set(d, [...(days.get(d) ?? []), r]); }
  const tot = runs.reduce((a, r) => ({ added: a.added + (r.added || 0), updated: a.updated + (r.updated || 0), drafts: a.drafts + (r.drafts || 0) }), { added: 0, updated: 0, drafts: 0 });
  const dayLabel = (d: string) => {
    const t = todayISO();
    const y = addDaysISO(t, -1);
    if (d === t) return 'Danas';
    if (d === y) return 'Juče';
    return new Date(d + 'T12:00:00Z').toLocaleDateString('sr-Latn-RS', { weekday: 'long', day: 'numeric', month: 'long' });
  };
  return c.html(
    <Layout title="Dnevnik agenta" active="agent" user={user}>
      <div class="content narrow">
        <div class="page-head"><div><h1>Dnevnik agenta</h1><p class="sub">{runs.length ? `U ${plural(runs.length, 'poslednjem', 'poslednja', 'poslednjih')} ${runs.length} ${plural(runs.length, 'pokretanju', 'pokretanja', 'pokretanja')}: ${tot.added} ${plural(tot.added, 'nov oglas', 'nova oglasa', 'novih oglasa')}, ${tot.updated} ${plural(tot.updated, 'promena', 'promene', 'promena')} i ${tot.drafts} ${plural(tot.drafts, 'nacrt', 'nacrta', 'nacrta')}.` : 'Kad agent prvi put radi, ovde se vidi šta je našao, promenio i pripremio.'}</p></div></div>
        <div class="lg-tl">
          {[...days.entries()].map(([d, rs]) => (
            <section class="lg-day">
              <h2 class="lg-day-h">{dayLabel(d)}</h2>
              {rs.map((r) => {
                const quick = /^\s*\*\*Brza Gmail provera/.test(r.summary ?? '');
                return (
                  <article class="lg-run">
                    <div class="lg-run-h">
                      <span class="ric"><Icon n={quick ? 'mejl' : 'agent'} /></span>
                      <span class="rt"><b>{quick ? 'Brza Gmail provera' : 'Veliki agent'}</b><span>u {saidWhen(runIso(r.started_at)).split(' ').pop()}</span></span>
                      <span class="lg-nums">
                        {r.added ? <span><b>{r.added}</b> novih</span> : null}
                        {r.updated ? <span><b>{r.updated}</b> promena</span> : null}
                        {r.drafts ? <span><b>{r.drafts}</b> nacrta</span> : null}
                        {r.closed ? <span><b>{r.closed}</b> zatvorenih</span> : null}
                        {!r.added && !r.updated && !r.drafts && !r.closed ? <span class="faint">bez promena</span> : null}
                      </span>
                    </div>
                    {r.summary && (
                      <details class="lg-sum" open={r === runs[0]}>
                        <summary class="fold">Rezime</summary>
                        <div class="prose" style="padding:0">{raw(renderMarkdown(r.summary))}</div>
                      </details>
                    )}
                    {r.unverified && (
                      <div class="kv-note">
                        <div class="k">Nisam mogao da proverim</div>
                        <div class="prose" style="padding:0">{raw(renderMarkdown(r.unverified))}</div>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          ))}
        </div>
        {more && <a href="/agent/log?all=1" class="btn btn-sm" style="align-self:flex-start">Prikaži starija pokretanja</a>}
      </div>
    </Layout>,
  );
});

const isWhich = (w: string): w is Which => w === 'gmail' || w === 'agent';
const backOf = (v: unknown, d: string) => {
  const b = String(v ?? '');
  return safeBack(b, d);
};
const withQ = (b: string, q: string) => {
  const [path, hash] = b.split('#');
  return `${path}${path.includes('?') ? '&' : '?'}${q}${hash ? `#${hash}` : ''}`;
};

agentRoutes.post('/agent/fire/:w', async (c) => {
  const w = c.req.param('w');
  if (!isWhich(w)) return c.redirect('/agent');
  const b = await c.req.parseBody();
  const back = backOf(b.back, '/agent#run');
  const text = String(b.text ?? '').trim().slice(0, 2000) || null;
  const r = await fire(c.env.DB, w, text ? `Dodatna poruka za ovo pokretanje: ${text}` : null);
  if (!r.ok && r.error === 'not_configured') return c.redirect('/agent#run');
  const q = r.ok ? `fired=ok&w=${w}${r.sessionUrl ? `&s=${encodeURIComponent(r.sessionUrl)}` : ''}` : `fired=err&msg=${encodeURIComponent(r.error)}`;
  return c.redirect(withQ(back, q));
});

agentRoutes.post('/agent/fire/:w/setup', async (c) => {
  const w = c.req.param('w');
  if (!isWhich(w)) return c.redirect('/agent');
  const b = await c.req.parseBody();
  const url = String(b.url ?? '').trim();
  const token = String(b.token ?? '').trim();
  const old = await getFire(c.env.DB, w);
  if (!validUrl(url)) return c.redirect(`/agent?fired=err&msg=${encodeURIComponent('URL nije ispravan. Treba da izgleda kao https://api.anthropic.com/v1/claude_code/routines/…/fire')}#run`);
  const tok = token || old?.token;
  if (!tok) return c.redirect(`/agent?fired=err&msg=${encodeURIComponent('Nalepi i token.')}#run`);
  await saveFire(c.env.DB, w, { url, token: tok, savedAt: new Date().toISOString() });
  return c.redirect('/veze?fire=ok#fire');
});

agentRoutes.post('/agent/fire/:w/remove', async (c) => {
  const w = c.req.param('w');
  if (isWhich(w)) await saveFire(c.env.DB, w, null);
  return c.redirect('/agent#run');
});
