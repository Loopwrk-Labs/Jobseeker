import { Hono } from 'hono';
import { later } from '../../lib/later';
import { raw } from 'hono/html';
import type { Env, SessionUser, JobRow } from '../../types';
import { cvName } from '../../lib/cvpdf';
import { notFoundPage } from '../../views/notfound';
import { sendPush } from '../push/service';
import { cvFor, newToken } from './service';
import { cvHtml, CV_DESIGN_CSS } from './view';
import { fire } from '../agent/fire';
import { invalidateGaps } from '../../lib/gapsStore';

type Vars = { user: SessionUser | null };
export const cvRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const FONT_FACES = ['Roboto-Regular|Roboto|400', 'Roboto-Bold|Roboto|700', 'CrimsonPro-Regular|Crimson Pro|400', 'CrimsonPro-Bold|Crimson Pro|700']
  .map((x) => { const [f, fam, w] = x.split('|'); return `@font-face{font-family:'${fam}';font-weight:${w};font-style:normal;font-display:swap;src:url(/fonts/${f}.woff2) format('woff2')}`; })
  .join('');

const CV_CSS = FONT_FACES + `
*{box-sizing:border-box}
html{background:#e9e9ec}
body{margin:0;font:10.5pt/1.45 "Helvetica Neue",Helvetica,Arial,sans-serif;color:#1d1d22}
.sheet{max-width:210mm;min-height:297mm;margin:24px auto;background:#fff;padding:8mm 9.4mm 10mm;box-shadow:0 2px 18px rgba(0,0,0,.12)}
h2{font-size:21pt;margin:0 0 2pt;letter-spacing:-.01em}
h3{font-size:11pt;text-transform:uppercase;letter-spacing:.08em;color:#3a3a44;border-bottom:1px solid #d6d6dc;padding-bottom:3pt;margin:14pt 0 6pt}
h4{font-size:10.5pt;margin:9pt 0 2pt}
p{margin:0 0 6pt}
ul{margin:0 0 6pt;padding-left:14pt}
li{margin:0 0 2pt}
a{color:#1d1d22}
strong{font-weight:600}
.bar{position:sticky;top:0;display:flex;gap:8px;justify-content:center;align-items:center;padding:10px;background:#1d1d22;color:#fff;font:13px/1.3 -apple-system,Segoe UI,sans-serif}
.bar button,.bar a{background:#fff;color:#1d1d22;border:0;border-radius:4px;padding:7px 12px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}
.bar .note{opacity:.75;font-weight:400}
.bar a.primary{background:#54b948;color:#0c2309}
.bar .ghost{background:transparent;color:#fff;border:1px solid rgba(255,255,255,.35)}
@page{size:A4;margin:10mm 0}
@media print{html{background:#fff}.bar{display:none}.sheet{margin:0;padding:0;box-shadow:none;max-width:none;min-height:0}h3{break-after:avoid}li,p{break-inside:avoid}}
@media (max-width:820px){.sheet{margin:0;padding:22px 18px;min-height:0;box-shadow:none}}
` + CV_DESIGN_CSS;

export function CvPage({ title, md, bar }: { title: string; md: string; bar?: any }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex, nofollow" />
        <title>{title}</title>
        <style>{raw(CV_CSS + '@media screen{html[data-private] [data-pii]{filter:blur(6px)}}')}</style>
        <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('js-private')==='1')document.documentElement.setAttribute('data-private','')}catch(e){}" }} />
      </head>
      <body>
        {bar}
        <main class="sheet">{raw(cvHtml(md))}</main>
      </body>
    </html>
  );
}

/** PDF download. Built in the browser (public/cvpdf.js) with the real fonts of Alex's CV design;
 *  the Workers Free CPU limit is too small to embed fonts on the server. */
