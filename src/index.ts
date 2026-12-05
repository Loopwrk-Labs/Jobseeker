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
import { calendarRoutes } from './modules/calendar/routes';
import { contactRoutes } from './modules/contacts/routes';
import { statsRoutes } from './modules/stats/routes';
import { pushRoutes } from './modules/push/routes';
import { runNotifications } from './modules/push/service';
import { fathomRoutes } from './modules/fathom/routes';
import { rejectionRoutes } from './modules/rejections/routes';
import { platformRoutes } from './modules/platforms/routes';
import { cvRoutes } from './modules/cv/routes';
import { emailRoutes } from './modules/emails/routes';
import { searchRoutes } from './modules/profile/search';
import { mailSyncRoutes } from './modules/emails/sync';
import { notFoundPage } from './views/notfound';
import { i18n } from './lib/i18n';

const app = new Hono<{ Bindings: Env; Variables: { user: SessionUser | null } }>();

app.use('*', loadUser);
app.use('*', i18n);

// One central auth gate (same reasoning as Loopforce: sub-app `.use('*')`
// middleware leaks into the global chain once mounted). There is no public
// API: the agent writes to D1 directly through the Cloudflare connector.
// /calendar.ics is protected by its own secret token (Google Calendar fetches it);
// /fathom/webhook by Fathom's HMAC signature.
const PUBLIC_PATHS = new Set(['/login', '/setup', '/calendar.ics', '/fathom/webhook']);
app.use('*', async (c, next) => {
  // /cv/<token>: shareable CV links (random 22-char token per link, can be switched off).
  if (PUBLIC_PATHS.has(c.req.path) || /^\/cv\/[A-Za-z0-9_-]{16,}$/.test(c.req.path)) return next();
  if (!c.get('user')) return c.redirect('/login');
  return next();
});

// SR/EN toggle (cookie read by the i18n middleware).
app.get('/lang/:l', (c) => {
  const l = c.req.param('l') === 'en' ? 'en' : 'sr';
  const back = c.req.header('referer');
  const to = back && new URL(back).host === new URL(c.req.url).host ? new URL(back).pathname + new URL(back).search : '/';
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

app.route('/', authRoutes);
app.route('/', dashboardRoutes);
app.route('/', jobRoutes);
app.route('/', excludedRoutes);
app.route('/', agentRoutes);
app.route('/', profileRoutes);
app.route('/', settingsRoutes);
app.route('/', calculatorRoutes);
app.route('/', materialsRoutes);
app.route('/', calendarRoutes);
app.route('/', contactRoutes);
app.route('/', statsRoutes);
app.route('/', pushRoutes);
app.route('/', fathomRoutes);
app.route('/', rejectionRoutes);
app.route('/', platformRoutes);
app.route('/', cvRoutes);
app.route('/', emailRoutes);
app.route('/', searchRoutes);
app.route('/', mailSyncRoutes);

app.notFound((c) => notFoundPage(c));

export default {
  fetch: app.fetch,
  // Every 15 min: push notifications (status changes, interview reminders,
  // morning digest) and the daily NBS rate refresh.
  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext) {
    ctx.waitUntil(runNotifications(env.DB));
    ctx.waitUntil(maybeRunHealth(env.DB).catch(() => null));
  },
} satisfies ExportedHandler<Env>;
