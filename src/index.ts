import { maybeRunHealth } from './modules/health/service';
import { Hono } from 'hono';
import type { Env, SessionUser } from './types';
import { loadUser } from './modules/auth/middleware';
import { authRoutes } from './modules/auth/routes';
import { dashboardRoutes } from './modules/dashboard';
import { jobRoutes } from './modules/jobs/routes';
import { excludedRoutes } from './modules/excluded/routes';
import { agentRoutes } from './modules/agent/routes';
import { profileRoutes } from './modules/profile/routes';
import { settingsRoutes } from './modules/settings/routes';
import { calculatorRoutes } from './modules/calculator/routes';
import { materialsRoutes } from './modules/materials/routes';
import { talkRoutes } from './modules/talk/routes';
import { calendarRoutes } from './modules/calendar/routes';
import { contactRoutes } from './modules/contacts/routes';
import { statsRoutes } from './modules/stats/routes';
import { agentStatsRoutes } from './modules/stats/agents';
import { pushRoutes } from './modules/push/routes';
import { runNotifications } from './modules/push/service';
import { fathomRoutes } from './modules/fathom/routes';
import { rejectionRoutes } from './modules/rejections/routes';
import { platformRoutes } from './modules/platforms/routes';
import { cvRoutes } from './modules/cv/routes';
import { emailRoutes } from './modules/emails/routes';
import { searchRoutes } from './modules/profile/search';
import { notFoundPage } from './views/notfound';
import { i18n } from './lib/i18n';
import { userRoutes } from './modules/users/routes';
import { assessmentRoutes } from './modules/assessments/routes';
import { mlRoutes } from './modules/ml/routes';
import { reasonRoutes } from './modules/ml/reasons';
import { howRoutes } from './modules/how/routes';
import { howTechRoutes } from './modules/how/tech';
import { spatialRoutes } from './modules/how/spatial';
import { mlTick } from './lib/ml';
import { atsTick } from './lib/atsTick';
import { gapTick } from './lib/gapsStore';
import { onboardingRoutes, onboardingDone } from './modules/onboarding/routes';
import { dbFor, allDbs } from './lib/tenant';
import { getGroups } from './lib/groups';
import { ensureMigrated } from './lib/migrate';
import { refererPath } from './lib/safe';
import { expireFollowUps } from './modules/jobs/service';
import { mcpRoutes } from './modules/mcp/routes';
import { oauthRoutes } from './modules/mcp/oauth-routes';
import { impersonateRoutes, impGuard } from './modules/auth/impersonate';

const app = new Hono<{ Bindings: Env; Variables: { user: SessionUser | null } }>();

app.use('*', loadUser);

// Tenant switch: after sign-in, c.env.DB is the signed-in user's own database.
// The owner keeps the main database; a tester gets theirs (DB_U1..DB_U4) and never the owner's.
// Workers AI (EN prevod, AI predlozi, glasovne beleške) ostaje samo vlasniku; testeri ga koriste samo u onboardingu.
app.use('*', async (c, next) => {
  const main = c.env.DB;
  const u = c.get('user');
  if (u && u.db && u.db !== 'DB') {
    const own = dbFor(c.env, u.db);
    if (!own) return c.text('Tvoj nalog trenutno nije dostupan. Javi Alexu.', 503);
    await ensureMigrated(u.db, own).catch((e) => console.error('migracija', u.db, e));
    c.env = { ...c.env, MAIN: main, DB: own, AI: undefined, AI_ONBOARD: c.env.AI };
  } else {
    c.env = { ...c.env, MAIN: main };
  }
  if (u && c.req.method === 'GET' && !/\.[a-z0-9]+$/i.test(c.req.path)) {
    u.groups = (await getGroups(c.env.DB).catch(() => [])).map((g) => ({ id: g.id, name: g.name }));
    const grp = c.req.path === '/jobs' ? c.req.query('grp') : undefined;
    u.at = c.req.path + (grp ? `?grp=${grp}` : '');
    u.q = c.req.path === '/jobs' ? c.req.query('q') : undefined;
  }
  return next();
});
// Public links have no session: find the owning database by their secret token.
app.use('*', async (c, next) => {
  if (c.get('user')) return next();
  const p = c.req.path;
  let probe: ((db: D1Database) => Promise<unknown>) | null = null;
  const cv = p.match(/^\/cv\/([A-Za-z0-9_-]{16,})$/);
  if (cv) probe = (db) => db.prepare('SELECT 1 AS x FROM cv_links WHERE token = ?').bind(cv[1]).first();
  if (p === '/calendar.ics' && c.req.query('t')) probe = (db) => db.prepare("SELECT 1 AS x FROM app_settings WHERE key = 'ics_token' AND value = ?").bind(c.req.query('t')).first();
  if (probe) {
    for (const { key, db } of allDbs(c.env)) {
      if (key === 'DB') continue;
      if (await probe(db).catch(() => null)) {
        c.env = { ...c.env, MAIN: c.env.DB, DB: db, AI: undefined };
        break;
      }
    }
  }
  return next();
});
// Tester koji još nije završio onboarding ide na onboarding.
app.use('*', async (c, next) => {
  const u = c.get('user');
  if (!u || (u.db ?? 'DB') === 'DB') return next();
  const p = c.req.path;
  if (p.startsWith('/onboarding') || p.startsWith('/oauth/') || p.startsWith('/impersonate/') || p === '/logout' || p.startsWith('/lang/') || p.startsWith('/push/') || /\.[a-z0-9]+$/i.test(p)) return next();
  if (!(await onboardingDone(c.env.DB))) return c.redirect('/onboarding');
  return next();
});
app.use('*', i18n);

