import { Hono } from 'hono';
import type { Env, SessionUser, RunRow, JobRow } from '../types';
import { STATUSES, STATUS_LABEL, STATUS_COLOR } from '../types';
import { Layout, Topbar } from '../views/layout';
import { fmtDate, fmtDateTime, Flash } from '../views/helpers';
import { statusCounts, followUpsDue, listJobs, setStatus, addEvent } from './jobs/service';
import { upcomingInterviews } from './calendar/service';
import { fmtWhen } from '../lib/tz';
import { vocative } from '../lib/vocative';

type Vars = { user: SessionUser | null };
export const dashboardRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

type Kind = 'apply' | 'iv' | 'follow' | 'todo' | 'rej' | 'review';
const KIND_LABEL: Record<Kind, string> = { apply: 'Prijava', iv: 'Intervju', follow: 'Follow-up', todo: 'Zadatak', rej: 'Odbijenica', review: 'Novi oglasi' };

interface Action {
  key?: string; // set when the card can be marked done from Danas
  kind: Kind;
  title: string;
  sub?: string;
  href: string;
  cta: string;
  primary?: boolean;
  urgent?: boolean;
}

const BG = 'Europe/Belgrade';
const daysSince = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).getTime()) / 86400e3)) : 0);
const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};
const names = (jobs: JobRow[], max = 3) => jobs.slice(0, max).map((j) => j.company).join(', ') + (jobs.length > max ? ` i još ${jobs.length - max}` : '');

function ActionCard({ a }: { a: Action }) {
  return (
    <div class={`dn-card k-${a.kind}${a.urgent ? ' urgent' : ''}`}>
      <span class={`dn-kind k-${a.kind}`}>{KIND_LABEL[a.kind]}</span>
      <div class="dn-body">
        <div class="dn-title">{a.title}</div>
        {a.sub && <div class="dn-sub">{a.sub}</div>}
      </div>
      <a href={a.href} class={`btn btn-sm ${a.primary ? 'btn-go' : 'btn-line'}`}>{a.cta}</a>
      {a.key && (
        <form method="post" action="/danas/done" class="dn-done">
          <input type="hidden" name="key" value={a.key} />
          <button type="submit" title="Označi kao završeno" aria-label="Označi kao završeno">✓</button>
        </form>
      )}
    </div>
  );
}

const DONE_KEY = 'danas_done';
async function getDismissed(db: D1Database): Promise<Record<string, string>> {
  const r = await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(DONE_KEY).first<{ value: string }>();
  try {
    const all = JSON.parse(r?.value ?? '{}') as Record<string, string>;
    const cutoff = new Date(Date.now() - 30 * 86400e3).toISOString();
    return Object.fromEntries(Object.entries(all).filter(([, at]) => at > cutoff));
  } catch {
    return {};
  }
}

function Donut({ counts }: { counts: Record<string, number> }) {
  const parts = STATUSES.map((s) => ({ s, n: counts[s] ?? 0 })).filter((p) => p.n > 0);
  const total = parts.reduce((a, p) => a + p.n, 0);
  if (!total) return null;
  const R = 42, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <div class="dn-donut">
      <svg viewBox="0 0 110 110" role="img" aria-label="Oglasi po fazama">
        {parts.map((p) => {
          const len = (p.n / total) * C;
          const el = <circle cx="55" cy="55" r={R} fill="none" stroke={STATUS_COLOR[p.s]} stroke-width="16" stroke-dasharray={`${Math.max(len - 1.5, 0.5)} ${C}`} stroke-dashoffset={-off} transform="rotate(-90 55 55)"><title>{STATUS_LABEL[p.s]}: {p.n}</title></circle>;
          off += len;
          return el;
        })}
        <text x="55" y="53" text-anchor="middle" class="dn-donut-n">{total}</text>
        <text x="55" y="68" text-anchor="middle" class="dn-donut-l">oglasa</text>
      </svg>
    </div>
  );
}

