// "Učitaj mejlove": Jobseeker pulls only this job's Gmail threads through a tiny
// Google Apps Script web app that runs under Alex's own Google account.
// No Claude agent, no Claude tokens. Workers AI (free tier) suggests the next step.
import { Hono } from 'hono';
import type { Env, SessionUser, JobRow } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash } from '../../views/helpers';
import { getSetting, setSetting } from '../settings/service';
import { addEvent, setStatus } from '../jobs/service';
import { isStatus, STATUS_LABEL } from '../../types';

type Vars = { user: SessionUser | null };
export const mailSyncRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const KEY = 'gmail_bridge';
const ME = /aleks\.?lukovic@gmail\.com/i;

interface Bridge { url: string; secret: string }
async function getBridge(db: D1Database): Promise<Bridge | null> {
  const s = await getSetting(db, KEY);
  try { return s ? (JSON.parse(s.value) as Bridge) : null; } catch { return null; }
}

const SCRIPT = (secret: string) => `// Jobseeker → Gmail (samo čitanje). Zalepi u script.google.com, pa Deploy → Web app.
const SECRET = '${secret}';
function doGet(e) {
  const p = e.parameter || {};
  if (p.key !== SECRET) return out({ error: 'unauthorized' });
  const threads = [];
  (p.threads ? String(p.threads).split(',') : []).forEach(function (id) {
    try { const t = GmailApp.getThreadById(id); if (t) threads.push(t); } catch (err) {}
  });
  if (p.q) GmailApp.search(String(p.q), 0, 15).forEach(function (t) { threads.push(t); });
  const seen = {}, msgs = [];
  threads.forEach(function (t) {
    if (seen[t.getId()]) return;
    seen[t.getId()] = 1;
    t.getMessages().forEach(function (m) {
      if (m.isDraft()) return;
      msgs.push({
        id: m.getId(), threadId: t.getId(), from: m.getFrom(), to: m.getTo(), subject: m.getSubject(),
        date: m.getDate().toISOString(), body: m.getPlainBody().slice(0, 40000),
        attachments: m.getAttachments().map(function (a) { return a.getName(); }),
      });
    });
  });
  return out({ messages: msgs.slice(0, 80) });
}
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
`;

const parseAddr = (s: string) => {
  const m = s.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>/);
  return m ? { name: m[1].trim() || null, email: m[2].trim().toLowerCase() } : { name: null, email: s.trim().toLowerCase() };
};

mailSyncRoutes.get('/settings/gmail', async (c) => {
  const user = c.get('user') as SessionUser;
  let b = await getBridge(c.env.DB);
  let secret = b?.secret;
  if (!secret) {
    secret = [...crypto.getRandomValues(new Uint8Array(18))].map((x) => x.toString(16).padStart(2, '0')).join('');
    await setSetting(c.env.DB, KEY, JSON.stringify({ url: '', secret }));
    b = { url: '', secret };
  }
  const code = SCRIPT(secret);
  return c.html(
    <Layout title="Gmail veza" active="gmail" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <a href="/veze">Veze</a> / <b>Gmail</b></>} />
      <div class="content" style="max-width:860px">
        {c.req.query('ok') && <Flash>Sačuvano. Dugme „Učitaj mejlove“ na oglasu sada radi.</Flash>}
        <div class="page-head"><div><h1>Gmail veza</h1><div class="sub">Jobseeker čita samo mejlove za oglas na koji klikneš. Bez agenta i bez Claude tokena.</div></div></div>
        <div class="panel">
          <ol class="steps-ol">
            <li>Otvori <a href="https://script.google.com/home/projects/create" target="_blank" rel="noopener noreferrer">script.google.com → New project ↗</a>, obriši postojeći kod i zalepi kod ispod.</li>
            <li><b>Deploy → New deployment → Web app.</b> Execute as: <b>Me</b>. Who has access: <b>Anyone</b>. Klikni Deploy i odobri pristup Gmailu (Google će reći da aplikacija nije verifikovana: Advanced → Go to project).</li>
            <li>Kopiraj <b>Web app URL</b> i nalepi ga ispod.</li>
          </ol>
          <div class="field" style="margin-top:12px">
            <label>Kod za Apps Script <button type="button" class="linkbtn" data-copy-text={code}>Kopiraj</button></label>
            <textarea readonly rows={10} class="md-edit" style="width:100%;font-family:'IBM Plex Mono',monospace;font-size:.76rem;padding:10px;background:var(--surface-2);border:1px solid var(--hairline-strong);border-radius:4px;color:var(--ink)">{code}</textarea>
          </div>
          <form method="post" action="/settings/gmail" class="fire-setup">
            <div class="k">Web app URL {b?.url && <span class="tag-default">povezano</span>}</div>
            <input name="url" placeholder="https://script.google.com/macros/s/…/exec" value={b?.url ?? ''} />
            <button class="btn btn-go btn-sm" type="submit">Sačuvaj</button>
          </form>
          <div class="faint" style="font-size:.78rem;margin-top:10px">Skript radi pod tvojim Google nalogom i samo čita. Bez tajnog ključa (u kodu) ne vraća ništa.</div>
        </div>
      </div>
    </Layout>,
  );
});

mailSyncRoutes.post('/settings/gmail', async (c) => {
  const b = await getBridge(c.env.DB);
  const url = String((await c.req.parseBody()).url ?? '').trim();
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url) || !b) return c.redirect('/settings/gmail');
  await setSetting(c.env.DB, KEY, JSON.stringify({ url, secret: b.secret }));
  return c.redirect('/settings/gmail?ok=1');
});

