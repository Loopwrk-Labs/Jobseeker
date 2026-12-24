import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser, RunRow } from '../../types';
import { ConnectAI, aiStatus } from '../onboarding/connect';
import { belgradeDayOf, todayISO, addDaysISO } from '../../lib/format';
import { Layout, Topbar } from '../../views/layout';
import { fmtDateTime } from '../../views/helpers';
import { renderMarkdown } from '../../lib/markdown';
import { TASKS } from '../../lib/claude';
import { getFire, saveFire, fire, validUrl, type Which } from './fire';
import { safeBack } from '../../lib/safe';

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

const RUN_LINKS = [
  ['Veliki agent (MacBook)', 'https://claude.ai/scheduled-task/trig_01Qa3VEqC2UANXcwQzdY7Raj', 'Mejl, provera oglasa, nova pretraga, paketi i zahtevi (CV, brief). Utorkom i četvrtkom u 7:43 na tvom MacBooku, 15–40 min.'],
  ['Veliki agent (cloud)', 'https://claude.ai/scheduled-task/trig_01B5VJP91dTxhFiQw34G4owj', 'Isti posao bez browsera. Ponedeljkom, sredom i petkom u 7:20.'],
  ['Brza Gmail provera', 'https://claude.ai/scheduled-task/trig_01TvCAqHAqRyYPSd6t8gFRtG', 'Mejl (statusi, intervjui, kontakti, prepiska) i prilagođeni CV-evi koje si tražio. Radi u cloudu, par minuta.'],
] as const;

export function McpPanel({ link, tester }: { link: string | null; tester: boolean }) {
  return (
    <div class="panel mcp-panel" id="mcp">
      <div class="panel-head"><h3>Veza za AI (MCP)</h3>{link ? <span class="vz-h vz-ok"><span class="vz-i">✓</span>link postoji</span> : <span class="vz-h vz-warn"><span class="vz-i">!</span>nije napravljen</span>}</div>
      <p class="faint" style="font-size:.88rem;margin-top:0">
        {tester
          ? 'Lični link preko kog tvoj AI (Claude) radi sa tvojim Jobseeker-om: čita tvoja pravila, upisuje oglase i vodi dnevnik. Vidi samo tvoje podatke.'
          : 'Link preko kog agent radi sa Jobseeker-om kroz proverene alate (add_job, update_job, close_job…) umesto da sam piše SQL. Svaki alat vidi samo tvoju bazu i sam proverava tvrde filtere.'}
        {' '}U Claude-u ga dodaješ kao prilagođeni konektor (custom connector). Čuvaj ga kao lozinku: ko ima link, ima pristup.
      </p>
      {link && <div class="share-url"><code>{link}</code><button type="button" class="btn btn-line btn-sm ask-copy" data-copy-text={link}>Kopiraj</button></div>}
      <form method="post" action="/agent/mcp/new" style="margin-top:10px">
        <button class="btn btn-line btn-sm" type="submit" {...(link ? { 'data-confirm': 'Stari link prestaje da radi. Sigurno?' } : {})}>{link ? 'Napravi novi link (stari se gasi)' : 'Napravi link'}</button>
      </form>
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
  const back = c.req.header('referer');
  const path = back && new URL(back).host === new URL(c.req.url).host ? new URL(back).pathname : '/veze';
  return c.redirect(`${path}#mcp`);
});

