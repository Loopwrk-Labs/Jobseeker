import { McpPanel } from '../agent/routes';
import { getFire } from '../agent/fire';
import { Hono } from 'hono';
import { raw } from 'hono/html';
import { CalendarConnections } from '../calendar/routes';
import { runHealth, type Health, type HealthMap } from '../health/service';
import { Flash } from '../../views/helpers';
import type { Env, SessionUser, Theme } from '../../types';
import { Layout, Topbar } from '../../views/layout';

type Vars = { user: SessionUser | null };
export const settingsRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const ICONS: Record<string, [string, string]> = {"/how": ["#0ea5e9", "<circle cx=\"5\" cy=\"6\" r=\"2\"/><circle cx=\"19\" cy=\"6\" r=\"2\"/><circle cx=\"12\" cy=\"18\" r=\"2\"/><path d=\"M7 6h10M6.2 7.7l4.6 8.6M17.8 7.7l-4.6 8.6\"/>"], "/ml": ["#db2777", "<path d=\"M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z\"/><circle cx=\"12\" cy=\"10.5\" r=\"1.6\"/>"], "/procedure": ["#7c3aed", "<path d=\"M9 4h9a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V9\"/><path d=\"M4 4l5 5M9 4v5H4M10 13h6M10 16.5h4\"/>"], "/tests": ["#0d9488", "<path d=\"M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3\"/><path d=\"M7.5 15h9\"/>"], "/search": ["#3b82f6", "<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/><path d=\"M8 11h6M11 8v6\"/>"], "/profile": ["#8b5cf6", "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"9\" cy=\"11\" r=\"2.5\"/><path d=\"M5.5 17c.7-1.8 2-2.7 3.5-2.7s2.8.9 3.5 2.7M15 9h3M15 13h3\"/>"], "/agent": ["#54b948", "<rect x=\"4\" y=\"8\" width=\"16\" height=\"12\" rx=\"3\"/><path d=\"M12 4v4M9 13v1M15 13v1M9.5 17h5\"/><circle cx=\"12\" cy=\"3.5\" r=\"1\"/>"], "/agent/log": ["#14b8a6", "<path d=\"M8 3h9a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6\"/><path d=\"M5 6a3 3 0 0 1 3-3M9 8h6M9 12h6M9 16h4\"/>"], "/platforms": ["#0ea5e9", "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z\"/>"], "/settings/gmail": ["#ff2800", "<rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\"/><path d=\"m3.5 6.5 8.5 6.5 8.5-6.5\"/>"], "/excluded": ["#f97316", "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"m5.7 5.7 12.6 12.6\"/>"], "/contacts": ["#ec4899", "<circle cx=\"9\" cy=\"8\" r=\"3.5\"/><path d=\"M2.5 20c.8-3.5 3.3-5.5 6.5-5.5s5.7 2 6.5 5.5\"/><path d=\"M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.8c1.6.8 2.6 2.6 3 5.2\"/>"], "/stats": ["#eab308", "<path d=\"M4 20V10M10 20V4M16 20v-7M22 20H2\"/>"], "/calculator": ["#6366f1", "<rect x=\"5\" y=\"2.5\" width=\"14\" height=\"19\" rx=\"2\"/><path d=\"M8 6.5h8v3H8zM8.5 13h.01M12 13h.01M15.5 13h.01M8.5 16.5h.01M12 16.5h.01M15.5 16.5h.01\"/>"], "/jobs": ["#54b948", "<rect x=\"3\" y=\"7\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18\"/>"], "/jobs/new": ["#22c55e", "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 8v8M8 12h8\"/>"], "/calendar": ["#f97316", "<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4M8 14h3\"/>"], "/materials": ["#a855f7", "<path d=\"M7 3h7l5 5v13H7z\"/><path d=\"M14 3v5h5M10 13h6M10 17h6\"/>"], "/veze": ["#ff2800", "<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1\"/><path d=\"M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>"]};

// Map of the whole app, grouped exactly like the sidebar sections.
const GROUPS: { h: string; items: [string, string, string][] }[] = [
  { h: 'Početak', items: [['/how', 'Kako radi Jobseeker', 'Od oglasa do ponude u 8 koraka: šta radi agent, a šta ti.']] },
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
      ['/calendar', 'Kalendar razgovora', 'Zakazani razgovori, rokovi i podsetnici.'],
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
      ['/procedure', 'Postupak', 'Pravila rada agenta: podaci, Gmail, testovi, follow-up.'],
      ['/ml', 'Model ukusa', 'Machine learning: uči iz tvojih prijava i izbacivanja.'],
      ['/platforms', 'Platforme', 'Gde agent traži, nalozi i pristup.'],
      ['/veze', 'Veze', 'Veza za AI (MCP), Gmail, Google Calendar i Fathom na jednom mestu.'],
    ],
  },
];