cvRoutes.get('/jobs/:id/cv.pdf', async (c) => {
  const id = Number(c.req.param('id'));
  const job = await c.env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<JobRow>();
  if (!job) return notFoundPage(c, 'Ovaj posao ne postoji.', '/jobs', 'Na poslove');
  const src = await cvFor(c.env.DB, job);
  if (!src) return notFoundPage(c, 'Nema CV teksta. Dodaj CV verziju u Materijalima.', `/jobs/${id}?tab=prijava`, 'Nazad na prijavu');
  const person = (src.markdown.match(/^#\s+(.+)$/m)?.[1] ?? 'CV').replace(/\*\*/g, '').trim();
  const slug = (x: string) => x.replace(/\(.*?\)/g, '').normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '_').slice(0, 40);
  const file = `${slug(person) || 'CV'}_CV_${slug(job.company) || 'CV'}.pdf`;
  const data = JSON.stringify({ md: src.markdown, title: `${person} – CV – ${job.company}`, file }).replace(/</g, '\\u003c');
  c.header('Cache-Control', 'no-store');
  return c.html(`<!doctype html><html lang="sr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${file}</title>
<style>html,body{margin:0;height:100%;font:14px/1.4 -apple-system,Segoe UI,sans-serif;background:#2b2b30;color:#fff}.bar{display:flex;gap:8px;align-items:center;justify-content:center;padding:10px}.bar a,.bar button{background:#fff;color:#1d1d22;border:0;border-radius:4px;padding:7px 12px;font:inherit;font-weight:600;cursor:pointer;text-decoration:none}.bar a.p{background:#54b948;color:#0c2309}iframe{display:block;width:100%;height:calc(100% - 52px);border:0;background:#525659}#st{opacity:.8}</style></head>
<body><div class="bar"><span id="st">Pravim PDF…</span><a class="p" id="dl" href="#" hidden>Preuzmi PDF</a><a href="/jobs/${id}?tab=prijava">Nazad</a></div><iframe id="pv" title="CV"></iframe>
<script src="/vendor/pdf-lib.min.js"></script><script src="/vendor/fontkit.umd.min.js"></script><script src="/cvpdf.js"></script>
<script>(async()=>{const d=${data};const st=document.getElementById('st');try{const bytes=await buildCvPdf(d.md,{title:d.title});const url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));const a=document.getElementById('dl');a.href=url;a.download=d.file;a.hidden=false;st.textContent=d.file;document.getElementById('pv').src=url;a.click();}catch(e){st.textContent='PDF nije napravljen: '+e.message;}})();</script></body></html>`);
});

/** Print-ready CV for one job (Alex only): "Save as PDF" from the browser's print dialog. */
cvRoutes.get('/jobs/:id/cv', async (c) => {
  const id = Number(c.req.param('id'));
  const job = await c.env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(id).first<JobRow>();
  if (!job) return notFoundPage(c, 'Ovaj posao ne postoji.', '/jobs', 'Na poslove');
  const src = await cvFor(c.env.DB, job);
  if (!src) return notFoundPage(c, 'Nema CV teksta. Dodaj CV verziju u Materijalima.', `/jobs/${id}?tab=prijava`, 'Nazad na prijavu');
  const label = src.origin === 'tailored' ? 'Prilagođen za ovaj oglas' : `Osnovna verzija: ${src.versionName}`;
  return c.html(
    '<!doctype html>' +
      (
        <CvPage
          title={`${cvName(src.markdown) || 'CV'} – CV – ${job.company}`}
          md={src.markdown}
          bar={
            <div class="bar">
              <span class="note">{label}, <span data-pii>{job.company}</span></span>
              <a href={`/jobs/${id}/cv.pdf`} class="primary" target="_blank" rel="noopener">Preuzmi PDF</a>
              <button type="button" onclick="window.print()" class="ghost">Štampaj</button>
              <a href={`/jobs/${id}?tab=prijava`}>Nazad</a>
            </div>
          }
        />
      ),
  );
});

cvRoutes.post('/jobs/:id/cv-tailored', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const md = String(b.cv_tailored ?? '').trim();
  const clear = b.clear === '1';
  await c.env.DB.batch([
    c.env.DB
      // Same timestamp format as everywhere else in D1 ("YYYY-MM-DD HH:MM:SS" UTC), so comparisons with cv_requested_at hold.
      .prepare(`UPDATE jobs SET cv_tailored = ?, cv_tailored_at = CASE WHEN ? IS NULL THEN NULL ELSE datetime('now') END, ats_score = NULL, updated_at = datetime('now') WHERE id = ?`)
      .bind(clear || !md ? null : md.slice(0, 40000), clear || !md ? null : 1, id),
    c.env.DB.prepare(`INSERT INTO job_events (job_id, actor, body) VALUES (?, ?, ?)`).bind(id, user.name, clear ? 'Prilagođen CV uklonjen.' : 'Prilagođen CV izmenjen.'),
  ]);
  await invalidateGaps(c.env.DB, id);
  return c.redirect(`/jobs/${id}?tab=prijava&ok=cv#cv`);
});

