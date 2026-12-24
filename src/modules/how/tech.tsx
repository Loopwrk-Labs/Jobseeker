/** "Under the hood": the technical twin of /how, for Alex as product engineer (owner only, English). */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Icon } from './routes';

type Vars = { user: SessionUser | null };
export const howTechRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

/** [icon, text]; text in `backticks` renders as code. */
type Item = [string, string];
interface Step { k: string; t: string; when: string; sys: Item[]; code: Item[]; where: [string, string][]; c: string }

const STEPS: Step[] = [
  { k: 'req', t: 'Request & tenant', when: 'Every request', c: '#64748b',
    sys: [
      ['cloud', 'One Hono app on Cloudflare Workers, Free plan: 10 ms CPU per request, so anything heavy goes to cron or a separate lazy request.'],
      ['key', '`loadUser` reads the `js_session` cookie and the session row from D1.'],
      ['db', 'Tenant switch: the owner keeps `DB`; a tester gets their own database (`DB_U1`–`DB_U4`) swapped into `c.env.DB`, with Workers AI removed.'],
      ['shield', 'One central auth gate. Public paths are an allowlist plus token routes (`/cv/<token>`, `/mcp/<token>`, `/invite/<token>`).'],
      ['globe', 'i18n is a response post-processor: EN strings come from the `i18n` table, missing ones are translated once with Workers AI (Llama 3.1 8B) and cached.'],
    ],
    code: [['code', '`src/index.ts`: middleware chain and route mounting'], ['code', '`src/modules/auth/middleware`'], ['code', '`src/lib/tenant.ts`: `dbFor`, `allDbs`'], ['code', '`src/lib/i18n.ts`'], ['db', 'Tables: `users`, `sessions`, `i18n`']],
    where: [['All pages', '/settings']] },
  { k: 'tenant', t: 'Accounts & databases', when: 'Once per tester', c: '#22b8cf',
    sys: [
      ['invite', 'An invite link creates a user bound to a free D1 slot. Testers never see the owner database.'],
      ['key', 'Passwords: PBKDF2-SHA256 with WebCrypto, 100k iterations. Lowered from 210k because it blew the Free plan CPU budget.'],
      ['gear', '`ensureMigrated` brings a tester database up to the latest migration on its first request.'],
      ['list', 'Onboarding (6 steps) writes the profile, search groups and platforms into the tester database. Workers AI is available to testers only here (`AI_ONBOARD`).'],
    ],
    code: [['code', '`src/modules/users`, `src/modules/onboarding/routes.tsx`'], ['code', '`src/lib/password.ts`, `src/lib/migrate.ts`'], ['code', '`wrangler.toml`: `[[d1_databases]]` `DB`, `DB_U1`–`DB_U4`'], ['db', 'Tables: `invites`, `users`, `app_settings`']],
    where: [['Testers', '/users']] },
  { k: 'morning', t: 'Morning agent', when: 'Weekday mornings', c: '#4f8cff',
    sys: [
      ['bot', 'Two Claude scheduled tasks: MacBook with the built-in browser (Tue and Thu 7:43) and cloud without a browser (Mon, Wed and Fri 7:20). Both talk to the app only through the Jobseeker MCP connector.'],
      ['book', 'Starts with `read_rules`: criteria per search group, Procedure, profile and lessons, all stored in the database.'],
      ['route', 'APIs and RSS first (Himalayas, Greenhouse, Lever, Ashby, Workable, job feeds), browser last.'],
      ['shield', 'Anti-blocking protocol: per-site query caps, one platform at a time, stop at the first captcha, 403 or 429.'],
      ['check', 'Batch `is_known` before opening candidates, `add_job` for new ones, `platform_checked` per platform, `log_run` with the summary.'],
      ['ban', 'Read-only on signed-in sites: no Apply, no messages, no Connects.'],
    ],
    code: [['code', 'Prompt lives in the scheduled task; rules live in the database'], ['db', 'Tables: `jobs`, `job_events`, `platforms`, `agent_runs`, `excluded`']],
    where: [['Agent', '/agent'], ['Log', '/agent/log'], ['Procedure', '/procedure'], ['Platforms', '/platforms']] },
  { k: 'mcp', t: 'Jobseeker MCP server', when: 'Every agent call', c: '#a77bff',
    sys: [
      ['plug', 'JSON-RPC over `POST /mcp/<token>`. The token is `app_settings.mcp_token` of that database, so every database has its own link.'],
      ['list', '11 tools: `read_rules`, `list_jobs`, `is_known`, `add_job`, `update_job`, `close_job`, `exclude`, `platform_checked`, `add_lesson`, `log_run`, `sql`.'],
      ['filter', '`add_job` enforces hard filters 1–7 through `checks`, catches duplicates, Excluded, Toptal and scam, rejects fit under 5 and caps fit at 6 when Serbia is unconfirmed.'],
      ['pen', '`update_job` has a column whitelist, never touches `notes` and always writes a `job_events` row.'],
      ['shield', '`sql`: one statement, no schema changes, no auth tables, no `DELETE` from jobs, `UPDATE` and `DELETE` only with `WHERE`.'],
    ],
    code: [['code', '`src/modules/mcp/routes.ts`'], ['db', 'Tables: `jobs`, `job_events`, `excluded`, `platforms`, `agent_runs`, `app_settings`']],
    where: [['Connections', '/veze'], ['Agent', '/agent']] },
  { k: 'gmail', t: 'Gmail agent', when: 'On demand (Run now)', c: '#f5a524',
    sys: [
      ['cloud', 'A Claude scheduled task in the cloud, on Sonnet 5.5, with the Gmail connector plus Jobseeker MCP.'],
      ['mail', 'Reads confirmations, invites, tests and rejections, then moves the job status and stage through `update_job`.'],
      ['thread', 'Keeps the thread on the job, adds recruiters to contacts, interviews to the calendar and tests to Tests.'],
      ['reply', 'Replies to rejections only as Gmail drafts.'],
      ['key', 'Account permissions: send, reply, forward and delete on “Always ask”; drafts need approval.'],
    ],
    code: [['code', '`src/modules/emails`, `src/modules/rejections`, `src/modules/assessments`'], ['db', 'Tables: `emails`, `contacts`, `contact_events`, `interviews`, `assessments`, `rejections`']],
    where: [['Calendar', '/calendar'], ['Tests', '/tests'], ['Contacts', '/contacts']] },
  { k: 'cron', t: 'Cron every 15 min', when: '*/15 * * * *', c: '#e8590c',
    sys: [
      ['clock', 'One cron trigger loops over all databases.'],
      ['bell', '`runNotifications`: Web Push (VAPID) for status changes, interview reminders and the morning digest after 8:00 Belgrade time.'],
      ['eye', '`maybeRunHealth`: checks the Google Calendar and Fathom connections.'],
      ['brain', 'Owner database only, `mlTick`: embeds jobs with Workers AI `bge-small-en-v1.5` (384 dims) and scores taste with k-nearest neighbours (k = 12).'],
      ['target', '`atsTick`: 4 jobs per tick, CV ↔ job keywords, stored in `jobs.ats_score` so the Kanban card does not scan text on page view.'],
    ],
    code: [['code', '`scheduled()` in `src/index.ts`'], ['code', '`src/modules/push/service.ts`, `src/modules/health/service.ts`'], ['code', '`src/lib/ml.ts`, `src/lib/atsTick.ts`, `src/lib/ats.ts`'], ['db', 'Tables: `push_subscriptions`, `ml_vectors`, `jobs`']],
    where: [['Taste model', '/ml']] },
  { k: 'ui', t: 'UI layer', when: 'Every page view', c: '#c2255c',
    sys: [
      ['layers', 'Server-rendered Hono JSX, no SPA framework. Small vanilla scripts in `public/` (Kanban drag, dropdowns, Excel-style filters).'],
      ['clock', 'Heavy panels load lazily (“What the market wants” via `/market/panel`), so the main request stays inside the CPU budget.'],
      ['file', 'Two PDF paths: `pdf-lib` in the Worker with Helvetica (fast, ATS-readable), and `cvpdf.js` in the browser with real fonts, because embedding fonts is too heavy for the Worker.'],
      ['send', 'PWA: manifest, service worker and `share_target`, which feeds “Share → Jobseeker”.'],
    ],
    code: [['code', '`src/views/layout.tsx`, `src/modules/*/routes.tsx`'], ['code', '`public/jobseeker.css`, `public/*.js`'], ['code', '`src/lib/cvpdf.ts`, `public/cvpdf.js`, `src/lib/market.ts`']],
    where: [['Today', '/'], ['Jobs', '/jobs'], ['CV & materials', '/materials']] },
  { k: 'public', t: 'Public entry points', when: 'Without a session', c: '#2b8a3e',
    sys: [
      ['link', '`/cv/<token>`: shareable CV, random 22-char token, every open logged, can be switched off.'],
      ['cal', '`/calendar.ics?t=`: calendar feed protected by `ics_token`, subscribed from a phone or Google Calendar.'],
      ['video', '`/fathom/webhook`: HMAC-SHA256 signature check, the recording attaches to the interview.'],
      ['send', '`/share`: Android share sheet and iPhone Shortcut. Signed out, a `js_next` cookie brings you back after sign-in.'],
      ['db', 'Token routes find the owning database by probing every tenant for the token.'],
    ],
    code: [['code', '`PUBLIC_PATHS` and the token probe in `src/index.ts`'], ['code', '`src/modules/cv`, `src/modules/calendar`, `src/modules/fathom`, `/share` in `src/modules/jobs/routes.tsx`'], ['db', 'Tables: `cv_links`, `cv_views`, `recordings`']],
    where: [['Share setup', '/share/setup']] },
  { k: 'ship', t: 'Deploy & migrations', when: 'On every push', c: '#0ea5e9',
    sys: [
      ['git', 'Push to `main` = deploy through Workers Builds.'],
      ['db', 'Production and preview D1: migrations by hand (the SQL plus `INSERT INTO d1_migrations`).'],
      ['gear', 'Tester databases migrate themselves; a new migration also goes into the list in `migrate.ts`. Latest: `0022_ats_score.sql`.'],
      ['flask', 'Local QA: `wrangler.qa.toml` on port 8799 with a fixed session cookie, checked with Playwright in Chrome.'],
    ],
    code: [['code', '`migrations/`'], ['code', '`src/lib/migrate.ts`: `LATEST_MIGRATION`'], ['code', '`wrangler.toml`, `wrangler.qa.toml`']],
    where: [] },
];