agentRoutes.get('/agent', async (c) => {
  const user = c.get('user') as SessionUser;
  const tok = await c.env.DB.prepare("SELECT value FROM app_settings WHERE key = 'mcp_token'").first<{ value: string }>();
  const mcpLink = tok ? `${new URL(c.req.url).origin}/mcp/${c.get('user')?.imp ? '•••••••• (skriveno dok gledaš kao korisnik)' : tok.value}` : null;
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
        <div class="content" style="max-width:820px">
          <div class="page-head"><div><h1>Automatska pretraga</h1><div class="sub">Jobseeker svako jutro sam traži oglase po tvojim grupama pretrage i prati mejlove o prijavama. Za to koristi tvoj Claude ili ChatGPT: tvoj nalog, tvoji podaci, niko drugi ih ne vidi.</div></div></div>
          {!st.agents.length && (
            <div class="panel ag-intro">
              <div class="ag-steps">
                <div><b>1</b><span>Izaberi AI koji već koristiš</span></div>
                <div><b>2</b><span>Dodaj Jobseeker i klikni „Dozvoli“</span></div>
                <div><b>3</b><span>Jedna poruka i radi</span></div>
              </div>
              <p class="faint" style="margin:10px 0 0;font-size:.86rem">⏱️ Jednom, oko 10 minuta. <b>Radi se sa računara</b>, ne sa telefona. Do tada Jobseeker radi normalno: oglase dodaješ ručno.</p>
              <p class="ag-phone">📱 Na telefonu si? Otvori ovu stranu kasnije na računaru: jobseeker.aleks-lukovic.workers.dev/agent</p>
            </div>
          )}
          <div class="panel">
            <div class="panel-head"><h3>Poveži svoj AI</h3>{st.agents.length ? <span class="vz-h vz-ok">radi</span> : st.connected ? <span class="vz-h vz-warn"><span class="vz-i">!</span>još jedan korak</span> : <span class="vz-h vz-warn"><span class="vz-i">!</span>nije povezano</span>}</div>
            {!st.connected && (
              <div class="ag-pick">
                <a href="/agent?ai=claude" class={ai !== 'chatgpt' ? 'on' : ''}><b>Claude</b><span>Preporučeno: radi i sa telefona, sam se pokreće svako jutro.</span></a>
                <a href="/agent?ai=chatgpt" class={ai === 'chatgpt' ? 'on' : ''}><b>ChatGPT</b><span>Treba Plus ili Pro i računar. Ne radi sam po rasporedu: pokrećeš ga porukom.</span></a>
              </div>
            )}
            <ConnectAI origin={new URL(c.req.url).origin} ai={ai} st={st} />
            <div class="inline-actions" style="margin-top:12px"><a href="/search" class="btn btn-line btn-sm">Kriterijumi pretrage →</a><a href="/platforms" class="btn btn-line btn-sm">Platforme →</a><a href="/agent/log" class="btn btn-line btn-sm">Dnevnik agenta →</a></div>
          </div>
          <details class="panel ag-adv"><summary class="panel-sum">Napredno: lični link za AI</summary><McpPanel link={mcpLink} tester /></details>
        </div>
      </Layout>,
    );
  }
  const { results: recent } = await c.env.DB.prepare('SELECT * FROM agent_runs ORDER BY started_at DESC, id DESC LIMIT 8').all<RunRow>();
  const lessons = (await c.env.DB.prepare("SELECT value FROM app_settings WHERE key = 'lessons'").first<{ value: string }>())?.value ?? '';
  const runs = recent ?? [];
  const last = runs[0];
  const ago = last ? agoText(last.started_at) : null;
  const week = runs.filter((r) => Date.now() - Date.parse(r.started_at.replace(' ', 'T') + (r.started_at.includes('Z') ? '' : 'Z')) < 7 * 864e5);
  const sum = (k: 'added' | 'updated' | 'drafts' | 'closed') => week.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  const firstLines = (md: string | null) => (md ?? '').split('\n').filter((l) => l.trim() && !/^\*\*Brza Gmail provera\*\*/.test(l.trim())).slice(0, 4).join('\n');
  return c.html(
    <Layout title="Agent" active="agent" user={user}>
      <Topbar crumb={<><b>Agent</b></>} />
      <div class="content dz mt">
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Agent · pokretanje</div>
            <h1>{last ? `Agent je radio ${ago}` : 'Agent još nije radio'}</h1>
            <p class="dz-lede">Veliki agent radi sam: na MacBooku utorkom i četvrtkom u 7:43, u cloudu ponedeljkom, sredom i petkom u 7:20. Sledeće pokretanje: <b>{nextRun()}</b>. Nikad ne šalje mejlove, ne klikće Apply i ne popunjava formulare.</p>
          </div>
          <a href="/agent/log" class={`dz-agent${last && Date.now() - Date.parse(last.started_at.replace(' ', 'T') + 'Z') > 36 * 3600e3 ? ' stale' : ''}`}><span class="dz-dot" aria-hidden="true"></span><span>Dnevnik · <b>{runs.length ? `${week.length} ${week.length === 1 ? 'pokretanje' : 'pokretanja'} ove nedelje` : 'prazan'}</b></span></a>
        </header>
        {last && (
          <section class="dz-next k-review ag-last">
            <div class="dz-next-l">
              <span class="dz-next-k">Poslednje pokretanje · {fmtDateTime(last.started_at)}</span>
              <div class="ag-nums">
                <div><b>{last.added}</b><span>novih oglasa</span></div>
                <div><b>{last.updated}</b><span>promena</span></div>
                <div><b>{last.drafts}</b><span>draftova</span></div>
                <div><b>{last.closed}</b><span>zatvorenih</span></div>
              </div>
              {last.summary && <div class="prose ag-sum">{raw(renderMarkdown(firstLines(last.summary)))}</div>}
            </div>
            <div class="dz-next-a"><a href="/agent/log" class="btn btn-go">Ceo rezime →</a></div>
          </section>
        )}
        <div class="mt-sec-h"><h2>Pokreni sada</h2><span class="faint">otvori zadatak u Claude-u pa klikni „Run now“</span></div>
        <div class="ag-run">
          {RUN_LINKS.map(([t, href, d], i) => (
            <a href={href} target="_blank" rel="noopener noreferrer" class={`mt-tile ${i ? 't-answers' : ''}`}>
              <span class="mt-ic">{raw(i ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>' : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>')}</span>
              <span class="mt-tile-b"><span class="mt-tile-t">{i ? 'Par minuta · cloud' : '15–40 min · MacBook'}</span><b class="ag-t">{t} ↗</b><span class="mt-tile-s ag-d">{d}</span></span>
            </a>
          ))}
        </div>
        <div class="mt-sec-h"><h2>Ove nedelje</h2><span class="faint">{week.length} {week.length === 1 ? 'pokretanje' : 'pokretanja'}</span></div>
        <div class="as-kpi">
          <div><b>{sum('added')}</b><span>novih oglasa</span></div>
          <div><b>{sum('updated')}</b><span>promena statusa</span></div>
          <div><b>{sum('drafts')}</b><span>draftova u Gmail-u</span></div>
          <div><b>{sum('closed')}</b><span>zatvorenih oglasa</span></div>
        </div>
        <div class="mt-sec-h"><h2>Lekcije</h2><span class="faint">šta je agent naučio iz ishoda prijava; čita ih na početku svakog pokretanja</span></div>
        <form method="post" action="/agent/lessons" class="panel lessons-box" data-full>
          <textarea name="lessons" placeholder="Još nema lekcija. Agent ih dodaje kad stigne odbijenica, poziv ili ponuda. Možeš i sam da upišeš pravilo, jedan red po lekciji.">{lessons}</textarea>
          <div class="inline-actions" style="margin-top:8px"><button class="btn btn-line btn-sm" type="submit">Sačuvaj lekcije</button><span class="faint" style="font-size:.8rem">Čuva se najviše 40 najnovijih redova.</span></div>
        </form>
        <div class="mt-sec-h"><h2>Šta radi sam</h2></div>
        <div class="ag-does">
          {[
            ['Gmail', 'Čita mejlove i ažurira statuse, intervjue, testove, kontakte i prepisku.'],
            ['Provera', 'Ponovo proverava otvorene oglase i izbacuje zatvorene.'],
            ['Pretraga', 'Traži nove oglase po grupama pretrage i upisuje samo žive i proverene.'],
            ['Paketi', 'Za oglase sa ocenom 7+ pravi paket i prilagođen CV, a CV i na tvoj zahtev.'],
            ['Draftovi', 'Piše follow-up poruke i Gmail draftove za odgovore na odbijenice.'],
          ].map(([k, d]) => <div class="ag-do"><b>{k}</b><span>{d}</span></div>)}
        </div>
      </div>
    </Layout>,
  );
});

