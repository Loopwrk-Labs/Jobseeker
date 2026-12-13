import { Hono } from 'hono';
import type { Env, SessionUser, RunRow, JobRow } from '../types';
import { STATUS_LABEL, STATUS_COLOR } from '../types';
import { Layout, Topbar } from '../views/layout';
import { fmtDate, fmtDateTime, Flash } from '../views/helpers';
import { statusCounts, followUpsDue, listJobs, setStatus, addEvent } from './jobs/service';
import { upcomingInterviews } from './calendar/service';
import { fmtWhen } from '../lib/tz';
import { addDaysISO, todayISO } from '../lib/format';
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
/** Job links open in the side panel, so Esc brings you straight back to Danas. */
const peek = (href: string, title: string) => (/^\/jobs\/\d+/.test(href) ? { 'data-panel': '.content', 'data-panel-wide': '', 'data-panel-title': title } : {});
const names = (jobs: JobRow[], max = 3) => jobs.slice(0, max).map((j) => j.company).join(', ') + (jobs.length > max ? ` i još ${jobs.length - max}` : '');

function ActionCard({ a }: { a: Action }) {
  return (
    <div class={`dn-card k-${a.kind}${a.urgent ? ' urgent' : ''}`}>
      <span class={`dn-kind k-${a.kind}`}>{KIND_LABEL[a.kind]}</span>
      <div class="dn-body">
        <div class="dn-title">{a.title}</div>
        {a.sub && <div class="dn-sub">{a.sub}</div>}
      </div>
      <a href={a.href} class={`btn btn-sm ${a.primary ? 'btn-go' : 'btn-line'}`} {...peek(a.href, a.title)}>{a.cta}</a>
      {a.key && (
        <form method="post" action="/danas/done" class="dn-done">
          <input type="hidden" name="key" value={a.key} />
          <button type="submit" data-tip="Označi kao završeno" aria-label="Označi kao završeno">✓</button>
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

// "✓" on a Danas card: do the real thing where there is one, otherwise hide the card.
dashboardRoutes.post('/danas/goal', async (c) => {
  const b = await c.req.parseBody();
  const g = Math.max(0, Math.min(50, Math.round(Number(b.goal) || 0)));
  await c.env.DB.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('weekly_goal', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(String(g)).run();
  return c.redirect('/');
});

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
      // Same rule as the agent and the job page: next follow-up in 7 Belgrade days, and the sent draft is cleared.
      .prepare("UPDATE jobs SET follow_up_on = ?, follow_up_text = NULL, follow_up_subject = NULL, follow_up_to = NULL, next_step = COALESCE(next_step || char(10), '') || ?, updated_at = datetime('now') WHERE id = ?")
      .bind(addDaysISO(todayISO(), 7), `${stamp}: Follow-up poslat (označeno na Danas). Sledeći za 7 dana.`, id)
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
  const twoWeeksAgo = new Date(Date.now() - 14 * 86400e3).toISOString().slice(0, 10);
  // Nedeljni cilj (Faza B): prijave od ponedeljka
  // Monday of the current Belgrade week (correct in summer time too).
  const todayB = todayISO();
  const monday = addDaysISO(todayB, -((new Date(todayB + 'T12:00:00Z').getUTCDay() + 6) % 7));
  const [goalRow, appliedWeek] = await Promise.all([
    db.prepare("SELECT value FROM app_settings WHERE key = 'weekly_goal'").first<{ value: string }>(),
    db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE applied_at >= ?').bind(monday).first<{ n: number }>(),
  ]);
  const goal = Math.max(0, Number(goalRow?.value ?? 5) || 0);
  const doneWeek = appliedWeek?.n ?? 0;
  const [counts, due, ready, ivs, lastRun, todos, rejs, week, prev, funnel] = await Promise.all([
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
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM jobs WHERE applied_at >= ?1 AND applied_at < ?2) AS applied,
           (SELECT COUNT(*) FROM jobs WHERE found_at >= ?1 AND found_at < ?2) AS found,
           (SELECT COUNT(*) FROM interviews WHERE substr(starts_at,1,10) >= ?1 AND substr(starts_at,1,10) < ?2) AS ivs,
           (SELECT COUNT(*) FROM rejections WHERE created_at >= ?1 AND created_at < ?2) AS rej`,
      )
      .bind(twoWeeksAgo, weekAgo)
      .first<{ applied: number; found: number; ivs: number; rej: number }>(),
    // Tok prijava od početka. Oglasi koje je Alex sam odbacio (izbačeni, ili „Odbijeno“ bez prijave) ne ulaze.
    db
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM jobs WHERE applied_at IS NOT NULL) AS sent,
           (SELECT COUNT(*) FROM jobs j WHERE applied_at IS NOT NULL AND (status IN ('interview','offer') OR EXISTS (SELECT 1 FROM interviews i WHERE i.job_id = j.id))) AS iv,
           (SELECT COUNT(*) FROM jobs WHERE status = 'offer') AS offer,
           (SELECT COUNT(*) FROM jobs WHERE status = 'rejected' AND applied_at IS NOT NULL) AS rejected`,
      )
      .first<{ sent: number; iv: number; offer: number; rejected: number }>(),
  ]);

  const f = c.req.query('fired');
  const firedMsg = f === 'ok' ? (c.req.query('w') === 'gmail' ? 'Brza Gmail provera je pokrenuta. Rezime stiže kao notifikacija.' : 'Agent je pokrenut na tvom MacBooku.') : null;
  const welcome = c.req.query('welcome') ? 'Tvoj Jobseeker je spreman. Dodaj prvi oglas u Oglasi → Dodaj oglas. Povezivanje tvog AI agenta stiže uskoro.' : null;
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

  const [next, ...rest] = actions;
  const lede = (() => {
    const parts: string[] = [];
    const ivToday = soon.filter((r) => new Date(r.starts_at).getTime() < Date.now() + 86400e3).length;
    if (ivToday) parts.push(`${ivToday} ${plural(ivToday, 'intervju', 'intervjua', 'intervjua')} u naredna 24 sata`);
    if (ready.length) parts.push(`${ready.length} ${plural(ready.length, 'prijava je spremna', 'prijave su spremne', 'prijava je spremno')} za slanje`);
    if (due.length) parts.push(`${due.length} ${plural(due.length, 'follow-up čeka', 'follow-upa čekaju', 'follow-upa čeka')}`);
    const t = (todos.results ?? []).length;
    if (t) parts.push(`${t} ${plural(t, 'zadatak', 'zadatka', 'zadataka')}`);
    if (!parts.length) return 'Ništa ne čeka tebe. Agent javlja čim se pojavi nešto novo.';
    return parts.length === 1 ? `Danas: ${parts[0]}.` : `Danas: ${parts.slice(0, -1).join(', ')} i ${parts[parts.length - 1]}.`;
  })();
  const pipe = (['review', 'ready', 'applied', 'interview', 'offer'] as const).map((s) => ({ s, n: counts[s] ?? 0 }));
  const pipeTotal = pipe.reduce((x, p) => x + p.n, 0);
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const delta = (cur: number, was: number) => (cur === was ? <span class="dz-d">isto kao prošle</span> : <span class={`dz-d ${cur > was ? 'up' : 'down'}`}>{cur > was ? '▲' : '▼'} {Math.abs(cur - was)} od prošle</span>);
  const stats: [string, number, number, string][] = [
    ['Prijave', week?.applied ?? 0, prev?.applied ?? 0, '/jobs?status=applied'],
    ['Intervjui', week?.ivs ?? 0, prev?.ivs ?? 0, '/calendar'],
    ['Novi oglasi', week?.found ?? 0, prev?.found ?? 0, '/jobs?status=review'],
    ['Odbijenice', week?.rej ?? 0, prev?.rej ?? 0, '/jobs?status=rejected'],
  ];

  return c.html(
    <Layout title="Danas" active="dashboard" user={user}>
      <Topbar />
      <div class="content dz">
        {firedMsg && <Flash>{firedMsg}</Flash>}
        {doneMsg && <Flash>{doneMsg}</Flash>}
        {welcome && <Flash>{welcome}</Flash>}
        {firedErr && <Flash kind="err">{firedErr}</Flash>}

        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">{day}</div>
            <h1>{greet}, <span data-pii>{vocative(user.name.split(' ')[0])}</span></h1>
            <p class="dz-lede">{lede}</p>
          </div>
          <a href="/agent/log" class={`dz-agent${runAge != null && runAge > 1 ? ' stale' : ''}`} data-tip={lastRun ? `Poslednje pokretanje: ${lastRun.added} novih oglasa, ${lastRun.updated} promena, ${lastRun.drafts} draftova. Klik otvara dnevnik.` : 'Agent još nije radio.'}>
            <span class="dz-dot" aria-hidden="true"></span>
            <span>{lastRun ? <>Agent · <b>{fmtDateTime(lastRun.started_at)}</b> · {lastRun.added} {plural(lastRun.added, 'nov', 'nova', 'novih')}</> : 'Agent još nije radio'}</span>
          </a>
        </header>

        {goal > 0 && (
          <div class="dz-goal" data-tip="Prijave poslate od ponedeljka">
            <span>Ova nedelja: <b>{doneWeek} / {goal}</b> {plural(goal, 'prijava', 'prijave', 'prijava')}{doneWeek >= goal ? ' ✓' : ''}</span>
            <span class="dz-goal-bar"><span style={`width:${Math.min(100, Math.round((doneWeek / goal) * 100))}%`}></span></span>
            <form method="post" action="/danas/goal" data-full><label class="faint" style="font-size:.8rem">cilj</label><input name="goal" type="number" min="0" max="50" value={String(goal)} /><button class="btn btn-line btn-sm" type="submit">OK</button></form>
          </div>
        )}

        {next && (
          <section class={`dz-next k-${next.kind}${next.urgent ? ' urgent' : ''}`}>
            <div class="dz-next-l">
              <span class="dz-next-k">Prvo ovo · {KIND_LABEL[next.kind]}</span>
              <div class="dz-next-t">{next.title}</div>
              {next.sub && <div class="dz-next-s">{next.sub}</div>}
            </div>
            <div class="dz-next-a">
              <a href={next.href} class="btn btn-go" {...peek(next.href, next.title)}>{next.cta} →</a>
              {next.key && (
                <form method="post" action="/danas/done" class="dn-done">
                  <input type="hidden" name="key" value={next.key} />
                  <button type="submit" data-tip="Označi kao završeno" aria-label="Označi kao završeno">✓</button>
                </form>
              )}
            </div>
          </section>
        )}

        <div class="dz-grid">
          <section>
            <div class="dz-h">{next ? 'Posle toga' : 'Za danas'}{rest.length > 0 && <span class="dz-n">{rest.length}</span>}</div>
            {!next ? (
              <div class="dn-empty">Sve je pod kontrolom. Agent javlja kad se pojavi nešto novo.</div>
            ) : rest.length === 0 ? (
              <div class="dz-quiet">Samo to za danas.</div>
            ) : (
              <div class="dn-list">{rest.map((a) => <ActionCard a={a} />)}</div>
            )}
            {ivs.length > soon.length && (
              <div class="dz-later">
                <div class="dz-h">Kasnije</div>
                {ivs.slice(soon.length, soon.length + 4).map((r) => (
                  <a href={r.job_id ? `/jobs/${r.job_id}?tab=intervjui` : '/calendar'} class="dz-later-r" {...peek(r.job_id ? `/jobs/${r.job_id}` : '', r.company ?? r.title ?? 'Intervju')}><span>{r.company ?? r.title}</span><span class="faint">{fmtWhen(r.starts_at)}</span></a>
                ))}
              </div>
            )}
          </section>

          <aside class="dz-side">
            <div class="dz-panel">
              <div class="dz-panel-h"><span>Tok prijava</span><a href="/jobs" class="dz-more">Tabla →</a></div>
              {pipeTotal > 0 && (
                <div class="dz-bar" role="img" aria-label="Aktivni oglasi po fazama">
                  {pipe.filter((p) => p.n > 0).map((p) => <a href={`/jobs?status=${p.s}`} style={`flex:${p.n};--pc:${STATUS_COLOR[p.s]}`} data-tip={`${STATUS_LABEL[p.s]}: ${p.n}`}></a>)}
                </div>
              )}
              <div class="dz-legend">
                {pipe.map((p) => (
                  <a href={`/jobs?status=${p.s}`} style={`--pc:${STATUS_COLOR[p.s]}`}><i></i><span>{STATUS_LABEL[p.s]}</span><b>{p.n}</b></a>
                ))}
              </div>
              <div class="dz-funnel">
                <div><b>{funnel?.sent ?? 0}</b><span>poslatih</span></div>
                <i>→</i>
                <div data-tip="Koliko poslatih prijava je stiglo do bar jednog razgovora."><b>{funnel?.iv ?? 0}</b><span>do intervjua · {pct(funnel?.iv ?? 0, funnel?.sent ?? 0)}%</span></div>
                <i>→</i>
                <div><b>{funnel?.offer ?? 0}</b><span>{plural(funnel?.offer ?? 0, 'ponuda', 'ponude', 'ponuda')}</span></div>
              </div>
              <a href="/jobs?status=rejected" class="dz-rej" data-tip="Samo odbijenice posle tvoje prijave. Oglasi koje si sam odbacio se ne računaju.">Odbijeno posle prijave: {funnel?.rejected ?? 0}</a>
            </div>

            <div class="dz-panel">
              <div class="dz-panel-h"><span>Poslednjih 7 dana</span><a href="/stats" class="dz-more">Statistika →</a></div>
              <div class="dz-stats">
                {stats.map(([l, v, w, href]) => (
                  <a href={href} class="dz-stat"><span class="dz-stat-l">{l}</span><b>{v}</b>{delta(v, w)}</a>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </Layout>,
  );
});