/** Constraints and setup around the flow. [icon, title, text, href] */
const AROUND: [string, string, string, string][] = [
  ['money', 'Free plan only', '10 ms CPU per request, Workers AI free tier, no paid services.', '#'],
  ['ban', 'Nothing is sent', 'Agents write drafts and data. Every email and application is sent by hand.', '#'],
  ['shield', 'Isolation', 'Other D1 databases are never touched. Agents cannot change the schema, users, sessions or job notes.', '#'],
  ['key', 'Account permissions', 'Cloudflare writes and Gmail send, reply and delete are on “Always ask”.', '#'],
  ['chart', 'Usage budget', 'Each morning run costs part of the weekly Claude limit; v2 is being measured.', '/agent/log'],
  ['list', 'Rules', 'Criteria, Procedure and lessons: what the agents read first.', '/procedure'],
];

/** Renders `code` spans inside a line. */
const rich = (s: string) => s.split('`').map((p, i) => (i % 2 ? <code class="hw-cd">{p}</code> : p));

howTechRoutes.get('/how/tech', (c) => {
  const user = c.get('user') as SessionUser;
  if (!(user.role === 'admin' && (user.db ?? 'DB') === 'DB')) return c.redirect('/how');
  return c.html(
    <Layout title="Under the hood" active="how" user={user}>
      <Topbar crumb={<><a href="/how">Kako radi</a> / <b>Under the hood</b></>} />
      {raw('<!--noi18n-->')}
      <div class="content dz mt">
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Under the hood</div>
            <h1>From request to deploy, in 9 steps</h1>
            <p class="dz-lede">How Jobseeker is built: one Worker, one D1 database per user, two Claude agents over MCP and a cron that does the heavy lifting. Click a step to see what happens and where it lives in the code.</p>
          </div>
        </header>
        <div class="hw-legend"><span><i class="a"></i>what happens</span><span><i class="y"></i>where in code</span></div>
        <ol class="hw-flow" role="tablist">
          {STEPS.map((s, i) => (
            <li>
              <button type="button" class={`hw-node${i === 0 ? ' on' : ''}`} data-k={s.k} style={`--c:${s.c}`} role="tab" aria-selected={i === 0 ? 'true' : 'false'}>
                <span class="hw-n">{i + 1}</span>
                <span class="hw-t">{s.t}</span>
                <span class="hw-w">{s.when}</span>
              </button>
            </li>
          ))}
        </ol>
        {STEPS.map((s, i) => (
          <section class="hw-card" data-k={s.k} hidden={i !== 0} style={`--c:${s.c}`} role="tabpanel">
            <div class="hw-head"><span class="hw-n">{i + 1}</span><h2>{s.t}</h2><span class="faint">{s.when}</span></div>
            <div class="hw-cols">
              <div class="hw-col a"><div class="dz-h">What happens</div><ul class="hw-ul">{s.sys.map(([k, x]) => <li><Icon k={k} /><span>{rich(x)}</span></li>)}</ul></div>
              <div class="hw-col y"><div class="dz-h">Where in code</div><ul class="hw-ul">{s.code.map(([k, x]) => <li><Icon k={k} /><span>{rich(x)}</span></li>)}</ul></div>
            </div>
            {s.where.length > 0 && <div class="hw-where"><span class="faint">In the app:</span>{s.where.map(([l, h]) => <a href={h} class="btn btn-line btn-sm">{l} →</a>)}</div>}
            <div class="hw-nav">
              {i > 0 && <button type="button" class="btn btn-line btn-sm" data-go={STEPS[i - 1].k}>← {STEPS[i - 1].t}</button>}
              {i < STEPS.length - 1 && <button type="button" class="btn btn-go btn-sm" data-go={STEPS[i + 1].k} style="margin-left:auto">{STEPS[i + 1].t} →</button>}
            </div>
          </section>
        ))}
        <div class="mt-sec-h"><h2>Around it</h2><span class="faint">constraints every part of the system respects</span></div>
        <div class="hw-tools">
          {AROUND.map(([k, t, d, h]) => h === '#' ? <div class="hw-tool"><Icon k={k} /><b>{t}</b><span class="faint">{d}</span></div> : <a href={h} class="hw-tool"><Icon k={k} /><b>{t}</b><span class="faint">{d}</span></a>)}
        </div>
        <p class="faint" style="font-size:.84rem;margin:0">The user-facing version of this flow is on <a href="/how">How it works</a>.</p>
      </div>
      {raw('<!--/noi18n-->')}
      {raw(`<script>(function(){function show(k){document.querySelectorAll('.hw-node').forEach(function(b){var on=b.dataset.k===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',on?'true':'false');});document.querySelectorAll('.hw-card').forEach(function(c){c.hidden=c.dataset.k!==k;});try{history.replaceState(null,'','#'+k)}catch(e){}}document.addEventListener('click',function(e){var b=e.target.closest('.hw-node,[data-go]');if(!b)return;show(b.dataset.k||b.dataset.go);});document.addEventListener('keydown',function(e){if(!/Arrow(Left|Right)/.test(e.key)||/INPUT|TEXTAREA/.test(document.activeElement.tagName))return;var n=[].slice.call(document.querySelectorAll('.hw-node'));var i=n.findIndex(function(b){return b.classList.contains('on')});i=Math.max(0,Math.min(n.length-1,i+(e.key==='ArrowRight'?1:-1)));show(n[i].dataset.k);});if(location.hash)show(location.hash.slice(1));})();</script>`)}
    </Layout>,
  );
});