agentRoutes.get('/agent/log', async (c) => {
  const user = c.get('user') as SessionUser;
  const isDay = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const od = isDay(c.req.query('od')) ? c.req.query('od')! : null;
  const doo = isDay(c.req.query('do')) ? c.req.query('do')! : null;
  const all = c.req.query('all') === '1';
  const where: string[] = [];
  const args: string[] = [];
  if (od) { where.push('substr(started_at,1,10) >= ?'); args.push(od); }
  if (doo) { where.push('substr(started_at,1,10) <= ?'); args.push(doo); }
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
      <Topbar crumb={<><a href="/agent">Agent</a> / <b>Dnevnik</b></>} />
      <div class="content dz mt">
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Agent · dnevnik</div>
            <h1>{runs.length ? `${tot.added} novih oglasa, ${tot.updated} promena` : 'Agent još nije radio'}</h1>
            <p class="dz-lede">{runs.length ? `U ${runs.length} ${runs.length === 1 ? 'poslednjem pokretanju' : 'poslednjih pokretanja'} agent je pripremio i ${tot.drafts} ${tot.drafts === 1 ? 'draft' : 'draftova'}. Najnovije je na vrhu.` : 'Kad agent prvi put radi, ovde se vidi šta je našao, promenio i pripremio.'}</p>
          </div>
        </header>
        <div class="lg-tl">
          {[...days.entries()].map(([d, rs]) => (
            <section class="lg-day">
              <div class="lg-day-h"><span class="lg-dot"></span>{dayLabel(d)}<span class="faint">{rs.length > 1 ? `${rs.length} pokretanja` : ''}</span></div>
              {rs.map((r) => {
                const quick = /^\s*\*\*Brza Gmail provera/.test(r.summary ?? '');
                return (
                  <article class="lg-run">
                    <div class="lg-run-h">
                      <span class="mono">{fmtDateTime(r.started_at).split(' ').pop()}</span>
                      <span class={`lg-kind ${quick ? 'q' : ''}`}>{quick ? 'Brza Gmail provera' : 'Jutarnji agent'}</span>
                      <span class="lg-nums">
                        {r.added ? <span><b>{r.added}</b> novih</span> : null}
                        {r.updated ? <span><b>{r.updated}</b> promena</span> : null}
                        {r.drafts ? <span><b>{r.drafts}</b> draftova</span> : null}
                        {r.closed ? <span><b>{r.closed}</b> zatvorenih</span> : null}
                        {!r.added && !r.updated && !r.drafts && !r.closed ? <span class="faint">bez promena</span> : null}
                      </span>
                    </div>
                    {r.summary && (
                      <details class="lg-sum" open={r === runs[0]}>
                        <summary>Rezime</summary>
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
        {more && <a href="/agent/log?all=1" class="btn btn-line btn-sm" style="align-self:flex-start">Prikaži starija pokretanja</a>}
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
