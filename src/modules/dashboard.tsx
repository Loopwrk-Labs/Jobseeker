import { Hono } from 'hono';
import type { Env, SessionUser, RunRow, JobRow } from '../types';
import { Layout } from '../views/layout';
import { fmtDate, Flash } from '../views/helpers';
import { Icon, Mi } from '../views/icon';
import { agentLive, liveText } from '../lib/agentLive';
import { OfferMoment, unseenOffer } from '../lib/offer';
import { First, Row, Loop, Flow, Agenda, type Action, type Ahead } from './dashboardView';
import { statusCounts, followUpsDue, listJobs, setStatus, addEvent } from './jobs/service';
import { upcomingInterviews } from './calendar/service';
import { saidWhen } from '../lib/tz';
import { addDaysISO, belgradeDayOf, belgradeDayStartUtc, todayISO } from '../lib/format';
import { vocative } from '../lib/vocative';

type Vars = { user: SessionUser | null };
export const dashboardRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const BG = 'Europe/Belgrade';
const daysSince = (iso: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso).getTime()) / 86400e3)) : 0);
const plural = (n: number, one: string, few: string, many: string) => {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};
/** „jutros u 7:20“, „juče u 7:43“, „23. 12.“ */
function agoDay(utc: string): string {
  const d = new Date(utc.replace(' ', 'T') + (/[zZ]$/.test(utc) ? '' : 'Z')), day = belgradeDayOf(utc), t = new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: BG, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(d);
  if (day === todayISO()) return `${Number(t.split(':')[0]) < 12 ? 'jutros' : 'danas'} u ${t}`;
  if (day === addDaysISO(todayISO(), -1)) return `juče u ${t}`;
  return `${Number(day.slice(8))}. ${Number(day.slice(5, 7))}.`;
}
const names = (jobs: JobRow[], max = 3) => jobs.slice(0, max).map((j) => j.company).join(', ') + (jobs.length > max ? ` i još ${jobs.length - max}` : '');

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
  const [live, goalRow, appliedWeek, agentDays, ahead] = await Promise.all([
    agentLive(db),
    db.prepare("SELECT value FROM app_settings WHERE key = 'weekly_goal'").first<{ value: string }>(),
    db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE applied_at >= ?').bind(monday).first<{ n: number }>(),
    db.prepare("SELECT DISTINCT date(started_at, '+1 hour') AS d FROM agent_runs WHERE started_at >= ?").bind(belgradeDayStartUtc(monday)).all<{ d: string }>(),
    db.prepare("SELECT id, company, follow_up_on FROM jobs WHERE status = 'applied' AND follow_up_on > ? AND follow_up_on <= ? ORDER BY follow_up_on LIMIT 30").bind(todayB, addDaysISO(todayB, 7)).all<{ id: number; company: string; follow_up_on: string }>(),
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
  const doneMsg = c.req.query('done') === 'follow' ? 'Podsetnik pomeren za 7 dana.' : c.req.query('done') ? 'Označeno kao završeno.' : null;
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
      at: r.starts_at,
      title: r.company ? `${saidWhen(r.starts_at)} pričaš sa ${r.company}` : `${saidWhen(r.starts_at)}: ${r.title ?? 'intervju'}`,
      sub: `${[r.job_title, r.with_whom ? `razgovor sa ${r.with_whom}` : null].filter(Boolean).join(', ') || 'Razgovor'}. ${r.brief_status === 'ready' ? 'Priprema je spremna.' : r.brief_status === 'requested' ? 'Priprema je zatražena, agent je pravi.' : 'Priprema još nije napravljena.'}`,
      key: `iv:${r.id}`,
      href: r.job_id ? `/jobs/${r.job_id}?tab=intervjui` : '/calendar',
      cta: r.brief_status === 'ready' ? 'Otvori pripremu' : 'Otvori',
      primary: true,
      waits: r.brief_status !== 'ready' && new Date(r.starts_at).getTime() < Date.now() + 86400e3,
    });
  }
  if (ready.length) {
    actions.push({
      kind: 'apply',
      title: `${ready.length} ${plural(ready.length, 'oglas je spreman', 'oglasa su spremna', 'oglasa je spremno')} za slanje`,
      sub: names(ready),
      waits: true,
      big: [String(ready.length), plural(ready.length, 'spreman oglas', 'spremna oglasa', 'spremnih oglasa')],
      key: ready.length === 1 ? `apply:${ready[0].id}` : `applyday:${today}`,
      href: ready.length === 1 ? `/jobs/${ready[0].id}` : '/jobs?status=ready',
      cta: 'Pregledaj',
      primary: true,
    });
  }
  for (const t of todos.results ?? []) {
    const late = t.todo_due && t.todo_due < new Date().toISOString().slice(0, 10);
    actions.push({ kind: 'todo', title: t.todo, sub: `${t.company}${t.todo_due ? `, ${late ? 'kasni, rok je bio' : 'rok je'} ${fmtDate(t.todo_due)}` : ''}`, href: `/jobs/${t.id}`, cta: 'Otvori', waits: !!late, key: `todo:${t.id}` });
  }
  for (const j of due.slice(0, 3)) {
    const d = daysSince(j.applied_at);
    const over = j.follow_up_on ? Math.round((Date.parse(todayB) - Date.parse(j.follow_up_on)) / 86400e3) : 0;
    actions.push({ kind: 'follow', waits: true, big: [String(d), plural(d, 'dan bez odgovora', 'dana bez odgovora', 'dana bez odgovora')], title: `${j.company}, ${d} ${plural(d, 'dan', 'dana', 'dana')} bez odgovora`, sub: `${j.title}. ${over > 0 ? `Podsetnik kasni ${over} ${plural(over, 'dan', 'dana', 'dana')}.` : 'Podsetnik je za danas.'}`, href: `/jobs/${j.id}`, cta: 'Otvori', key: `follow:${j.id}` });
  }
  if (due.length > 3) actions.push({ kind: 'follow', title: `Još ${due.length - 3} ${plural(due.length - 3, 'podsetnik', 'podsetnika', 'podsetnika')} na redu`, href: '/jobs?status=applied', cta: 'Svi' });
  for (const r of rejs.results ?? []) {
    actions.push({ kind: 'rej', waits: true, title: `${r.company}, ${r.generic ? 'generička odbijenica' : 'odbijenica'}`, sub: 'Odgovor je napisan i čeka tebe', href: `/jobs/${r.job_id}`, cta: 'Pogledaj', key: `rej:${r.job_id}` });
  }
  const reviewN = counts.review ?? 0;
  if (reviewN) actions.push({ kind: 'review', title: `${reviewN} ${plural(reviewN, 'oglas čeka', 'oglasa čekaju', 'oglasa čeka')} tvoj pregled`, sub: 'Agent ih je našao i proverio', big: [String(reviewN), plural(reviewN, 'nov oglas', 'nova oglasa', 'novih oglasa')], href: '/jobs?status=review', cta: 'Pregledaj', key: `reviewday:${today}` });

  const visible = all.filter((a) => !a.key || !dismissed[a.key]);
  actions.length = 0;
  actions.push(...visible);
  const now = new Date();
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone: BG }).format(now));
  const greet = hour < 12 ? 'Dobro jutro' : hour < 18 ? 'Dobar dan' : 'Dobro veče';
  const runAge = lastRun ? daysSince(lastRun.started_at) : null;

  const hot = actions.find((a) => a.waits);
  if (hot) hot.hot = true;
  const [next, ...rest] = actions;
  const offer = counts.offer && !user.imp ? await unseenOffer(db, (await db.prepare("SELECT id, company, title, applied_at FROM jobs WHERE status = 'offer' ORDER BY updated_at DESC LIMIT 20").all<Pick<JobRow, 'id' | 'company' | 'title' | 'applied_at'>>()).results ?? []) : null;
  const lede = (() => {
    const parts: string[] = [];
    const ivToday = soon.filter((r) => new Date(r.starts_at).getTime() < Date.now() + 86400e3).length;
    if (ivToday) parts.push(ivToday === 1 ? 'razgovor je u naredna 24 sata' : `${ivToday} ${plural(ivToday, 'razgovor', 'razgovora', 'razgovora')} u naredna 24 sata`);
    if (ready.length) parts.push(`${ready.length} ${plural(ready.length, 'prijava je spremna', 'prijave su spremne', 'prijava je spremno')} za slanje`);
    if (due.length) parts.push(`${due.length} ${plural(due.length, 'podsetnik čeka', 'podsetnika čekaju', 'podsetnika čeka')}`);
    const t = (todos.results ?? []).length;
    if (t) parts.push(`${t} ${plural(t, 'zadatak', 'zadatka', 'zadataka')}`);
    if (!parts.length) return 'Ništa ne čeka tebe. Agent javlja čim se pojavi nešto novo.';
    const s = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(', ')} i ${parts[parts.length - 1]}`;
    return `${s.charAt(0).toUpperCase()}${s.slice(1)}.`;
  })();
  // Raspored za narednih 7 dana: razgovori, rokovi i podsetnici, po danima.
  const agenda = new Map<string, Ahead['items']>();
  const put = (d: string, i: Ahead['items'][number]) => { if (d > todayB && d <= addDaysISO(todayB, 7)) agenda.set(d, [...(agenda.get(d) ?? []), i]); };
  for (const r of ivs) put(belgradeDayOf(r.starts_at), { text: `${new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: BG, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(new Date(r.starts_at))} ${r.company ?? r.title ?? 'Intervju'}`, href: r.job_id ? `/jobs/${r.job_id}?tab=intervjui` : '/calendar', strong: true });
  for (const x of todos.results ?? []) if (x.todo_due) put(x.todo_due, { text: `${x.company}, rok`, href: `/jobs/${x.id}` });
  const reminders = new Map<string, { id: number; company: string }[]>();
  for (const f of ahead.results ?? []) reminders.set(f.follow_up_on, [...(reminders.get(f.follow_up_on) ?? []), f]);
  for (const [d, l] of reminders) {
    if (l.length <= 2) l.forEach((f) => put(d, { text: `${f.company}, podsetnik`, href: `/jobs/${f.id}` }));
    else put(d, { text: `${l.length} ${plural(l.length, 'podsetnik', 'podsetnika', 'podsetnika')}`, href: `/calendar?d=${d}` });
  }
  const aheadDays: Ahead[] = [...agenda.entries()].sort(([x], [y]) => (x < y ? -1 : 1)).slice(0, 5).map(([d, items]) => ({ day: d, items }));
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
  const delta = (cur: number, was: number) => (cur === was ? 'isto kao prošle nedelje' : `${Math.abs(cur - was)} ${cur > was ? 'više' : 'manje'} nego prošle`);
  const stats: [string, number, number, string][] = [
    [plural(week?.applied ?? 0, 'prijava', 'prijave', 'prijava'), week?.applied ?? 0, prev?.applied ?? 0, '/jobs?status=applied'],
    [plural(week?.ivs ?? 0, 'intervju', 'intervjua', 'intervjua'), week?.ivs ?? 0, prev?.ivs ?? 0, '/calendar'],
    [plural(week?.found ?? 0, 'nov oglas', 'nova oglasa', 'novih oglasa'), week?.found ?? 0, prev?.found ?? 0, '/jobs?status=review'],
    [plural(week?.rej ?? 0, 'odbijenica', 'odbijenice', 'odbijenica'), week?.rej ?? 0, prev?.rej ?? 0, '/jobs?status=rejected'],
  ];
  const sent = funnel?.sent ?? 0, toIv = funnel?.iv ?? 0, offers = funnel?.offer ?? 0;

  return c.html(
    <Layout title="Danas" active="dashboard" user={user}>
      <div class="content danas" data-novo={actions.filter((a) => a.waits && a.key).map((a) => a.key).join(' ')}>
        {offer && <OfferMoment j={offer} />}
        {firedMsg && <Flash>{firedMsg}</Flash>}
        {doneMsg && <Flash>{doneMsg}</Flash>}
        {welcome && <Flash>{welcome}</Flash>}
        {firedErr && <Flash kind="err">{firedErr}</Flash>}

        <header class="hello">
          <div>
            <h1>{greet}, <span data-pii>{vocative(user.name.split(' ')[0])}</span></h1>
            <p>{lede}</p>
          </div>
          <a href="/agent/log" class="btn btn-sm" data-agent-live={live.on ? '1' : '0'} data-tip={lastRun ? `${lastRun.added} novih oglasa, ${lastRun.updated} promena. Otvori dnevnik.` : 'Otvori dnevnik'}>
            {!live.on && runAge != null && runAge > 1 && <span class="reddot"></span>}
            <Mi n="agent" />
            <span data-agent-text>{live.on ? liveText(live.n) : lastRun ? `Agent je radio ${agoDay(lastRun.started_at)}, ${lastRun.added} ${plural(lastRun.added, 'nov', 'nova', 'novih')}` : 'Agent još nije radio'}</span>
          </a>
        </header>

        <div class="g12">
          {next ? <First a={next} /> : (
            <section class="tus first s8"><div class="first-t"><h2>Sve je pod kontrolom</h2><p>Agent javlja čim se pojavi nešto novo.</p><div class="first-a"><a href="/jobs" class="btn">Pogledaj oglase</a></div></div></section>
          )}
          <section class="panel loop s4">
            <div class="ch">
              <h2>Ova nedelja</h2>
              <details class="pop">
                <summary class="more">{goal > 0 ? `Cilj je ${goal}` : 'Postavi cilj'}</summary>
                <form method="post" action="/danas/goal" class="pop-card goal" data-full>
                  <label for="goal">Prijava nedeljno</label>
                  <div><input id="goal" name="goal" type="number" min="0" max="50" value={String(goal)} /><button class="btn btn-go btn-sm" type="submit">Sačuvaj</button></div>
                </form>
              </details>
            </div>
            <Loop sent={doneWeek} goal={goal} days={agentDays.results?.length ?? 0} workdays={5} />
            <div class="lp"><div><b>Ti</b><span>poslate prijave</span></div><div><b>Agent</b><span>dana je radio</span></div></div>
          </section>

          <section class="panel tok s12">
            <div class="ch">
              <h2>Tok prijava</h2>
              <span class="tok-sum" data-tip="Koliko poslatih prijava je stiglo do bar jednog razgovora. Oglasi koje si sam odbacio se ne računaju.">Od početka: {sent} {plural(sent, 'poslata', 'poslate', 'poslatih')}, {toIv} do razgovora{sent > 0 && ` (${pct(toIv, sent)}%)`}, {offers} {plural(offers, 'ponuda', 'ponude', 'ponuda')}, {funnel?.rejected ?? 0} odbijeno</span>
              <a href="/jobs" class="more">Tabla<Icon n="desno" /></a>
            </div>
            <Flow counts={counts} />
            <div class="wk">
              {stats.map(([l, v, w, href]) => <a href={href}><b>{v}</b><span>{l} za 7 dana</span><em>{delta(v, w)}</em></a>)}
            </div>
          </section>

          <section class="panel s8">
            <div class="ch"><h2>{next ? 'Posle toga' : 'Za danas'}</h2>{rest.length > 0 && <span class="tag">{rest.length}</span>}</div>
            {rest.length ? <div class="rows">{rest.map((a) => <Row a={a} />)}</div> : <p class="quiet">{next ? 'Samo to za danas.' : 'Ništa ne čeka tebe.'}</p>}
          </section>
          <section class="panel s4">
            <div class="ch"><h2>Narednih dana</h2><a href="/calendar" class="more">Kalendar<Icon n="desno" /></a></div>
            {aheadDays.length ? <Agenda days={aheadDays} /> : <p class="quiet">Nema ništa zakazano za 7 dana.</p>}
          </section>
        </div>
      </div>
    </Layout>,
  );
});