// "✓" on a Danas card: do the real thing where there is one, otherwise hide the card.
dashboardRoutes.post('/danas/done', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const key = String((await c.req.parseBody()).key ?? '');
  const [kind, ref] = key.split(':');
  const id = Number(ref);
  const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: BG, ...o }).format(new Date());
  const stamp = `${part({ day: '2-digit' })}.${part({ month: '2-digit' })}. (${part({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })})`;
  if (kind === 'todo' && id) {
    const prev = await db.prepare('SELECT todo FROM jobs WHERE id = ?').bind(id).first<{ todo: string | null }>();
    await db.prepare("UPDATE jobs SET todo = NULL, todo_due = NULL, updated_at = datetime('now') WHERE id = ?").bind(id).run();
    await addEvent(db, id, user.name, `Urađeno: ${prev?.todo ?? 'zadatak'}.`);
  } else if (kind === 'follow' && id) {
    await db
      .prepare("UPDATE jobs SET follow_up_on = date('now','+10 days'), next_step = COALESCE(next_step || char(10), '') || ?, updated_at = datetime('now') WHERE id = ?")
      .bind(`${stamp}: Follow-up poslat (označeno na Danas). Sledeći za 10 dana.`, id)
      .run();
    await addEvent(db, id, user.name, 'Follow-up poslat.');
  } else if (kind === 'rej' && id) {
    await db.prepare("UPDATE rejections SET reply_status = 'sent', updated_at = datetime('now') WHERE job_id = ?").bind(id).run();
    await addEvent(db, id, user.name, 'Odgovor na odbijenicu poslat.');
  } else if (kind === 'apply' && id) {
    await setStatus(db, id, 'applied', user.name);
  }
  if (['iv', 'applyday', 'reviewday', 'rej', 'apply'].includes(kind)) {
    const cur = await getDismissed(db);
    cur[key] = new Date().toISOString();
    await db
      .prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
      .bind(DONE_KEY, JSON.stringify(cur))
      .run();
  }
  return c.redirect(`/?done=${kind === 'follow' ? 'follow' : 'ok'}`);
});

