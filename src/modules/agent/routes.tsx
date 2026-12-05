import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser, RunRow } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { fmtDateTime } from '../../views/helpers';
import { renderMarkdown } from '../../lib/markdown';
import { TASKS } from '../../lib/claude';
import { getFire, saveFire, fire, validUrl, type Which } from './fire';
import { safeBack } from '../../lib/safe';

type Vars = { user: SessionUser | null };
export const agentRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const RUN_LINKS = [
  ['Jutarnji agent', 'https://claude.ai/scheduled-task/trig_01LHhVjUsDnt7YjLv3T2QYQ9', 'Mejl, provera oglasa, nova pretraga, paketi i zahtevi (CV, brief). Radnim danima u 7:43 na tvom MacBooku, 15–40 min.'],
  ['Brza Gmail provera', 'https://claude.ai/scheduled-task/trig_018XMfyQUMJarDDQMask9FoQ', 'Samo mejl: statusi, intervjui, kontakti, prepiska. Radi u cloudu, par minuta.'],
] as const;

agentRoutes.get('/agent', async (c) => {
  const user = c.get('user') as SessionUser;
  if ((user.db ?? 'DB') !== 'DB') {
    // Tester: agent radi u njegovom AI nalogu (Claude ili ChatGPT), povezivanje stiže u sledećoj fazi.
    return c.html(
      <Layout title="Agent" active="agent" user={user}>
        <Topbar crumb={<b>Agent</b>} />
        <div class="content" style="max-width:820px">
          <div class="page-head"><div><h1>Tvoj agent</h1><div class="sub">Agent radi u tvom AI nalogu, ne u Alexovom, i vidi samo tvoje podatke.</div></div></div>
          <div class="panel">
            <div class="panel-head"><h3>Poveži svoj AI</h3><span class="vz-h vz-warn"><span class="vz-i">!</span>uskoro</span></div>
            <p class="faint" style="font-size:.9rem">Uskoro ovde dobijaš lični link za vezu i gotovo uputstvo za Claude ili ChatGPT. Tvoj AI će tada sam tražiti oglase po tvojim kriterijumima i upisivati ih ovde. Do tada dodaj oglase ručno (Oglasi → Dodaj oglas); sve ostalo u aplikaciji već radi.</p>
            <div class="inline-actions"><a href="/search" class="btn btn-line btn-sm">Pregledaj kriterijume pretrage →</a><a href="/platforms" class="btn btn-line btn-sm">Platforme →</a></div>
          </div>
        </div>
      </Layout>,
    );
  }
  const last = await c.env.DB.prepare('SELECT * FROM agent_runs ORDER BY started_at DESC, id DESC LIMIT 1').first<RunRow>();
  return c.html(
    <Layout title="Agent" active="agent" user={user}>
      <Topbar crumb={<><b>Agent</b></>} />
      <div class="content">
        <div class="page-head">
          <div>
            <h1>Agent</h1>
            <div class="sub">Radi radnim danima u 7:43 na tvom računaru.{last && <> Poslednji rad: {fmtDateTime(last.started_at)} · <a href="/agent/log">dnevnik →</a></>}</div>
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Pokreni van rasporeda</h3></div>
          <div class="set-grid">
            {RUN_LINKS.map(([t, href, d]) => (
              <a href={href} target="_blank" rel="noopener noreferrer" class="set-card"><b>{t} ↗</b><span>{d}</span><span>Otvori pa klikni „Run now“.</span></a>
            ))}
          </div>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Šta agent radi sam</h3></div>
          <div class="prose" style="padding:0">
            <ul>
              <li>Čita Gmail i ažurira statuse prijava, intervjue, kontakte i prepisku.</li>
              <li>Ponovo proverava otvorene oglase i briše zatvorene.</li>
              <li>Traži nove oglase po stubovima i upisuje samo žive.</li>
              <li>Pravi pakete i prilagođen CV za oglase sa ocenom 7+, i CV na tvoj zahtev.</li>
              <li>Pravi Gmail draftove za follow-up i odgovore na odbijenice.</li>
            </ul>
            <p><strong>Nikad ne šalje mejlove, ne klikće Apply i ne popunjava formulare.</strong></p>
          </div>
        </div>
      </div>
    </Layout>,
  );
});

