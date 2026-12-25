import { Hono } from 'hono';
import { later } from '../../lib/later';
import type { Env, SessionUser, JobStatus } from '../../types';
import { STATUSES, STATUS_LABEL } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, safeUrl } from '../../views/helpers';
import { Icon, StageMark, type IconName, Mi } from '../../views/icon';
import { Line, mondayOf, MONTHS, WD, type LineJob } from './lineView';
import { localToUtc, utcToLocal, fmtWhen } from '../../lib/tz';
import { upcomingInterviews, pastInterviews, icsToken, buildIcs, allInterviews, extrasFor, avgRating, RATINGS, FEELINGS, type InterviewRow, type FeedbackRow, type RecordingRow } from './service';
import { statusSideEffects } from '../jobs/service';
import { raw } from 'hono/html';
import { renderMarkdown } from '../../lib/markdown';
import { AskClaude, PROMPTS } from '../../lib/claude';
import { getConfig } from '../fathom/service';
import { fmtDateTime } from '../../views/helpers';
import { safeBack } from '../../lib/safe';

/** Constant-time comparison, so response time does not reveal how much of the token matched. */
function sameToken(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

type Vars = { user: SessionUser | null };
export const calendarRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const s = (v: unknown) => {
  const t = String(v ?? '').trim();
  return t ? t : null;
};

export function InterviewItem({ r, showJob = true, back, fb, rec }: { r: InterviewRow; showJob?: boolean; back: string; fb?: FeedbackRow; rec?: RecordingRow }) {
  const link = r.location && safeUrl(r.location);
  const started = new Date(r.starts_at).getTime() < Date.now();
  return (
    <div class="iv" id={`fb-${r.id}`}>
      <div class="iv-when mono">{fmtWhen(r.starts_at)}<span class="faint"> · {r.duration_min} min</span></div>
      <div class="iv-body">
        <div class="iv-title">
          {r.title || 'Intervju'}
          {showJob && r.job_id && <> · <a href={`/jobs/${r.job_id}`} data-pii>{r.company}</a></>}
        </div>
        <div class="faint" style="font-size:.9rem">
          {[r.with_whom, showJob ? r.job_title : null].filter(Boolean).join(' · ')}
          {link ? <> · <a href={link} target="_blank" rel="noopener noreferrer">link za poziv ↗</a></> : r.location ? ` · ${r.location}` : ''}
        </div>
        {r.notes && <div class="prewrap" style="font-size:.9rem;margin-top:4px">{r.notes}</div>}
        <BriefBlock r={r} back={back} started={started} />
        {(started || fb) && <FeedbackBlock r={r} fb={fb} back={back} />}
        {rec && <RecordingBlock r={r} rec={rec} />}
      </div>
      <div class="iv-actions">
        <details class="iv-edit">
          <summary class="btn btn-line btn-sm"><Mi n="izmeni" />Izmeni</summary>
          <InterviewForm r={r} back={back} />
        </details>
        <form method="post" action={`/interviews/${r.id}/delete`} onsubmit="return confirm('Obrisati intervju?')">
          <input type="hidden" name="back" value={back} />
          <button class="btn btn-line btn-sm" type="submit"><Mi n="obrisi" />Obriši</button>
        </form>
      </div>
    </div>
  );
}

function BriefBlock({ r, back, started }: { r: InterviewRow; back: string; started: boolean }) {
  const req = (label: string) => (
    <form method="post" action={`/interviews/${r.id}/brief`} style="display:inline">
      <input type="hidden" name="back" value={back} />
      <button class="btn btn-line btn-sm" type="submit">{label}</button>
    </form>
  );
  if (r.brief) {
    return (
      <details class="brief" open={!started}>
        <summary>
          <span class="brief-k">Priprema za intervju</span>
          {r.brief_at && <span class="faint mono" style="font-size:.9rem"> · {fmtDateTime(r.brief_at)}</span>}
          {r.brief_status === 'requested' && <span class="faint" style="font-size:.9rem"> · osvežavanje zatraženo</span>}
        </summary>
        <div class="prose brief-body">{raw(renderMarkdown(r.brief))}</div>
        {r.brief_status !== 'requested' && <div style="margin-top:8px">{req('Osveži pripremu')}</div>}
      </details>
    );
  }
  if (started) return null;
  return (
    <div class="brief-empty">
      {r.brief_status === 'requested'
        ? <span class="faint" style="font-size:.9rem">Priprema je zatražena: agent je piše u sledećem pokretanju.</span>
        : <>{req('Zatraži pripremu')} <span class="faint" style="font-size:.9rem">Agent je sam piše za intervjue u narednih 14 dana.</span></>}
    </div>
  );
}

function Stars({ n }: { n: number | null }) {
  if (n == null) return <span class="faint">—</span>;
  return <span class="stars" data-tip={`Prosek ${n} od 5`}>{[1, 2, 3, 4, 5].map((i) => <i class={i <= Math.round(n) ? 'on' : ''}></i>)}{n} od 5</span>;
}

const WOULD: Record<string, string> = { yes: 'Da', maybe: 'Možda', no: 'Ne' };

function FeedbackBlock({ r, fb, back }: { r: InterviewRow; fb?: FeedbackRow; back: string }) {
  const avg = avgRating(fb);
  return (
    <details class={`fb ${fb ? 'done' : 'todo'}`}>
      <summary>
        {fb ? (
          <span class="fb-sum">
            <span>{fb.feeling ? FEELINGS[fb.feeling] : 'Ocenjeno'}</span>
            <span>Intervjuer <Stars n={avg} /></span>
            {fb.would_work && <span>Radio bih kod njih: <b>{WOULD[fb.would_work]}</b></span>}
            {fb.red_flags && <span class="flag"><Icon n="upozorenje" />ima upozorenja</span>}
            <span class="faint">izmeni</span>
          </span>
        ) : (
          <span class="fb-cta">Kako je prošlo? Oceni intervju</span>
        )}
      </summary>
      <form method="post" action={`/interviews/${r.id}/feedback`} class="fb-form">
        <input type="hidden" name="back" value={back} />
        <div class="fb-q">Kako si se osećao tokom i posle razgovora?</div>
        <div class="feel">
          {[1, 2, 3, 4, 5].map((n) => (
            <label><input type="radio" name="feeling" value={n} checked={fb?.feeling === n} /><span>{FEELINGS[n]}</span></label>
          ))}
        </div>
        <div class="field"><textarea name="feeling_text" rows={3} placeholder="Opiši svojim rečima: šta te je opustilo, šta te je izbacilo iz ritma, da li si se osećao poštovano…">{fb?.feeling_text ?? ''}</textarea></div>
        <div class="fb-q">Kako ocenjuješ intervjuera i proces?</div>
        <div class="ratings">
          {RATINGS.map(([k, label]) => (
            <div class="rate-row">
              <span>{label}</span>
              <span class="rate">
                {[1, 2, 3, 4, 5].map((n) => (
                  <label title={String(n)}><input type="radio" name={k} value={n} checked={fb?.[k] === n} /><span>{n}</span></label>
                ))}
              </span>
            </div>
          ))}
        </div>
        <div class="form-grid">
          <div class="field"><label>Red flags</label><textarea name="red_flags" rows={2} placeholder="npr. kasnili 15 min, nisu znali platu, pritisak na neplaćeni test…">{fb?.red_flags ?? ''}</textarea></div>
          <div class="field"><label>Beleške za sledeći krug</label><textarea name="notes" rows={2}>{fb?.notes ?? ''}</textarea></div>
        </div>
        <div class="fb-q">Da li bi radio kod njih posle ovog razgovora?</div>
        <div class="feel">
          {(['yes', 'maybe', 'no'] as const).map((v) => (
            <label><input type="radio" name="would_work" value={v} checked={fb?.would_work === v} /><span>{WOULD[v]}</span></label>
          ))}
        </div>
        <div class="form-actions"><button type="submit" class="btn btn-solid btn-sm">Sačuvaj ocenu</button></div>
      </form>
    </details>
  );
}

function RecordingBlock({ r, rec }: { r: InterviewRow; rec: RecordingRow }) {
  const link = safeUrl(rec.share_url || rec.url);
  return (
    <div class="rec">
      <div class="rec-head">
        <span class="rec-badge"><Icon n="mikrofon" />Fathom</span>
        {link && <a href={link} target="_blank" rel="noopener noreferrer">snimak ↗</a>}
        <AskClaude prompt={PROMPTS.analyze(r.id, r.company ?? '')} label={rec.analysis ? 'Analiziraj ponovo' : 'Analiziraj intervju'} />
      </div>
      {rec.analysis && <details class="rec-part" open><summary>Claude analiza</summary><div class="prose" style="padding:0">{raw(renderMarkdown(rec.analysis))}</div></details>}
      {rec.summary && <details class="rec-part"><summary>Fathom rezime</summary><div class="prose" style="padding:0">{raw(renderMarkdown(rec.summary))}</div></details>}
      {rec.action_items && <details class="rec-part"><summary>Akcioni koraci</summary><div class="prose" style="padding:0">{raw(renderMarkdown(rec.action_items))}</div></details>}
      {rec.transcript && <details class="rec-part"><summary>Transkript</summary><div class="transcript">{rec.transcript}</div></details>}
      {!rec.summary && !rec.transcript && <div class="faint" style="font-size:.9rem">Sadržaj snimka još nije stigao.</div>}
    </div>
  );
}

export function InterviewForm({ r, jobId, jobs, back, defaultStart }: { r?: InterviewRow; jobId?: number; jobs?: { id: number; company: string; title: string }[]; back: string; defaultStart?: string }) {
  return (
    <form method="post" action={r ? `/interviews/${r.id}` : '/interviews'} class="iv-form">
      <input type="hidden" name="back" value={back} />
      {jobs ? (
        <div class="field">
          <label>Posao *</label>
          <select name="job_id" required>
            <option value="">Izaberi…</option>
            {jobs.map((j) => <option value={j.id}>{j.company} · {j.title}</option>)}
          </select>
        </div>
      ) : (
        <input type="hidden" name="job_id" value={r?.job_id ?? jobId ?? ''} />
      )}
      <div class="form-grid four">
        <div class="field"><label>Naziv</label><input name="title" placeholder="HR screen, tehnički, finalni…" value={r?.title ?? ''} /></div>
        <div class="field"><label>Početak (Beograd) *</label><input type="datetime-local" name="starts_at" required value={r ? utcToLocal(r.starts_at) : defaultStart ?? ''} /></div>
        <div class="field"><label>Trajanje, min</label><input name="duration_min" inputmode="numeric" value={r?.duration_min ?? 45} /></div>
        <div class="field"><label>Sa kim</label><input name="with_whom" value={r?.with_whom ?? ''} /></div>
      </div>
      <div class="form-grid">
        <div class="field"><label>Link ili adresa</label><input name="location" placeholder="https://meet.google.com/…" value={r?.location ?? ''} /></div>
        <div class="field"><label>Beleške</label><input name="notes" value={r?.notes ?? ''} /></div>
      </div>
      <div class="form-actions"><button type="submit" class="btn btn-solid btn-sm">Sačuvaj intervju</button></div>
    </form>
  );
}

// ------------------------------------------------------------------ month grid

const TZ = 'Europe/Belgrade';
const dayKey = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(iso));
const hhmm = (iso: string) => new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