async function suggest(env: Env, job: JobRow, fresh: { from: string; subject: string; date: string; body: string }[]) {
  if (!env.AI || !fresh.length) return null;
  const mails = fresh.slice(-3).map((m) => `Od: ${m.from}\nDatum: ${m.date}\nNaslov: ${m.subject}\n${m.body.split(/\nOn .{0,200}wrote:/)[0].slice(0, 2500)}`).join('\n\n---\n\n');
  try {
    const r = (await env.AI.run('@cf/meta/llama-3.1-8b-instruct' as any, {
      messages: [
        { role: 'system', content: 'Read job-application emails. Reply ONLY with JSON: {"status": one of "applied","interview","offer","rejected" or null, "step": one short sentence in Serbian (Latin script) describing what happened and what Alex should do next}. Do not invent facts.' },
        { role: 'user', content: `Job: ${job.company} – ${job.title}. Current status: ${job.status}.\n\nNewest emails:\n${mails}` },
      ],
      max_tokens: 160,
    } as any)) as { response?: string };
    const j = JSON.parse((r.response ?? '').match(/\{[\s\S]*\}/)?.[0] ?? '{}');
    return { status: isStatus(j.status) ? j.status : null, step: typeof j.step === 'string' ? j.step.slice(0, 300) : null };
  } catch {
    return null;
  }
}

mailSyncRoutes.post('/jobs/:id/mail-sync', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const job = await db.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<JobRow>();
  if (!job) return c.redirect('/jobs');
  const b = await getBridge(db);
  if (!b?.url) return c.redirect('/settings/gmail');
  const [contacts, known] = await Promise.all([
    db.prepare("SELECT DISTINCT lower(email) AS e FROM contacts WHERE job_id = ? AND email IS NOT NULL AND email <> ''").bind(id).all<{ e: string }>(),
    db.prepare('SELECT DISTINCT thread_id AS t FROM emails WHERE job_id = ? AND thread_id IS NOT NULL').bind(id).all<{ t: string }>(),
  ]);
  const emails = (contacts.results ?? []).map((r) => r.e);
  const domains = [...new Set(emails.map((e) => e.split('@')[1]).filter((d) => d && !/gmail|outlook|yahoo|hotmail|greenhouse|lever|ashby|workable|teamtailor|recruitee|smartrecruiters|myworkday/.test(d)))];
  const name = job.company.replace(/\(.*?\)/g, '').trim();
  const parts = [...emails.map((e) => `from:${e} OR to:${e}`), ...domains.map((d) => `from:${d} OR to:${d}`), `"${name.replace(/"/g, '')}"`];
  const q = `(${parts.join(' OR ')}) newer_than:180d -in:drafts`;
  const url = `${b.url}?key=${encodeURIComponent(b.secret)}&q=${encodeURIComponent(q)}&threads=${encodeURIComponent((known.results ?? []).map((r) => r.t).join(','))}`;
  let data: { messages?: { id: string; threadId: string; from: string; to: string; subject: string; date: string; body: string; attachments: string[] }[]; error?: string };
  try {
    const res = await fetch(url, { redirect: 'follow' });
    data = await res.json();
  } catch {
    return c.redirect(`/jobs/${id}?ok=mailerr#prepiska`);
  }
  if (!data.messages) return c.redirect(`/jobs/${id}?ok=mailerr#prepiska`);
  const fresh: typeof data.messages = [];
  for (const m of data.messages) {
    const from = parseAddr(m.from);
    const r = await db
      .prepare('INSERT OR IGNORE INTO emails (job_id, gmail_id, thread_id, direction, from_name, from_email, to_emails, subject, sent_at, body, attachments) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .bind(id, m.id, m.threadId, ME.test(from.email) ? 'out' : 'in', from.name, from.email, m.to, m.subject, m.date, m.body, m.attachments.length ? m.attachments.join('\n') : null)
      .run();
    if (r.meta.changes) fresh.push(m);
  }
  fresh.sort((a, b2) => a.date.localeCompare(b2.date));
  let sug = '';
  if (fresh.length) {
    await addEvent(db, id, user.name, `Učitano ${fresh.length} novih mejlova iz Gmaila.`);
    const s = await suggest(c.env, job, fresh.filter((m) => !ME.test(m.from)));
    if (s?.step) {
      const d = new Date(fresh[fresh.length - 1].date);
      const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Belgrade', ...o }).format(d);
      const line = `${part({ day: '2-digit' })}.${part({ month: '2-digit' })}. (${part({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}): ${s.step}`;
      await db.prepare("UPDATE jobs SET next_step = COALESCE(next_step || char(10), '') || ?, updated_at = datetime('now') WHERE id = ?").bind(line, id).run();
    }
    if (s?.status && s.status !== job.status) sug = `&sug=${s.status}`;
  }
  return c.redirect(`/jobs/${id}?ok=mail&n=${fresh.length}${sug}#prepiska`);
});

/** Banner on the job page after a sync that suggests a status change. */
export function StatusSuggestion({ jobId, sug }: { jobId: number; sug: string | undefined }) {
  if (!sug || !isStatus(sug)) return null;
  return (
    <form method="post" action={`/jobs/${jobId}/status`} class="sug-bar">
      <span>Na osnovu novih mejlova: promeni status u <b>{STATUS_LABEL[sug]}</b>?</span>
      <button type="submit" name="status" value={sug} class="btn btn-go btn-sm">Da</button>
      <a href={`/jobs/${jobId}`} class="btn btn-line btn-sm">Ne</a>
    </form>
  );
}
export { setStatus };
