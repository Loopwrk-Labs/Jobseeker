/**
 * "Dodaj u dnevnik oglasa": things that happen outside Gmail (WhatsApp, a call, LinkedIn,
 * in person) land on the job the same way a mail does: a dated line in Sledeći korak,
 * the full text in Prepiska (marked with its channel) and, if given, a todo with a due date.
 * Entry points: "Podeli → Jobseeker" with text and no job link (WhatsApp share), and the
 * "+ Dodaj u dnevnik" link on the job page.
 */
import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { bgStamp } from '../mcp/mail';

type Vars = { user: SessionUser | null };
export const logRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

export const CHANNELS = ['WhatsApp', 'Poziv', 'LinkedIn', 'Uživo', 'Drugo'] as const;
/** gmail_id prefix for entries that did not come from Gmail (Prepiska hides the Gmail link). */
export const MANUAL_PREFIX = 'manual-';

interface Pick { id: number; company: string; title: string; status: string }

async function pickList(db: D1Database): Promise<Pick[]> {
  const { results } = await db
    .prepare(`SELECT id, company, title, status FROM jobs WHERE status IN ('interview','offer','applied','ready','review')
      ORDER BY CASE status WHEN 'interview' THEN 0 WHEN 'offer' THEN 0 WHEN 'applied' THEN 1 ELSE 2 END, updated_at DESC LIMIT 120`)
    .all<Pick>();
  return results ?? [];
}

/** Best guess which job a shared message is about: a contact's name or the company name in the text. */
async function guessJob(db: D1Database, text: string, jobs: Pick[]): Promise<number | null> {
  const t = text.toLowerCase();
  if (!t.trim()) return null;
  const { results } = await db.prepare("SELECT name, job_id FROM contacts WHERE job_id IS NOT NULL AND name <> ''").all<{ name: string; job_id: number }>();
  const ids = new Set(jobs.map((j) => j.id));
  for (const c of results ?? []) {
    const first = c.name.trim().split(/\s+/)[0].toLowerCase();
    if (first.length >= 3 && ids.has(c.job_id) && new RegExp(`\\b${first.replace(/[.*+?^${}()|[\]\\]/g, '')}\\b`, 'i').test(t)) return c.job_id;
  }
  for (const j of jobs) {
    const w = j.company.replace(/\(.*?\)/g, '').trim().split(/\s+/)[0].toLowerCase();
    if (w.length >= 4 && t.includes(w)) return j.id;
  }
  return null;
}

const oneLine = (s: string, max = 160) => {
  const l = s.replace(/\s+/g, ' ').trim();
  return l.length > max ? l.slice(0, max - 1) + '…' : l;
};