type Kind = 'iv' | 'fu' | 'applied' | 'found';
interface CalEvent { day: string; kind: Kind; status: JobStatus; time?: string; label: string; sub: string; href: string }

const KIND_LABEL: Record<Kind, string> = { iv: 'Intervju', fu: 'Podsetnik', applied: 'Prijava poslata', found: 'Pronađen oglas' };
const KIND_ICON: Record<Kind, IconName> = { iv: 'sat', fu: 'zvono', applied: 'posalji', found: 'novi' };
const KIND_DEFAULT_ON: Kind[] = ['iv', 'fu', 'applied'];
const WD_LONG = ['ponedeljak', 'utorak', 'sreda', 'četvrtak', 'petak', 'subota', 'nedelja'];

function Ev({ e, cls }: { e: CalEvent; cls: string }) {
  return (
    <a href={e.href} class={`${cls} kind-${e.kind}`} data-kind={e.kind} data-status={e.status} title={`${KIND_LABEL[e.kind]}: ${e.label}, ${e.sub}`}>
      {e.kind === 'iv' ? <b>{e.time}</b> : <Icon n={KIND_ICON[e.kind]} />}<span data-pii>{e.label}</span>
    </a>
  );
}

function MonthGrid({ ym, events, today, selected }: { ym: string; events: CalEvent[]; today: string; selected: string }) {
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const offset = (first.getUTCDay() + 6) % 7; // Monday first
  const start = new Date(Date.UTC(y, m - 1, 1 - offset));
  const days: string[] = [];
  for (let i = 0; i < 42; i++) days.push(new Date(start.getTime() + i * 86400000).toISOString().slice(0, 10));
  const weeks = days[35].slice(0, 7) === ym ? 6 : 5;
  const byDay = new Map<string, CalEvent[]>();
  const KO: Kind[] = ['iv', 'fu', 'applied', 'found'];
  for (const e of events) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  const order = (a: CalEvent, b: CalEvent) => KO.indexOf(a.kind) - KO.indexOf(b.kind) || (a.time ?? '').localeCompare(b.time ?? '');
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const sel = (byDay.get(selected) ?? []).sort(order);
  const selDate = new Date(selected + 'T12:00:00Z');
  const selLabel = `${WD_LONG[(selDate.getUTCDay() + 6) % 7]}, ${Number(selected.slice(8))}. ${MONTHS[Number(selected.slice(5, 7)) - 1]}`;
  const dayHref = (d: string) => `/calendar?m=${d.slice(0, 7)}&d=${d}`;
  const inMonth = events.filter((e) => e.day.slice(0, 7) === ym);

  return (
    <div class="panel calx" id="cal">
      <div class="ch calx-head">
        <h2 class="calx-month">{MONTHS[m - 1]} {y}</h2>
        <div class="cal-nav" id="calFilters">
          <details class="dd">
            <summary class="btn btn-sm">Prikaži<Icon n="dole" /></summary>
            <div class="dd-menu right">
              {KO.map((k) => (
                <button type="button" class="fchip dd-opt" data-f="kind" data-v={k} aria-pressed={KIND_DEFAULT_ON.includes(k) ? 'true' : 'false'}>
                  <Icon n={KIND_ICON[k]} />{KIND_LABEL[k]}<em>{inMonth.filter((e) => e.kind === k).length}</em><span class="dd-ok"><Icon n="ok" /></span>
                </button>
              ))}
            </div>
          </details>
          <details class="dd">
            <summary class="btn btn-sm">Status<Icon n="dole" /></summary>
            <div class="dd-menu right">
              {STATUSES.map((st) => (
                <button type="button" class="fchip dd-opt" data-f="status" data-v={st} aria-pressed="true">
                  <StageMark s={st} />{STATUS_LABEL[st]}<em>{inMonth.filter((e) => e.status === st).length}</em><span class="dd-ok"><Icon n="ok" /></span>
                </button>
              ))}
              <button type="button" class="fchip dd-opt" id="calReset">Vrati podrazumevano</button>
            </div>
          </details>
          <a href={`/calendar?m=${prev}`} class="nb" aria-label="Prethodni mesec"><Icon n="levo" /></a>
          <a href="/calendar?view=mesec" class="btn btn-sm">Danas</a>
          <a href={`/calendar?m=${next}`} class="nb" aria-label="Sledeći mesec"><Icon n="des" /></a>
        </div>
      </div>

      <div class="calx-body">
        <div class="calx-grid">
          {WD.map((d, i) => <div class={`calx-wd ${i > 4 ? 'we' : ''}`}>{d}</div>)}
          {days.slice(0, weeks * 7).map((d, i) => {
            const ev = (byDay.get(d) ?? []).sort(order);
            const out = d.slice(0, 7) !== ym;
            const cls = ['calx-day', out && 'out', d === today && 'today', d === selected && 'sel', i % 7 > 4 && 'we', d < today && 'past'].filter(Boolean).join(' ');
            return (
              <div class={cls}>
                <a href={dayHref(d)} class="calx-n" aria-label={`Otvori ${d}`}>{Number(d.slice(8))}</a>
                {!out && <button type="button" class="calx-add" data-new-iv={d} data-tip="Zakaži intervju za ovaj dan" aria-label="Zakaži intervju"><Icon n="plus" /></button>}
                {!out && (
                  <div class="calx-evs">
                    {ev.map((e) => <Ev e={e} cls="calx-e" />)}
                    <a href={dayHref(d)} class="calx-x" hidden></a>
                  </div>
                )}
                {!out && ev.length > 0 && <a href={dayHref(d)} class="calx-dots" aria-hidden="true" tabindex={-1}>{ev.map((e) => <i data-kind={e.kind} data-status={e.status}></i>)}</a>}
              </div>
            );
          })}
        </div>

        <div class="calx-agenda">
          <div class="calx-agenda-head">
            <h3 class="calx-agenda-day">{selected === today ? 'Danas, ' : ''}{selLabel}</h3>
            <button type="button" class="nb" data-new-iv={selected} aria-label="Zakaži intervju za ovaj dan" data-tip="Zakaži intervju"><Icon n="plus" /></button>
          </div>
          <ul class="calx-list">
            {sel.map((e) => (
              <li data-kind={e.kind} data-status={e.status}>
                <a href={e.href} class="calx-item">
                  <span class="ric">{e.time ? <b>{e.time}</b> : <Icon n={KIND_ICON[e.kind]} />}</span>
                  <span class="calx-what"><b data-pii>{e.label}</b><span>{KIND_LABEL[e.kind]}, {e.sub}</span></span>
                </a>
              </li>
            ))}
          </ul>
          <div class="calx-empty" id="calEmpty" hidden={sel.length > 0}>Ništa za ovaj dan.</div>
        </div>
      </div>
      <script src="/calendar.js" defer></script>
    </div>
  );
}

