import { McpPanel } from '../agent/routes';
import { Hono } from 'hono';
import { CalendarConnections } from '../calendar/routes';
import { runHealth, type Health, type HealthMap } from '../health/service';
import { Flash } from '../../views/helpers';
import type { Env, SessionUser, Theme } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Icon, ToneDot, type IconName } from '../../views/icon';

type Vars = { user: SessionUser | null };
export const settingsRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const ICONS: Record<string, IconName> = { '/how': 'kako', '/jobs': 'oglasi', '/jobs/new': 'plus', '/excluded': 'korpa', '/calendar': 'kal', '/contacts': 'ljudi', '/profile': 'ja', '/materials': 'cv', '/tests': 'test', '/calculator': 'kalk', '/stats': 'graf', '/agent': 'agent', '/agent/log': 'istorija', '/search': 'traz', '/procedure': 'knjiga', '/ml': 'srce', '/platforms': 'globus', '/veze': 'link' };

// Map of the whole app, grouped exactly like the sidebar sections.
const GROUPS: { h: string; items: [string, string, string][] }[] = [
  { h: 'Početak', items: [['/how', 'Kako radi Jobseeker', 'Od prijave do ponude u 9 koraka: šta radi agent, a šta ti.']] },
  {
    h: 'Oglasi',
    items: [
      ['/jobs', 'Svi oglasi', 'Tok prijava i tabela svih oglasa.'],
      ['/jobs/new', 'Dodaj oglas', 'Ručno dodaj oglas koji si sam našao.'],
      ['/excluded', 'Izbačeni oglasi', 'Oglasi koje agent više ne vraća.'],
    ],
  },
  {
    h: 'Kalendar',
    items: [
      ['/calendar', 'Kalendar', 'Ko te čeka, ko ćuti i kad su razgovori.'],
      ['/contacts', 'Kontakti', 'Ljudi iz firmi: regruteri, menadžeri, preporuke.'],
    ],
  },
  {
    h: 'Ja',
    items: [
      ['/profile', 'Profil', 'Ko si: iskustvo, rezultati, alati. Iz ovoga agent piše prijave.'],
      ['/materials', 'CV i materijali', 'CV, STAR priče i spremni odgovori.'],
      ['/tests', 'Testovi', 'Kognitivni i ostali testovi, rezultati i dokazi.'],
      ['/calculator', 'Kalkulator plate', 'Koliko ti ostaje na ruke i poređenje ponuda.'],
      ['/stats', 'Statistika', 'Kako ide pretraga kroz vreme.'],
    ],
  },
  {
    h: 'Agent',
    items: [
      ['/agent', 'Pokretanje agenta', 'Šta radi, raspored i pokretanje van rasporeda.'],
      ['/agent/log', 'Dnevnik agenta', 'Svako pokretanje: šta je našao, promenio i pripremio.'],
      ['/search', 'Grupe pretrage', 'Head/Senior, Mid, Junior ops: uloge, ocena, upiti i izvori.'],
      ['/procedure', 'Postupak', 'Pravila rada agenta: podaci, Gmail, testovi, podsetnici.'],
      ['/ml', 'Model ukusa', 'Machine learning: uči iz tvojih prijava i izbacivanja.'],
      ['/platforms', 'Platforme', 'Gde agent traži, nalozi i pristup.'],
      ['/veze', 'Veze', 'Veza za AI (MCP), Google Calendar i Fathom na jednom mestu.'],
    ],
  },
];

settingsRoutes.get('/settings', async (c) => {
  const user = c.get('user') as SessionUser;
  return c.html(
    <Layout title="Sve stranice" active="settings" user={user}>
      <Topbar crumb={<b>Sve stranice</b>} />
      <div class="content">
        <div class="page-head"><div><h1>Sve stranice</h1><div class="sub">Cela aplikacija na jednom mestu, po istim sekcijama kao meni.</div></div></div>
        {GROUPS.map((g) => (
          <section class="set-g">
            <h2>{g.h}</h2>
            <div class="set-grid">
              {g.items.map(([href, t, d]) => <a href={href} class="row"><span class="ric"><Icon n={ICONS[href] ?? 'desno'} /></span><span class="rt"><b>{t}</b><span>{d}</span></span></a>)}
            </div>
          </section>
        ))}
        <section class="set-g">
          <h2>Ovaj uređaj</h2>
          <label class="row hp"><span class="rt"><b>Vibracija na dodir</b><span data-haptika-info></span></span><input type="checkbox" data-haptika /></label>
        </section>
      </div>
    </Layout>,
  );
});