// Alex asks for a tailored CV on this job. The request is stored first, so the
// morning agent picks it up even if the instant run cannot be started.
cvRoutes.post('/jobs/:id/cv-request', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const job = await c.env.DB.prepare('SELECT id, company, title FROM jobs WHERE id = ?').bind(id).first<{ id: number; company: string; title: string }>();
  if (!job) return c.notFound();
  await c.env.DB.prepare("UPDATE jobs SET cv_requested_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").bind(id).run();
  await c.env.DB.prepare('INSERT INTO job_events (job_id, actor, body) VALUES (?, ?, ?)').bind(id, user.name, 'Zatražen prilagođen CV.').run();
  const text = [
    `Vanredno pokretanje iz Jobseekera: SAMO prilagođen CV za oglas #${id} (${job.company}, ${job.title}). Ništa drugo ne radi: bez provere mejla, pretrage, paketa i draftova.`,
    'Uradi tačno po Postupku, odeljak „Prilagođen CV na zahtev“ (app_settings key procedure; pročitaj i profile). Ako jobs.description nedostaje, prvo pročitaj oglas sa url (samo čitanje, bez prijavljivanja na sajt) i upiši description i ats_keywords.',
    'Na kraju upiši job_event „Prilagođen CV napravljen na zahtev.“ i pošalji Alexu jednu rečenicu da je CV spreman.',
  ].join('\n\n');
  const r = await fire(c.env.DB, 'gmail', text);
  const back = c.req.header('referer')?.includes('tab=prijava') ? `/jobs/${id}?tab=prijava` : `/jobs/${id}`;
  return c.redirect(`${back}${back.includes('?') ? '&' : '?'}ok=${r.ok ? 'cvreq' : r.error === 'not_configured' ? 'cvreqm' : 'cvreqq'}`);
});

cvRoutes.post('/jobs/:id/description', async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const d = String(b.description ?? '').trim();
  const k = String(b.ats_keywords ?? '').trim();
  await c.env.DB
    .prepare(`UPDATE jobs SET description = ?, ats_keywords = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(d ? d.slice(0, 30000) : null, k ? k.slice(0, 2000) : null, id)
    .run();
  return c.redirect(`/jobs/${id}?tab=prijava&ok=ats#ats`);
});

cvRoutes.post('/jobs/:id/cv-links', async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const label = String(b.label ?? '').trim().slice(0, 80) || null;
  await c.env.DB.prepare('INSERT INTO cv_links (token, job_id, label) VALUES (?, ?, ?)').bind(newToken(), id, label).run();
  return c.redirect(`/jobs/${id}?tab=prijava&ok=cvlink#cvlink`);
});

cvRoutes.post('/cv-links/:lid/toggle', async (c) => {
  const lid = Number(c.req.param('lid'));
  const row = await c.env.DB
    .prepare('UPDATE cv_links SET active = 1 - active WHERE id = ? RETURNING job_id')
    .bind(lid)
    .first<{ job_id: number | null }>();
  return c.redirect(row?.job_id ? `/jobs/${row.job_id}?tab=prijava#cvlink` : '/jobs');
});