const sayDay = (d: string) => `${WD_LONG[(new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7]} ${Number(d.slice(8))}. ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

const CalTop = ({ today, month }: { today: string; month?: boolean }) => (
  <Topbar right={<>
    <div class="view-toggle">
      <a href="/calendar" class={month ? '' : 'active'} aria-current={month ? undefined : 'true'}>Linija</a>
      <a href="/calendar?view=mesec" class={month ? 'active' : ''} aria-current={month ? 'true' : undefined}>Mesec</a>
    </div>
    <button type="button" class="btn btn-go btn-sm add" data-new-iv={today} aria-label="Zakaži intervju"><Icon n="plus" /><span>Zakaži intervju</span></button>
  </>} />
);
const CalFlash = ({ ok }: { ok: string }) => <Flash>{ok === 'del' ? 'Intervju je obrisan.' : ok === 'fb' ? 'Ocena je sačuvana.' : 'Intervju je sačuvan.'}</Flash>;
const IvDialog = ({ jobs }: { jobs: { id: number; company: string; title: string }[] }) => (
  <dialog id="ivDlg" class="iv-dlg" aria-labelledby="ivDlgT">
    <div class="iv-dlg-h">
      <h2 id="ivDlgT">Zakaži intervju</h2>
      <button type="button" class="rnd" data-dlg-close aria-label="Zatvori"><Icon n="x" /></button>
    </div>
    <InterviewForm jobs={jobs} back="/calendar" />
  </dialog>
);

/** Tamna kartica: sledeći razgovor, sa dugmetom za pripremu. */
function NextIv({ r, today }: { r?: InterviewRow; today: string }) {
  if (!r) {
    return (
      <section class="tus s7 next-iv">
        <div><h2>Nema zakazanih razgovora</h2><p>Kad ga zakažeš, podsetnik ti stiže dan ranije i sat pre početka.</p></div>
        <div><button type="button" class="btn" data-new-iv={today}>Zakaži intervju</button></div>
      </section>
    );
  }
  const d = dayKey(r.starts_at), left = Math.max(0, Date.parse(r.starts_at) - Date.now()), h = Math.floor(left / 3600e3);
  const said = d === today ? 'Danas' : Date.parse(d) - Date.parse(today) === 86400e3 ? 'Sutra' : null;
  return (
    <section class="tus s7 next-iv">
      <div class="ch"><h2>{said ? `${said}, ${sayDay(d)}` : sayDay(d).replace(/^./, (x) => x.toUpperCase())}</h2><span>{left === 0 ? 'razgovor je počeo' : h < 48 ? `za ${h} h ${Math.floor((left % 3600e3) / 60e3)} min` : `za ${Math.floor(h / 24)} dana`}</span></div>
      <div class="next-iv-b">
        <div><b class="big">{hhmm(r.starts_at)}</b><p><span data-pii>{r.company ?? 'Intervju'}</span>{r.title ? `, ${r.title}` : ''}{r.with_whom ? <span data-pii>{`, ${r.with_whom}`}</span> : ''}. {r.job_title}</p></div>
        <a href={r.job_id ? `/jobs/${r.job_id}?tab=intervjui#fb-${r.id}` : '/calendar?view=mesec'} class="btn">{r.brief ? 'Otvori pripremu' : 'Otvori razgovor'}</a>
      </div>
    </section>
  );
}