settingsRoutes.post('/me/theme', async (c) => {
  const user = c.get('user') as SessionUser;
  const body = await c.req.parseBody();
  const theme = String(body.theme ?? 'auto') as Theme;
  if (['auto', 'light', 'dark'].includes(theme)) {
    await (c.env.MAIN ?? c.env.DB).prepare('UPDATE users SET theme = ? WHERE id = ?').bind(theme, user.id).run();
  }
  let target = '/';
  try {
    const ref = new URL(c.req.header('Referer') ?? '');
    if (ref.host === new URL(c.req.url).host) target = ref.pathname + ref.search + ref.hash;
  } catch { /* missing or malformed Referer */ }
  return c.redirect(target);
});

/** Veze: sve spoljne veze na jednom mestu (Gmail, Google Calendar, Fathom). */
const H_LABEL = { ok: 'povezano', warn: 'traži pažnju', err: 'veza je pukla', off: 'nije podešeno' } as const;
function HealthBadge({ h }: { h?: Health }) {
  if (!h) return null;
  return (
    <span class="tag" data-tip={h.msg}>
      {h.state === 'ok' ? <Icon n="ok" /> : h.state === 'off' ? null : <ToneDot t={h.state === 'warn' ? 'warn' : 'wait'} />}
      {H_LABEL[h.state]}
    </span>
  );
}
function HealthLine({ h }: { h?: Health }) {
  if (!h || h.state === 'ok') return null;
  return <div class={`vz-msg vz-${h.state}`}>{h.msg}</div>;
}

/** Veze: sve spoljne veze na jednom mestu (Gmail, Google Calendar, Fathom), sa statusom svake. */
settingsRoutes.get('/veze', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const health: HealthMap = await runHealth(db, { notify: true });
  const mcpTok = await db.prepare("SELECT value FROM app_settings WHERE key = 'mcp_token'").first<{ value: string }>();
  const f = c.req.query('fathom');
  const bad = Object.values(health).filter((h) => h.state === 'warn' || h.state === 'err').length;
  return c.html(
    <Layout title="Veze" active="gmail" user={user}>
      <Topbar right={<a href="/veze" class="btn btn-sm">Proveri ponovo</a>} />
      <div class="content narrow">
        {f === 'ok' && <Flash>Fathom je povezan. Snimci intervjua stižu sami.</Flash>}
        {f === 'off' && <Flash>Fathom je isključen.</Flash>}
        {f === 'err' && <Flash kind="err">{c.req.query('msg') ?? 'Povezivanje nije uspelo.'}</Flash>}
        {f === 'missing' && <Flash kind="err">Upiši Fathom API ključ.</Flash>}
        <div class="page-head">
          <div>
            <h1>Veze</h1>
            <div class="sub">{bad ? `${bad} ${bad === 1 ? 'veza traži' : 'veze traže'} pažnju.` : 'Sve podešene veze rade.'} Proveravam ih same svakih sat vremena i javljam notifikacijom ako nešto pukne.</div>
          </div>
        </div>
        <McpPanel link={mcpTok ? `${new URL(c.req.url).origin}/mcp/${mcpTok.value}` : null} tester={(user.db ?? 'DB') !== 'DB'} />
        <CalendarConnections masked={!!c.get('user')?.imp} db={db} origin={new URL(c.req.url).origin} badge={(k) => <HealthBadge h={health[k]} />} note={(k) => <HealthLine h={health[k]} />} />
      </div>
    </Layout>,
  );
});
