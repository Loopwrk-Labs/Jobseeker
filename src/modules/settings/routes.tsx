import { Hono } from 'hono';
import type { Env, SessionUser, Theme } from '../../types';
import { Layout, Topbar } from '../../views/layout';

type Vars = { user: SessionUser | null };
export const settingsRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const GROUPS: { h: string; items: [string, string, string][] }[] = [
  {
    h: 'Pretraga i agent',
    items: [
      ['/search', 'Pretraga po stubovima', 'Head/Senior, Mid, Junior ops: uloge, ocena, upiti i izvori.'],
      ['/profile', 'Profil i postupak', 'Tvoj profil i kako agent popunjava podatke.'],
      ['/agent', 'Agent', 'Šta radi, raspored i pokretanje van rasporeda.'],
      ['/agent/log', 'Dnevnik agenta', 'Svako pokretanje: šta je našao, promenio i pripremio.'],
      ['/platforms', 'Platforme', 'Gde agent traži, nalozi i pristup.'],
      ['/settings/gmail', 'Gmail veza', 'Dugme „Učitaj mejlove“ na oglasu, bez agenta.'],
      ['/excluded', 'Izbačeni oglasi', 'Oglasi koje agent više ne vraća.'],
    ],
  },
  {
    h: 'Alati',
    items: [
      ['/contacts', 'Kontakti', 'Recruiteri i ljudi u firmama.'],
      ['/stats', 'Statistika', 'Kako ide pretraga kroz vreme.'],
      ['/calculator', 'Kalkulator plate', 'Bruto, neto i poređenje ponuda.'],
    ],
  },
];

settingsRoutes.get('/settings', async (c) => {
  const user = c.get('user') as SessionUser;
  return c.html(
    <Layout title="Podešavanja" active="settings" user={user}>
      <Topbar crumb={<b>Podešavanja</b>} />
      <div class="content">
        <div class="page-head"><div><h1>Podešavanja</h1><div class="sub">Sve što ne radiš svaki dan, na jednom mestu.</div></div></div>
        {GROUPS.map((g) => (
          <section class="set-group">
            <div class="dn-h">{g.h}</div>
            <div class="set-grid">
              {g.items.map(([href, t, d]) => (
                <a href={href} class="set-card">
                  <b>{t}</b>
                  <span>{d}</span>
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
    await c.env.DB.prepare('UPDATE users SET theme = ? WHERE id = ?').bind(theme, user.id).run();
  }
  let target = '/';
  try {
    const ref = new URL(c.req.header('Referer') ?? '');
    if (ref.host === new URL(c.req.url).host) target = ref.pathname + ref.search + ref.hash;
  } catch { /* missing or malformed Referer */ }
  return c.redirect(target);
});