calendarRoutes.get('/calendar', async (c) => {
  const user = c.get('user') as SessionUser;
  const [up, past, token, jobsRes] = await Promise.all([
    upcomingInterviews(c.env.DB),
    pastInterviews(c.env.DB, 30),
    icsToken(c.env.DB),
    c.env.DB.prepare("SELECT id, company, title FROM jobs WHERE status IN ('applied','interview','offer','ready','review') ORDER BY status = 'interview' DESC, company").all<{ id: number; company: string; title: string }>(),
  ]);
  void past; void token;
  const ok = c.req.query('ok');
  const today = dayKey(new Date().toISOString());
  const month = c.req.query('view') === 'mesec' || !!c.req.query('m') || !!c.req.query('d');
  const legacy = c.req.query('view') === 'intervjui';
  if (!month && !legacy) {
    const od = c.req.query('od') ?? '';
    const from = mondayOf(/^\d{4}-\d{2}-\d{2}$/.test(od) && !Number.isNaN(Date.parse(od)) ? od : today);
    const DB = c.env.DB;
    const [lj, mails, runs] = await Promise.all([
      DB.prepare("SELECT id, company, title, status, fit, trust, applied_at, found_at, follow_up_on, todo, todo_due, stage FROM jobs WHERE status IN ('applied','interview','offer') ORDER BY applied_at DESC LIMIT 150").all<LineJob>(),
      DB.prepare("SELECT job_id, (SELECT direction FROM emails e2 WHERE e2.job_id = e.job_id ORDER BY sent_at DESC LIMIT 1) AS dir FROM emails e WHERE job_id IS NOT NULL GROUP BY job_id").all<{ job_id: number; dir: string }>(),
      DB.prepare("SELECT DISTINCT date(started_at, '+1 hour') AS d FROM agent_runs WHERE started_at >= ?").bind(from).all<{ d: string }>(),
    ]);
    const jobs = lj.results ?? [];
    const mail = new Set((mails.results ?? []).filter((r) => r.dir === 'in').map((r) => r.job_id));
    const day = jobs.filter((j) => j.follow_up_on === today && j.status === 'applied').map((j) => ({ href: `/jobs/${j.id}`, icon: 'zvono' as IconName, waits: true, t: j.company, d: 'Danas je dan za podsetnik.' }));
    const due = jobs.filter((j) => j.todo && j.todo_due === today).map((j) => ({ href: `/jobs/${j.id}`, icon: 'sat' as IconName, waits: true, t: j.company, d: `Danas je rok: ${j.todo}` }));
    const ivs = up.filter((r) => dayKey(r.starts_at) === today).map((r) => ({ href: r.job_id ? `/jobs/${r.job_id}?tab=intervjui#fb-${r.id}` : '/calendar', icon: 'kal' as IconName, waits: false, t: r.company ?? r.title ?? 'Intervju', d: `${hhmm(r.starts_at)}${r.title ? `, ${r.title}` : ''}` }));
    return c.html(
      <Layout title="Kalendar" active="calendar" user={user}>
        <CalTop today={today} />
        <div class="content">
          {ok && <CalFlash ok={ok} />}
          <h1 class="vh">Kalendar</h1>
          <Line jobs={jobs} ivs={up} mail={mail} runs={(runs.results ?? []).map((r) => r.d)} today={today} from={from} />
          <div class="g12">
            <NextIv r={up[0]} today={today} />
            <section class="panel s5">
              <div class="ch"><h2>Danas, {sayDay(today)}</h2></div>
              {ivs.length + due.length + day.length === 0 ? <p class="quiet">Danas nemaš ništa zakazano.</p> : (
                <div class="rows">
                  {[...ivs, ...due, ...day].slice(0, 3).map((x) => (
                    <a href={x.href} class="row" {...(x.href.startsWith('/jobs/') ? { 'data-panel': '.job-page', 'data-panel-wide': '', 'data-panel-title': x.t } : {})}>
                      <span class="ric"><Icon n={x.icon} />{x.waits && <span class="reddot"></span>}</span><span class="rt"><b data-pii>{x.t}</b><span>{x.d}</span></span>
                    </a>
                  ))}
                </div>
              )}
              {day.length + due.length + ivs.length > 3 && <a href={`/calendar?d=${today}`} class="more">Još {day.length + due.length + ivs.length - 3}<Icon n="des" /></a>}
            </section>
          </div>
        </div>
        <IvDialog jobs={jobsRes.results ?? []} />
        <script src="/calendar.js" defer></script>
      </Layout>,
    );
  }

  // Month grid data
  const ym = /^\d{4}-\d{2}$/.test(c.req.query('m') ?? '') ? c.req.query('m')! : today.slice(0, 7);
  const [gy, gm] = ym.split('-').map(Number);
  const from = new Date(Date.UTC(gy, gm - 1, -7)).toISOString();
  const to = new Date(Date.UTC(gy, gm, 8)).toISOString();
  type JRow = { id: number; company: string; title: string; status: JobStatus };
  const tsM = await c.env.DB.prepare("SELECT a.id, a.job_id, a.provider, a.due_at, COALESCE(a.company, j.company) AS company, j.status FROM assessments a LEFT JOIN jobs j ON j.id = a.job_id WHERE a.status = 'invited' AND a.due_at BETWEEN ? AND ?").bind(from.slice(0, 10), to.slice(0, 10)).all<{ id: number; job_id: number | null; provider: string; due_at: string; company: string | null; status: JobStatus | null }>().catch(() => ({ results: [] as { id: number; job_id: number | null; provider: string; due_at: string; company: string | null; status: JobStatus | null }[] }));
  const [ivM, fuM, apM, foM] = await Promise.all([
    c.env.DB.prepare('SELECT i.id, i.job_id, i.title, i.starts_at, i.with_whom, j.company, j.title AS job_title, j.status FROM interviews i LEFT JOIN jobs j ON j.id = i.job_id WHERE i.starts_at BETWEEN ? AND ?').bind(from, to).all<{ id: number; job_id: number | null; title: string | null; starts_at: string; with_whom: string | null; company: string | null; job_title: string | null; status: JobStatus | null }>(),
    c.env.DB.prepare("SELECT id, company, title, status, follow_up_on FROM jobs WHERE status = 'applied' AND follow_up_on BETWEEN ? AND ?").bind(from.slice(0, 10), to.slice(0, 10)).all<JRow & { follow_up_on: string }>(),
    c.env.DB.prepare('SELECT id, company, title, status, applied_at FROM jobs WHERE applied_at BETWEEN ? AND ?').bind(from.slice(0, 10), to.slice(0, 10)).all<JRow & { applied_at: string }>(),
    c.env.DB.prepare('SELECT id, company, title, status, found_at FROM jobs WHERE found_at BETWEEN ? AND ?').bind(from.slice(0, 10), to.slice(0, 10)).all<JRow & { found_at: string }>(),
  ]);
  const calEvents: CalEvent[] = [
    ...(ivM.results ?? []).map((r) => ({ day: dayKey(r.starts_at), kind: 'iv' as const, status: r.status ?? 'interview', time: hhmm(r.starts_at), label: r.company ?? r.title ?? 'Intervju', sub: [r.title, r.with_whom].filter(Boolean).join(' · ') || 'Intervju', href: r.job_id ? `/jobs/${r.job_id}?tab=intervjui#fb-${r.id}` : `/calendar?d=${dayKey(r.starts_at)}` })),
    ...(fuM.results ?? []).map((r) => ({ day: r.follow_up_on.slice(0, 10), kind: 'fu' as const, status: r.status, label: r.company, sub: r.title, href: `/jobs/${r.id}` })),
    ...(tsM.results ?? []).map((r) => ({ day: r.due_at.slice(0, 10), kind: 'fu' as const, status: r.status ?? 'applied', label: r.company ?? r.provider, sub: `Rok za test: ${r.provider}`, href: r.job_id ? `/jobs/${r.job_id}?tab=intervjui#as-${r.id}` : `/tests/${r.id}` })),
    ...(apM.results ?? []).map((r) => ({ day: r.applied_at.slice(0, 10), kind: 'applied' as const, status: r.status, label: r.company, sub: r.title, href: `/jobs/${r.id}` })),
    ...(foM.results ?? []).map((r) => ({ day: r.found_at.slice(0, 10), kind: 'found' as const, status: r.status, label: r.company, sub: r.title, href: `/jobs/${r.id}` })),
  ];
  if (c.req.query('view') === 'intervjui') {
    const q = new URLSearchParams(c.req.query());
    q.delete('view');
    if (q.get('fathom')) return c.redirect(`/veze?${q}`);
    return c.redirect(`/calendar${q.toString() ? `?${q}` : ''}`);
  }
  const qd = c.req.query('d') ?? '';
  const selected = /^\d{4}-\d{2}-\d{2}$/.test(qd) ? qd : ym === today.slice(0, 7) ? today : `${ym}-01`;
  return c.html(
    <Layout title="Kalendar" active="calendar" user={user}>
      <CalTop today={selected >= today ? selected : today} month />
      <div class="content">
        {ok && <CalFlash ok={ok} />}
        <h1 class="vh">Kalendar</h1>
        <MonthGrid ym={ym} events={calEvents} today={today} selected={selected} />
      </div>
      <IvDialog jobs={jobsRes.results ?? []} />
    </Layout>,
  );
});