// One central auth gate (same reasoning as Loopforce: sub-app `.use('*')`
// middleware leaks into the global chain once mounted). There is no public
// API: the agent writes to D1 directly through the Cloudflare connector.
// /calendar.ics is protected by its own secret token (Google Calendar fetches it);
// /fathom/webhook by Fathom's HMAC signature.
const PUBLIC_PATHS = new Set(['/login', '/setup', '/calendar.ics', '/fathom/webhook']);
app.use('*', async (c, next) => {
  // /cv/<token>: shareable CV links (random 22-char token per link, can be switched off).
  if (PUBLIC_PATHS.has(c.req.path) || c.req.path === '/mcp' || c.req.path.startsWith('/.well-known/') || c.req.path === '/oauth/register' || c.req.path === '/oauth/token' || (c.req.path === '/oauth/authorize' && c.req.method === 'GET') || /^\/mcp\/[A-Za-z0-9_-]{24,}$/.test(c.req.path) || /^\/cv\/[A-Za-z0-9_-]{16,}$/.test(c.req.path) || /^\/invite\/[A-Za-z0-9_-]{16,}$/.test(c.req.path)) return next();
  if (!c.get('user')) {
    // "Podeli → Jobseeker" while signed out: come back to the shared link after sign-in.
    if (c.req.path === '/share') c.header('set-cookie', `js_next=${encodeURIComponent(c.req.path + '?' + new URL(c.req.url).searchParams.toString())}; Path=/; Max-Age=900; SameSite=Lax; Secure; HttpOnly`);
    return c.redirect('/login');
  }
  return next();
});
// „Uđi kao korisnik“: dok vlasnik gleda tuđi nalog, izmene su isključene dok ih ne uključi, a neke stvari uvek.
app.use('*', impGuard);

// SR/EN toggle (cookie read by the i18n middleware).
app.get('/lang/:l', (c) => {
  const l = c.req.param('l') === 'en' ? 'en' : 'sr';
  const to = refererPath(c.req.header('referer'), c.req.url, '/');
  c.header('set-cookie', `js_lang=${l}; Path=/; Max-Age=31536000; SameSite=Lax; Secure`);
  if (l === 'en') {
    // Warm the translation cache for the main pages in the background.
    const cookie = `${(c.req.header('cookie') ?? '').replace(/(?:^|;\s*)js_lang=[^;]*/g, '')}; js_lang=en`;
    const origin = new URL(c.req.url).origin;
    const pages = ['/', '/jobs', '/jobs?view=grid', '/calendar', '/materials', '/settings', '/search', '/platforms', '/stats', '/stats?tab=grafikoni', '/agent', '/agent/log', '/contacts', '/profile'];
    const warm = (async () => {
      for (const p of pages) {
        try { await app.fetch(new Request(origin + p, { headers: { cookie } }), c.env, c.executionCtx); } catch { /* ignore */ }
      }
    })();
    try { c.executionCtx.waitUntil(warm); } catch { /* local */ }
  }
  return c.redirect(to);
});

app.route('/', mcpRoutes);
app.route('/', oauthRoutes);
app.route('/', authRoutes);
app.route('/', impersonateRoutes);
app.route('/', userRoutes);
app.route('/', onboardingRoutes);
app.route('/', dashboardRoutes);
app.route('/', jobRoutes);
app.route('/', excludedRoutes);
app.route('/', agentRoutes);
app.route('/', profileRoutes);
app.route('/', settingsRoutes);
app.route('/', calculatorRoutes);
app.route('/', materialsRoutes);
app.route('/', talkRoutes);
app.route('/', assessmentRoutes);
app.route('/', mlRoutes);
app.route('/', reasonRoutes);
app.route('/', howRoutes);
app.route('/', howTechRoutes);
app.route('/', spatialRoutes);
app.route('/', calendarRoutes);
app.route('/', contactRoutes);
app.route('/', statsRoutes);
app.route('/', agentStatsRoutes);
app.route('/', pushRoutes);
app.route('/', fathomRoutes);
app.route('/', rejectionRoutes);
app.route('/', platformRoutes);
app.route('/', cvRoutes);
app.route('/', emailRoutes);
app.route('/', searchRoutes);

app.notFound((c) => notFoundPage(c));

export default {
  fetch: app.fetch,
  // Every 15 min: push notifications (status changes, interview reminders,
  // morning digest) and the daily NBS rate refresh.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    for (const { key, db } of allDbs(env)) {
      ctx.waitUntil(runNotifications(db).catch(() => null));
      ctx.waitUntil(maybeRunHealth(db).catch(() => null));
      const ready = key === 'DB' ? Promise.resolve() : ensureMigrated(key, db);
      ctx.waitUntil(ready.then(() => gapTick(db)).catch((e) => console.error('gapTick', key, e)));
      ctx.waitUntil(ready.then(() => expireFollowUps(db)).catch((e) => console.error('expireFollowUps', key, e)));
    }
    // learned "taste" model: owner database only (testers have no Workers AI)
    ctx.waitUntil(mlTick(env.DB, env.AI).catch(() => null));
    ctx.waitUntil(atsTick(env.DB).catch(() => 0));
  },
} satisfies ExportedHandler<Env>;