agentRoutes.get('/agent/log', async (c) => {
  const user = c.get('user') as SessionUser;
  // Filter po datumu: ?r=1|7|30 (poslednjih N dana) ili ?od=YYYY-MM-DD&do=YYYY-MM-DD
  const isDay = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const rq = c.req.query('r');
  const od = isDay(c.req.query('od')) ? c.req.query('od')! : rq && ['1', '7', '30'].includes(rq) ? new Date(Date.now() - (Number(rq) - 1) * 86400e3).toISOString().slice(0, 10) : null;
  const doo = isDay(c.req.query('do')) ? c.req.query('do')! : null;
  const where: string[] = [];
  const args: string[] = [];
  if (od) { where.push('substr(started_at,1,10) >= ?'); args.push(od); }
  if (doo) { where.push('substr(started_at,1,10) <= ?'); args.push(doo); }
  const { results } = await c.env.DB.prepare(`SELECT * FROM agent_runs ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY started_at DESC, id DESC LIMIT ${where.length ? 500 : 60}`).bind(...args).all<RunRow>();
  const runs = results ?? [];
  const quick = (label: string, v: string | null) => <a href={v ? `/agent/log?r=${v}` : '/agent/log'} class={`lg-q${(v ?? '') === (rq ?? '') && !c.req.query('od') && !c.req.query('do') ? ' on' : ''}`}>{label}</a>;
  return c.html(
    <Layout title="Dnevnik agenta" active="agent" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <b>Dnevnik</b></>} />
      <div class="content">
        <div class="page-head"><div><h1>Dnevnik agenta</h1><div class="sub">{runs.length} {runs.length === 1 ? 'pokretanje' : 'pokretanja'}{od || doo ? ' u izabranom periodu' : ''}. Šta je agent našao, promenio i pripremio.</div></div></div>
        <form method="get" action="/agent/log" class="lg-filter" data-full>
          <div class="lg-quick">{quick('Danas', '1')}{quick('7 dana', '7')}{quick('30 dana', '30')}{quick('Sve', null)}</div>
          <label>od <input type="date" name="od" value={c.req.query('od') ?? ''} /></label>
          <label>do <input type="date" name="do" value={doo ?? ''} /></label>
          <button type="submit" class="btn btn-line btn-sm">Prikaži</button>
        </form>
        <div class="panel">
          {runs.length === 0 && <div class="faint" style="font-size:.88rem">{od || doo ? 'Nema pokretanja u ovom periodu.' : 'Agent još nije radio.'}</div>}
          {runs.map((r) => (
            <div class="run">
              <div class="mono" style="font-size:.78rem;color:var(--ink)">{fmtDateTime(r.started_at)}</div>
              <div class="run-stats">
                <span><b>{r.added}</b> novih</span>
                <span><b>{r.closed}</b> zatvorenih</span>
                <span><b>{r.updated}</b> statusa</span>
                <span><b>{r.drafts}</b> draftova</span>
              </div>
              {r.summary && <div class="prose" style="padding:0">{raw(renderMarkdown(r.summary))}</div>}
              {r.unverified && (
                <div class="kv-note">
                  <div class="k">Nisam mogao da proverim</div>
                  <div class="prose" style="padding:0">{raw(renderMarkdown(r.unverified))}</div>
                </div>
              )}
            </div>
          ))}
        </div>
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
  return c.redirect('/agent?fired=setup#run');
});

agentRoutes.post('/agent/fire/:w/remove', async (c) => {
  const w = c.req.param('w');
  if (isWhich(w)) await saveFire(c.env.DB, w, null);
  return c.redirect('/agent#run');
});