/** Google Calendar feed and Fathom recordings, shown on the Veze page (Agent → Veze). */
export async function CalendarConnections({ db, origin, badge, note, masked }: { db: D1Database; origin: string; badge?: (k: 'calendar' | 'fathom') => any; note?: (k: 'calendar' | 'fathom') => any; masked?: boolean }) {
  const [up, past, token] = await Promise.all([upcomingInterviews(db), pastInterviews(db, 30), icsToken(db)]);
  const feed = `${origin}/calendar.ics?t=${masked ? '•••••••• (skriveno dok gledaš kao korisnik)' : token}`;
  const fathom = await getConfig(db);
  const { results: loose } = await db.prepare("SELECT id, title, started_at FROM recordings WHERE interview_id IS NULL ORDER BY started_at DESC LIMIT 15").all<{ id: number; title: string | null; started_at: string | null }>();
  const linkable = [...up, ...past];
  return (
    <>
        <div class="panel">
          <div class="panel-head"><h3>Google Calendar</h3>{badge?.('calendar')}</div>
          {note?.('calendar')}
          <ol class="steps-ol">
            <li>Kopiraj link ispod.</li>
            <li>U Google Calendar na računaru: <b>Other calendars → + → From URL</b>, nalepi link i klikni <b>Add calendar</b>.</li>
            <li>Intervjui se pojavljuju sami. Google osvežava ovakav kalendar na nekoliko sati, pa za hitne izmene gledaj ovde.</li>
          </ol>
          <div class="ics-row">
            <input readonly value={feed} id="icsUrl" onclick="this.select()" />
            <button type="button" class="btn btn-solid btn-sm" data-copy-text={feed}><Mi n="kopiraj" />Kopiraj link</button>
          </div>
          <div class="faint" style="font-size:.9rem;margin-top:6px">Link je tajan: ko ga ima, vidi tvoje intervjue. Za iPhone: Settings → Calendar → Accounts → Add Subscribed Calendar.</div>
        </div>

        <div class="panel" id="fathom">
          <div class="panel-head"><h3>Fathom snimci</h3>{badge?.('fathom')}</div>
          {note?.('fathom')}
          {fathom ? (
            <>
              <div class="faint" style="font-size:.86rem;margin-bottom:10px">Kad Fathom završi snimak, Jobseeker ga sam poveže sa intervjuom po vremenu (±90 min) ili po firmi učesnika. Snimci koji nisu intervjui čuvaju se samo kao naslov i vreme, bez transkripta.</div>
              {(loose ?? []).length > 0 && (
                <div class="loose">
                  <div class="k">Snimci bez intervjua</div>
                  {(loose ?? []).map((l) => (
                    <form method="post" action={`/recordings/${l.id}/link`} class="loose-row">
                      <span>{l.title ?? 'Snimak'} <span class="faint mono" style="font-size:.9rem">{l.started_at ? fmtWhen(l.started_at) : ''}</span></span>
                      <select name="interview_id"><option value="">Poveži sa intervjuom…</option>{linkable.map((x) => <option value={x.id}>{fmtWhen(x.starts_at)} · {x.company ?? x.title}</option>)}</select>
                      <button class="btn btn-line btn-sm" type="submit">Poveži</button>
                      <button class="btn btn-line btn-sm" type="submit" formaction={`/recordings/${l.id}/delete`}><Mi n="obrisi" />Ukloni</button>
                    </form>
                  ))}
                </div>
              )}
              <form method="post" action="/fathom/disconnect" style="margin-top:10px" onsubmit="return confirm('Isključiti Fathom? Webhook se briše u Fathom-u.')">
                <button class="btn btn-line btn-sm" type="submit">Isključi Fathom</button>
              </form>
            </>
          ) : (
            <>
              <ol class="steps-ol">
                <li>Napravi besplatan nalog na <a href="https://fathom.video" target="_blank" rel="noopener noreferrer">fathom.video</a> i poveži Google Calendar, da Fathom ulazi u tvoje pozive.</li>
                <li>U Fathom-u: <b>Settings → API Access → Generate API key</b>.</li>
                <li>Nalepi ključ ovde. Jobseeker sam napravi webhook u Fathom-u.</li>
              </ol>
              <form method="post" action="/fathom/connect" class="ics-row">
                <input name="api_key" type="password" required placeholder="Fathom API ključ" autocomplete="off" />
                <button class="btn btn-solid btn-sm" type="submit">Poveži Fathom</button>
              </form>
              <div class="faint" style="font-size:.9rem;margin-top:6px">Ključ se čuva u tvojoj bazi i koristi samo za webhook i preuzimanje snimaka. Pre snimanja pitaj intervjuere da li se slažu.</div>
            </>
          )}
        </div>

    </>
  );
}