export async function addLogEntry(
  db: D1Database,
  jobId: number,
  e: { channel: string; who: string | null; text: string; out: boolean; todo: string | null; todoDue: string | null; actor: string },
) {
  const now = new Date().toISOString();
  const { stamp } = bgStamp(now);
  const job = await db.prepare('SELECT next_step FROM jobs WHERE id = ?').bind(jobId).first<{ next_step: string | null }>();
  if (!job) return false;
  const lead = `${e.channel}${e.out ? ' (ti)' : e.who ? ` – ${e.who}` : ''}`;
  const line = `${stamp}: ${lead}: ${oneLine(e.text)}${e.todo ? ` → na tebi: ${e.todo}${e.todoDue ? ` do ${e.todoDue.slice(8, 10)}.${e.todoDue.slice(5, 7)}.` : ''}` : ''}`;
  const sets = ['next_step = ?', "updated_at = datetime('now')"];
  const binds: unknown[] = [job.next_step ? `${job.next_step}\n${line}` : line];
  if (e.todo) { sets.push('todo = ?', 'todo_due = ?'); binds.push(e.todo, e.todoDue); }
  await db.batch([
    db.prepare(`UPDATE jobs SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, jobId),
    db.prepare('INSERT INTO emails (job_id, gmail_id, thread_id, direction, from_name, from_email, to_emails, subject, sent_at, body) VALUES (?,?,NULL,?,?,NULL,NULL,?,?,?)')
      .bind(jobId, `${MANUAL_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, e.out ? 'out' : 'in', e.out ? null : e.who, e.channel, now, e.text.slice(0, 40000)),
    db.prepare('INSERT INTO job_events (job_id, actor, body) VALUES (?, ?, ?)').bind(jobId, e.actor, `Dnevnik (${e.channel}): ${oneLine(e.text, 200)}`),
  ]);
  return true;
}

export function LogPage({ user, jobs, jobId, text, channel, err }: { user: SessionUser; jobs: Pick[]; jobId: number | null; text: string; channel: string; err?: string }) {
  const STATUS_SR: Record<string, string> = { interview: 'intervju', offer: 'ponuda', applied: 'poslato', ready: 'spremno', review: 'za pregled' };
  return (
    <Layout title="Dodaj u dnevnik oglasa" active="jobs" user={user}>
      <Topbar crumb={<><a href="/jobs">Oglasi</a> / <b>Dodaj u dnevnik</b></>} />
      <div class="content" style="max-width:720px">
        <div class="page-head"><div><h1>Dodaj u dnevnik oglasa</h1><div class="sub">Za ono što ne stiže mejlom: WhatsApp, poziv, LinkedIn, uživo. Upisuje se red u Sledeći korak, ceo tekst u Prepisku i, ako ga uneseš, zadatak sa rokom.</div></div></div>
        {err && <div class="flash err">{err}</div>}
        <form method="post" action="/log" class="panel">
          <div class="field"><label>Oglas</label>
            <select name="job_id" required>
              <option value="">Izaberi oglas…</option>
              {jobs.map((j) => <option value={String(j.id)} selected={j.id === jobId}>{j.company} · {j.title} ({STATUS_SR[j.status] ?? j.status})</option>)}
            </select>
          </div>
          <div class="ob-row">
            <div class="field"><label>Kanal</label>
              <select name="channel">{CHANNELS.map((ch) => <option value={ch} selected={ch === channel}>{ch}</option>)}</select>
            </div>
            <div class="field"><label>Ko (ime)</label><input name="who" placeholder="npr. Serge" /></div>
            <div class="field" style="flex:0 0 auto;align-self:end"><label class="check" style="margin:0 0 8px"><input type="checkbox" name="out" value="1" /> ja sam poslao</label></div>
          </div>
          <div class="field"><label>Poruka ili šta je rečeno</label><textarea name="text" rows={6} required>{text}</textarea></div>
          <div class="ob-row">
            <div class="field"><label>Na meni je (opciono)</label><input name="todo" maxlength={120} placeholder="npr. Uradi probni zadatak (30 min)" /></div>
            <div class="field" style="flex:0 0 170px"><label>Rok</label><input type="date" name="todo_due" /></div>
          </div>
          <div style="display:flex;gap:8px;justify-content:flex-end"><a href={jobId ? `/jobs/${jobId}` : '/jobs'} class="btn btn-line btn-sm">Otkaži</a><button type="submit" class="btn btn-solid btn-sm" data-busy="Čuvam…">Sačuvaj u dnevnik</button></div>
        </form>
      </div>
    </Layout>
  );
}

logRoutes.get('/log', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const jobs = await pickList(db);
  const text = String(c.req.query('text') ?? '').slice(0, 8000);
  const asked = Number(c.req.query('job')) || null;
  const jobId = asked ?? (await guessJob(db, text, jobs));
  const channel = CHANNELS.includes(c.req.query('channel') as any) ? String(c.req.query('channel')) : text ? 'WhatsApp' : 'Poziv';
  return c.html(<LogPage user={user} jobs={jobs} jobId={jobId} text={text} channel={channel} />);
});

logRoutes.post('/log', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const b = await c.req.parseBody();
  const jobId = Number(b.job_id);
  const text = String(b.text ?? '').trim();
  const channel = CHANNELS.includes(String(b.channel) as any) ? String(b.channel) : 'Drugo';
  const due = /^\d{4}-\d{2}-\d{2}$/.test(String(b.todo_due ?? '')) ? String(b.todo_due) : null;
  const todo = String(b.todo ?? '').trim().slice(0, 120) || null;
  if (!jobId || !text) {
    return c.html(<LogPage user={user} jobs={await pickList(db)} jobId={jobId || null} text={text} channel={channel} err="Izaberi oglas i upiši poruku." />, 400);
  }
  const ok = await addLogEntry(db, jobId, { channel, who: String(b.who ?? '').trim().slice(0, 80) || null, text, out: !!b.out, todo, todoDue: todo ? due : null, actor: user.name });
  if (!ok) return c.redirect('/jobs');
  return c.redirect(`/jobs/${jobId}?ok=log#prepiska`);
});
