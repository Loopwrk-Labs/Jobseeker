// "Prepiska": every Gmail message about a job, stored verbatim by the agent and
// shown in a calm, readable layout (bigger type, folded quotes and signatures).
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser, JobRow } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { notFoundPage } from '../../views/notfound';
import { formatMail } from '../../lib/mailfmt';

type Vars = { user: SessionUser | null };
export const emailRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

export interface EmailRow {
  id: number;
  job_id: number;
  gmail_id: string;
  thread_id: string | null;
  direction: 'in' | 'out';
  from_name: string | null;
  from_email: string | null;
  to_emails: string | null;
  subject: string | null;
  sent_at: string;
  body: string | null;
  attachments: string | null;
}

export async function jobEmails(db: D1Database, jobId: number, limit = 200): Promise<EmailRow[]> {
  const r = await db.prepare('SELECT * FROM emails WHERE job_id = ? ORDER BY sent_at DESC LIMIT ?').bind(jobId, limit).all<EmailRow>();
  return r.results ?? [];
}

const BG = 'Europe/Belgrade';
export function fmtMailDate(iso: string): string {
  const d = new Date(iso.includes('T') || iso.includes(' ') ? iso.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? '' : 'Z') : iso);
  if (isNaN(d.getTime())) return iso;
  const p = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: BG, ...o }).format(d);
  return `${p({ day: '2-digit', month: '2-digit' })} ${p({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
}

const who = (e: EmailRow) => (e.direction === 'out' ? 'Ti' : e.from_name || e.from_email || 'Nepoznat pošiljalac');
const snippet = (b: string | null) => {
  const f = formatMail(b).main.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  return f.length > 170 ? f.slice(0, 167) + '…' : f;
};
const gmailUrl = (e: EmailRow) => `https://mail.google.com/mail/u/0/#all/${e.thread_id ?? e.gmail_id}`;

/** Card on the job page: latest messages, each opening the reader. */
export function MailCard({ job, mails }: { job: JobRow; mails: EmailRow[] }) {
  return (
    <section class="dcard wide" id="prepiska">
      <div class="dc-head">
        {raw('<span class="dc-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg></span>')}
        <h3>Prepiska</h3>
        <div class="dc-right">
          {mails.length > 0 && <span class="dc-pill">{mails.length} {mails.length === 1 ? 'mejl' : 'mejlova'}</span>}
          <form method="post" action={`/jobs/${job.id}/mail-sync`}><button type="submit" class="btn btn-line btn-sm" data-busy="Učitavam…">Učitaj mejlove</button></form>
        </div>
      </div>
      {mails.length === 0 ? (
        <div class="faint dc-empty">Još nema mejlova za ovaj oglas. Klikni „Učitaj mejlove“ da ih povučeš iz Gmaila.</div>
      ) : (
        <div class="ml-list">
          {mails.slice(0, 4).map((e) => (
            <a href={`/jobs/${job.id}/prepiska#m${e.id}`} class={`ml-row ${e.direction}`} data-panel=".mr" data-panel-title="Prepiska" data-panel-wide>
              <span class="ml-dir" aria-hidden="true">{e.direction === 'out' ? '↗' : '↘'}</span>
              <span class="ml-main">
                <span class="ml-top"><b>{who(e)}</b><span class="ml-subj">{e.subject}</span></span>
                <span class="ml-snip">{snippet(e.body)}</span>
              </span>
              <span class="ml-date">{fmtMailDate(e.sent_at)}</span>
            </a>
          ))}
        </div>
      )}
      {mails.length > 0 && <div class="dc-links"><a href={`/jobs/${job.id}/prepiska`} data-panel=".mr" data-panel-title="Prepiska" data-panel-wide>Čitaj celu prepisku →</a></div>}
    </section>
  );
}

emailRoutes.get('/jobs/:id/prepiska', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const job = await c.env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<JobRow>();
  if (!job) return notFoundPage(c, 'Ovaj posao ne postoji ili je uklonjen.', '/jobs', 'Na oglase');
  const mails = await jobEmails(c.env.DB, id);
  const order = c.req.query('red') === 'stari' ? [...mails].reverse() : mails;

  return c.html(
    <Layout title={`Prepiska · ${job.company}`} active="jobs" user={user}>
      <Topbar crumb={<><a href="/jobs">Oglasi</a> / <a href={`/jobs/${id}`}>{job.company}</a> / <b>Prepiska</b></>} />
      <div class="content mr">
        <div class="page-head">
          <div>
            <div class="eyebrow">{job.company}</div>
            <h1>Prepiska</h1>
            <div class="sub">{job.title} · {mails.length} {mails.length === 1 ? 'mejl' : 'mejlova'}. Tekst je prikazan tačno kako je stigao, samo preglednije.</div>
          </div>
          {mails.length > 1 && (
            <div class="mr-sort">
              <a href={`/jobs/${id}/prepiska`} class={c.req.query('red') === 'stari' ? '' : 'on'}>Najnoviji prvo</a>
              <a href={`/jobs/${id}/prepiska?red=stari`} class={c.req.query('red') === 'stari' ? 'on' : ''}>Hronološki</a>
            </div>
          )}
        </div>
        {mails.length === 0 && <div class="dn-empty">Još nema mejlova za ovaj oglas. Agent ih povezuje pri svakoj proveri Gmaila.</div>}
        {order.map((e) => {
          const f = formatMail(e.body);
          const att = e.attachments ? e.attachments.split('\n').map((x) => x.trim()).filter(Boolean) : [];
          return (
            <article class={`mr-mail ${e.direction}`} id={`m${e.id}`}>
              <header class="mr-head">
                <div class="mr-from">
                  <span class="mr-av" aria-hidden="true">{who(e).slice(0, 1).toUpperCase()}</span>
                  <div>
                    <b>{who(e)}</b>
                    {e.from_email && e.direction === 'in' && <span class="mr-addr">{e.from_email}</span>}
                    {e.to_emails && <div class="mr-to">za {e.to_emails}</div>}
                  </div>
                </div>
                <div class="mr-meta">
                  <span>{fmtMailDate(e.sent_at)}</span>
                  <a href={gmailUrl(e)} target="_blank" rel="noopener noreferrer">Gmail ↗</a>
                </div>
              </header>
              {e.subject && <h2 class="mr-subj">{e.subject}</h2>}
              <div class="mr-body">{raw(f.main || '<p class="faint">(prazan mejl)</p>')}</div>
              {att.length > 0 && (
                <div class="mr-att">{att.map((a) => <span class="chip-s">📎 {a}</span>)}</div>
              )}
              {f.signature && <div class="mr-sig">{raw(f.signature)}</div>}
              {f.quoted && (
                <details class="mr-quote">
                  <summary>Prikaži prethodne poruke iz niti</summary>
                  <div class="mr-body small">{raw(f.quoted)}</div>
                </details>
              )}
            </article>
          );
        })}
      </div>
    </Layout>,
  );
});