async function saveInterview(c: any, id: number | null) {
  const b = await c.req.parseBody();
  const back = s(b.back);
  const startsAt = localToUtc(String(b.starts_at ?? ''));
  const jobId = Number(b.job_id) || null;
  const target = safeBack(back, '/calendar');
  if (!startsAt) return c.redirect(target);
  const dur = Math.max(5, Math.min(600, Number(b.duration_min) || 45));
  const vals = [jobId, s(b.title), startsAt, dur, s(b.location), s(b.with_whom), s(b.notes)];
  const db: D1Database = c.env.DB;
  if (id) await db.prepare(`UPDATE interviews SET job_id=?, title=?, starts_at=?, duration_min=?, location=?, with_whom=?, notes=?, reminded_at=NULL, updated_at=datetime('now') WHERE id=?`).bind(...vals, id).run();
  else {
    await db.prepare('INSERT INTO interviews (job_id, title, starts_at, duration_min, location, with_whom, notes) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(...vals).run();
    if (jobId) {
      const moved = await db.prepare(`UPDATE jobs SET status='interview', updated_at=datetime('now') WHERE id=? AND status IN ('review','ready','applied')`).bind(jobId).run();
      if (moved.meta.changes) await db.batch(statusSideEffects(db, jobId, 'interview'));
      await db.prepare("INSERT INTO job_events (job_id, actor, body) VALUES (?, ?, ?)").bind(jobId, c.get('user')?.name ?? 'Alex', `Zakazan intervju: ${s(b.title) ?? 'Intervju'}, ${fmtWhen(startsAt)}`).run();
    }
  }
  return c.redirect(target + (target.includes('?') ? '&' : '?') + 'ok=iv');
}
calendarRoutes.post('/interviews', (c) => saveInterview(c, null));
calendarRoutes.post('/interviews/:id', (c) => saveInterview(c, Number(c.req.param('id'))));
calendarRoutes.post('/interviews/:id/brief', async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  await c.env.DB.prepare(`UPDATE interviews SET brief_status = 'requested', updated_at = datetime('now') WHERE id = ?`).bind(id).run();
  return c.redirect(safeBack(b.back, '/calendar'));
});
calendarRoutes.post('/interviews/:id/delete', async (c) => {
  const b = await c.req.parseBody();
  await c.env.DB.prepare('DELETE FROM interviews WHERE id = ?').bind(Number(c.req.param('id'))).run();
  const back = s(b.back);
  return c.redirect(safeBack(back, '/calendar?ok=del'));
});

/** Public, token-protected iCalendar feed for Google/Apple Calendar. */
calendarRoutes.get('/calendar.ics', async (c) => {
  const t = c.req.query('t') ?? '';
  const token = await icsToken(c.env.DB);
  if (!t || !sameToken(t, token)) return c.text('Not found', 404);
  const rows = await allInterviews(c.env.DB);
  // Pamti kad je kalendar povučen (Google Calendar importer), za status na stranici Veze.
  if (/google|calendar|ical|dav/i.test(c.req.header('user-agent') ?? '')) {
    later(c, 
      c.env.DB.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('ics_last_fetch', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(new Date().toISOString()).run(),
    );
  }
  return new Response(buildIcs(rows, new URL(c.req.url).origin), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300', 'content-disposition': 'inline; filename="jobseeker.ics"' },
  });
});