dashboardRoutes.get('/', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const weekAgo = new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10);
  const [counts, due, ready, ivs, lastRun, todos, rejs, week] = await Promise.all([
    statusCounts(db),
    followUpsDue(db),
    listJobs(db, { status: ['ready'] }),
    upcomingInterviews(db, 10),
    db.prepare('SELECT * FROM agent_runs ORDER BY started_at DESC, id DESC LIMIT 1').first<RunRow>(),
    db
      .prepare("SELECT id, company, title, todo, todo_due FROM jobs WHERE todo IS NOT NULL AND todo <> '' AND status NOT IN ('rejected') ORDER BY todo_due IS NULL, todo_due LIMIT 5")
      .all<{ id: number; company: string; title: string; todo: string; todo_due: string | null }>(),
    db
      .prepare("SELECT r.job_id, r.generic, j.company, j.title FROM rejections r JOIN jobs j ON j.id = r.job_id WHERE r.reply_status = 'draft' ORDER BY r.updated_at DESC LIMIT 3")
      .all<{ job_id: number; generic: number; company: string; title: string }>(),
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM jobs WHERE applied_at >= ?1) AS applied,
           (SELECT COUNT(*) FROM jobs WHERE found_at >= ?1) AS found,
           (SELECT COUNT(*) FROM interviews WHERE substr(starts_at,1,10) >= ?1 AND substr(starts_at,1,10) <= date('now','+7 days')) AS ivs,
           (SELECT COUNT(*) FROM rejections WHERE created_at >= ?1) AS rej`,
      )
      .bind(weekAgo)
      .first<{ applied: number; found: number; ivs: number; rej: number }>(),
  ]);

  const f = c.req.query('fired');
  const firedMsg = f === 'ok' ? (c.req.query('w') === 'gmail' ? 'Brza Gmail provera je pokrenuta. Rezime stiže kao notifikacija.' : 'Agent je pokrenut na tvom MacBooku.') : null;
  const doneMsg = c.req.query('done') === 'follow' ? 'Podsetnik pomeren za 10 dana.' : c.req.query('done') ? 'Označeno kao završeno.' : null;
  const firedErr = f === 'err' ? c.req.query('msg') ?? 'Pokretanje nije uspelo.' : null;

  const today = new Date().toISOString().slice(0, 10);
  const dismissed = await getDismissed(db);
  // What needs Alex today, most time-critical first.
  const all: Action[] = [];
  const actions = all;
  const soon = ivs.filter((r) => new Date(r.starts_at).getTime() < Date.now() + 3 * 86400e3);
  for (const r of soon) {
    actions.push({
      kind: 'iv',
      title: `${fmtWhen(r.starts_at)} · ${r.company ?? r.title ?? 'Intervju'}${r.with_whom ? `, razgovor sa ${r.with_whom}` : ''}`,
      sub: r.brief_status === 'ready' ? 'Brief je spreman' : r.brief_status === 'requested' ? 'Brief je zatražen, agent ga pravi' : 'Brief još nije napravljen',
      key: `iv:${r.id}`,
      href: r.job_id ? `/jobs/${r.job_id}?tab=intervjui` : '/calendar',
      cta: r.brief_status === 'ready' ? 'Otvori brief' : 'Otvori',
      primary: true,
      urgent: new Date(r.starts_at).getTime() < Date.now() + 86400e3,
    });
  }
  if (ready.length) {
    actions.push({
      kind: 'apply',
      title: `${ready.length} ${plural(ready.length, 'oglas je spreman', 'oglasa su spremna', 'oglasa je spremno')} za prijavu`,
      sub: names(ready),
      key: ready.length === 1 ? `apply:${ready[0].id}` : `applyday:${today}`,
      href: ready.length === 1 ? `/jobs/${ready[0].id}` : '/jobs?status=ready',
      cta: 'Pregledaj',
      primary: true,
    });
  }
  for (const t of todos.results ?? []) {
    const late = t.todo_due && t.todo_due < new Date().toISOString().slice(0, 10);
    actions.push({ kind: 'todo', title: t.todo, sub: `${t.company}${t.todo_due ? ` · ${late ? 'kasni, rok je bio' : 'rok'} ${fmtDate(t.todo_due)}` : ''}`, href: `/jobs/${t.id}`, cta: 'Otvori', urgent: !!late, key: `todo:${t.id}` });
  }
  for (const j of due.slice(0, 3)) {
    const d = daysSince(j.applied_at);
    actions.push({ kind: 'follow', title: `${j.company} · ${d} ${plural(d, 'dan', 'dana', 'dana')} bez odgovora`, sub: j.title, href: `/jobs/${j.id}`, cta: 'Otvori', key: `follow:${j.id}` });
  }
  if (due.length > 3) actions.push({ kind: 'follow', title: `Još ${due.length - 3} follow-up-a na redu`, href: '/jobs?status=applied', cta: 'Svi' });
  for (const r of rejs.results ?? []) {
    actions.push({ kind: 'rej', title: `${r.company} · ${r.generic ? 'generička poruka' : 'odbijenica'}`, sub: 'Odgovor je napisan i čeka tebe', href: `/jobs/${r.job_id}`, cta: 'Pogledaj', key: `rej:${r.job_id}` });
  }
  const reviewN = counts.review ?? 0;
  if (reviewN) actions.push({ kind: 'review', title: `${reviewN} ${plural(reviewN, 'oglas čeka', 'oglasa čekaju', 'oglasa čeka')} tvoj pregled`, sub: 'Agent ih je našao i proverio', href: '/jobs?status=review', cta: 'Pregledaj', key: `reviewday:${today}` });

  const visible = all.filter((a) => !a.key || !dismissed[a.key]);
  actions.length = 0;
  actions.push(...visible);
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: BG }).format(now));
  const greet = hour < 12 ? 'Dobro jutro' : hour < 18 ? 'Dobar dan' : 'Dobro veče';
  let day = new Intl.DateTimeFormat('sr-Latn-RS', { weekday: 'long', day: 'numeric', month: 'long', timeZone: BG }).format(now);
  day = day.charAt(0).toUpperCase() + day.slice(1);
  const n = actions.length;
  const runAge = lastRun ? daysSince(lastRun.started_at) : null;

  return c.html(
    <Layout title="Danas" active="dashboard" user={user}>
      <Topbar />
      <div class="content dn">
        {firedMsg && <Flash>{firedMsg}</Flash>}
        {doneMsg && <Flash>{doneMsg}</Flash>}
        {firedErr && <Flash kind="err">{firedErr}</Flash>}
        <div class="page-head">
          <div>
            <h1>{greet}, {vocative(user.name.split(' ')[0])}</h1>
            <div class="sub">{day} · {n === 0 ? 'ništa ne čeka tebe' : `${n} ${plural(n, 'stvar', 'stvari', 'stvari')} za danas`}</div>
          </div>
        </div>

        <div class={`dn-agent${runAge != null && runAge > 1 ? ' stale' : ''}`}>
          <span class="dn-dot" aria-hidden="true"></span>
          <div class="dn-agent-t">
            {lastRun ? (
              <>
                Agent je radio <b>{fmtDateTime(lastRun.started_at)}</b>: {lastRun.added} {plural(lastRun.added, 'novi oglas', 'nova oglasa', 'novih oglasa')}, {lastRun.updated} {plural(lastRun.updated, 'promena', 'promene', 'promena')} statusa, {lastRun.drafts} {plural(lastRun.drafts, 'draft', 'drafta', 'draftova')}.
                {' '}<a href="/agent/log" class="dn-link">Dnevnik →</a>
              </>
            ) : (
              <>Agent još nije radio. Prvo pokretanje je sledećeg radnog dana u 7:43.</>
            )}
          </div>
        </div>

        <div class="dn-grid">
          <section>
            <div class="dn-h">Za tebe danas</div>
            {n === 0 ? (
              <div class="dn-empty">Sve je pod kontrolom. Agent javlja kad se pojavi nešto novo.</div>
            ) : (
              <div class="dn-list">{actions.map((a) => <ActionCard a={a} />)}</div>
            )}
            {ivs.length > soon.length && (
              <div class="dn-more">
                Kasnije: {ivs.slice(soon.length, soon.length + 3).map((r, i) => <>{i > 0 && ' · '}<a href={r.job_id ? `/jobs/${r.job_id}?tab=intervjui` : '/calendar'}>{r.company ?? r.title} {fmtWhen(r.starts_at)}</a></>)}
              </div>
            )}
          </section>
          <aside class="dn-side">
            <div class="dn-h">Ova nedelja</div>
            <div class="dn-box">
              <div class="dn-stat"><span>Prijave</span><b>{week?.applied ?? 0}</b></div>
              <div class="dn-stat"><span>Intervjui</span><b>{week?.ivs ?? 0}</b></div>
              <div class="dn-stat"><span>Novi oglasi</span><b>{week?.found ?? 0}</b></div>
              <div class="dn-stat"><span>Odbijenice</span><b>{week?.rej ?? 0}</b></div>
              <a href="/stats" class="dn-link">Statistika →</a>
            </div>
            <div class="dn-box">
              <div class="dn-box-h">Pipeline</div>
              <Donut counts={counts} />
              {STATUSES.map((s) => (
                <a href={`/jobs?status=${s}`} class="dn-pipe" style={`--pc:${STATUS_COLOR[s]}`}>
                  <span><i></i>{STATUS_LABEL[s]}</span>
                  <b>{counts[s] ?? 0}</b>
                </a>
              ))}
            </div>
          </aside>
        </div>
      </div>
    </Layout>,
  );
});