/** Link previews (Slack, LinkedIn, WhatsApp…), crawlers, scripts and browser prefetch: they get the page, but nobody has read the CV. */
export function isRobotVisit(h: (name: string) => string | undefined): boolean {
  const ua = h('user-agent') ?? '';
  if (/prefetch|preview|prerender/i.test(`${h('sec-purpose') ?? ''} ${h('purpose') ?? ''} ${h('x-purpose') ?? ''}`)) return true;
  return !ua || /bot\b|crawler|spider|slurp|preview|slack-img|facebookexternalhit|^whatsapp|embedly|headless|python|^curl|^wget|okhttp|go-http|node-fetch|axios|^java\//i.test(ua);
}

/** Public, token-protected CV page. A visit by a person other than Alex is logged, once per 30 minutes from the same browser and place. */
cvRoutes.get('/cv/:token', async (c) => {
  const token = c.req.param('token');
  const link = await c.env.DB
    .prepare('SELECT l.*, j.company, j.title AS job_title FROM cv_links l LEFT JOIN jobs j ON j.id = l.job_id WHERE l.token = ? AND l.active = 1')
    .bind(token)
    .first<{ id: number; job_id: number | null; notified_at: string | null; company: string | null; job_title: string | null }>();
  c.header('X-Robots-Tag', 'noindex, nofollow');
  c.header('Cache-Control', 'no-store');
  if (!link || !link.job_id) return c.text('This link is no longer available.', 404);
  const job = await c.env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(link.job_id).first<JobRow>();
  const src = job ? await cvFor(c.env.DB, job) : null;
  if (!src) return c.text('This link is no longer available.', 404);

  if (!c.get('user') && c.req.method === 'GET' && !isRobotVisit((n) => c.req.header(n))) {
    const cf = (c.req.raw as unknown as { cf?: { country?: string; city?: string } }).cf;
    const ua = (c.req.header('user-agent') ?? '').slice(0, 300);
    const seen = await c.env.DB
      .prepare(`INSERT INTO cv_views (link_id, country, city, ua, referer) SELECT ?1, ?2, ?3, ?4, ?5
        WHERE NOT EXISTS (SELECT 1 FROM cv_views WHERE link_id = ?1 AND ua = ?4 AND country IS ?2 AND city IS ?3 AND at > datetime('now', '-30 minutes'))`)
      .bind(link.id, cf?.country ?? null, cf?.city ?? null, ua, (c.req.header('referer') ?? '').slice(0, 300) || null)
      .run();
    const fresh = seen.meta.changes > 0; // a refresh is not a new visit
    const notify = fresh && !!(await c.env.DB
      .prepare("UPDATE cv_links SET notified_at = datetime('now') WHERE id = ? AND (notified_at IS NULL OR datetime(notified_at) < datetime('now', '-6 hours')) RETURNING id")
      .bind(link.id)
      .first());
    if (fresh) await c.env.DB.batch([
      c.env.DB.prepare("UPDATE cv_links SET views = views + 1, last_view_at = datetime('now') WHERE id = ?").bind(link.id),
      c.env.DB
        .prepare(`INSERT INTO job_events (job_id, actor, body) VALUES (?, 'sistem', ?)`)
        .bind(link.job_id, `CV link otvoren${cf?.city || cf?.country ? ` (${[cf?.city, cf?.country].filter(Boolean).join(', ')})` : ''}.`),
    ]);
    if (notify) {
      later(c, 
        sendPush(c.env.DB, {
          title: `CV otvoren: ${link.company ?? 'poslodavac'}`,
          body: `${link.job_title ?? ''}${cf?.country ? ` · ${[cf?.city, cf?.country].filter(Boolean).join(', ')}` : ''}`.trim(),
          url: `/jobs/${link.job_id}?tab=prijava#cvlink`,
          tag: `cv-${link.id}`,
        }).then(() => undefined),
      );
    }
  }
  return c.html('<!doctype html>' + <CvPage title={`${cvName(src.markdown) || 'CV'} – CV`} md={src.markdown} />);
});