settingsRoutes.get('/settings', async (c) => {
  const user = c.get('user') as SessionUser;
  return c.html(
    <Layout title="Sve stranice" active="settings" user={user}>
      <Topbar crumb={<b>Sve stranice</b>} />
      <div class="content content-full">
        <div class="page-head"><div><h1>Sve stranice</h1><div class="sub">Cela aplikacija na jednom mestu, po istim sekcijama kao meni levo. Tema i jezik su gore desno.</div></div></div>
        {GROUPS.map((g) => (
          <section class="set-group">
            <div class="dn-h">{g.h}</div>
            <div class="set-grid">
              {g.items.map(([href, t, d]) => (
                <a href={href} class="set-card" style={`--ic:${ICONS[href]?.[0] ?? 'var(--go)'}`}>
                  <span class="set-ic" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{raw(ICONS[href]?.[1] ?? '')}</svg>
                  </span>
                  <b>{t}</b>
                  <span class="set-d">{d}</span>
                  <span class="set-go" aria-hidden="true">→</span>
                </a>
              ))}
            </div>
          </section>
        ))}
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
const H_ICON = { ok: '✓', warn: '!', err: '✕', off: '–' } as const;
const H_LABEL = { ok: 'povezano', warn: 'traži pažnju', err: 'veza je pukla', off: 'nije podešeno' } as const;
function HealthBadge({ h }: { h?: Health }) {
  if (!h) return null;
  return (
    <span class={`vz-h vz-${h.state}`} data-tip={h.msg}>
      <span class="vz-i" aria-hidden="true">{H_ICON[h.state]}</span>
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
  const fireGmail = await getFire(db, 'gmail');
  const f = c.req.query('fathom');
  const bad = Object.values(health).filter((h) => h.state === 'warn' || h.state === 'err').length;
  return c.html(
    <Layout title="Veze" active="gmail" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <b>Veze</b></>} />
      <div class="content" style="max-width:920px">
        {f === 'ok' && <Flash>Fathom je povezan. Snimci intervjua stižu sami.</Flash>}
        {f === 'off' && <Flash>Fathom je isključen.</Flash>}
        {f === 'err' && <Flash kind="err">{c.req.query('msg') ?? 'Povezivanje nije uspelo.'}</Flash>}
        {f === 'missing' && <Flash kind="err">Upiši Fathom API ključ.</Flash>}
        <div class="page-head">
          <div>
            <h1>Veze</h1>
            <div class="sub">{bad ? `${bad} ${bad === 1 ? 'veza traži' : 'veze traže'} pažnju.` : 'Sve podešene veze rade.'} Proveravam ih same svakih sat vremena i javljam notifikacijom ako nešto pukne.</div>
          </div>
          <a href="/veze" class="btn btn-line btn-sm">Proveri ponovo</a>
        </div>
        <McpPanel link={mcpTok ? `${new URL(c.req.url).origin}/mcp/${mcpTok.value}` : null} tester={(user.db ?? 'DB') !== 'DB'} />
        {(user.db ?? 'DB') === 'DB' && (
          <div class="panel" id="fire">
            <div class="panel-head"><h3>Pokreni odmah (API okidač)</h3>{fireGmail ? <span class="vz-h vz-ok"><span class="vz-i">✓</span>podešeno</span> : <span class="vz-h vz-warn"><span class="vz-i">!</span>nije podešeno</span>}</div>
            <p class="faint" style="font-size:.88rem;margin-top:0">Kad je podešeno, „Napravi prilagođen CV“ i dugme „Brza Gmail provera“ pokreću agenta odmah, umesto da čekaju jutro. URL i token dobijaš u Claude-u, u API okidaču zadatka „Jobseeker – brza Gmail provera (v2, MCP)“.</p>
            <form method="post" action="/agent/fire/gmail/setup" data-full>
              <div class="form-grid">
                <div class="field"><label>URL</label><input name="url" required value={fireGmail?.url ?? 'https://api.anthropic.com/v1/claude_code/routines/trig_01TvCAqHAqRyYPSd6t8gFRtG/fire'} /></div>
                <div class="field"><label>Token {fireGmail && <span class="faint">(ostavi prazno da zadržiš postojeći)</span>}</label><input name="token" type="password" autocomplete="off" placeholder="sk-ant-oat01-…" /></div>
              </div>
              <button class="btn btn-go btn-sm" type="submit">Sačuvaj</button>
            </form>
          </div>
        )}
        <div class="panel">
          <div class="panel-head"><h3>Gmail</h3><HealthBadge h={health.gmail} /></div>
          <HealthLine h={health.gmail} />
          <div class="faint" style="font-size:.86rem;margin-bottom:10px">Dugme „Učitaj mejlove“ na oglasu čita prepisku sa tom firmom direktno iz tvog Gmail-a, bez agenta.</div>
          <a href="/settings/gmail" class="btn btn-line btn-sm">{health.gmail.state === 'off' ? 'Podesi Gmail vezu' : 'Izmeni Gmail vezu'} →</a>
        </div>
        <CalendarConnections db={db} origin={new URL(c.req.url).origin} badge={(k) => <HealthBadge h={health[k]} />} note={(k) => <HealthLine h={health[k]} />} />
      </div>
    </Layout>,
  );
});
