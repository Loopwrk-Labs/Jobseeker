import { OfferMoment, markOfferSeen, unseenOffer } from '../../lib/offer';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { FOLLOW_UP_DAYS } from '../../types';
import type { Env, SessionUser, JobRow, JobStatus } from '../../types';
import { STATUSES, STATUS_LABEL, STATUS_COLOR, LEVEL_LABEL, SOURCE_LABEL, isStatus, isLevel } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { StatusPill, LevelTag, FitBadge, Flash, safeUrl, hostOf, fmtDate, fmtDateTime, todayISO, SalaryTag, RisksText, salaryText } from '../../views/helpers';
import { getRates } from '../fx/service';
import { CalcPanel, type CalcOffer } from '../calculator/view';
import { parseRisks, parseHours, type Fact } from './facts';
import { importFromUrl } from './import';
import { JobDescription } from '../../views/jd';
import { AssessmentList, assessmentsForJob } from '../assessments/routes';
import { jobInterviews, extrasFor } from '../calendar/service';
import { InterviewItem, InterviewForm } from '../calendar/routes';
import { jobContacts, ContactChip, ContactForm } from '../contacts/routes';
import { listCvs } from '../materials/routes';
import { AskClaude, PROMPTS } from '../../lib/claude';
import { renderMarkdown } from '../../lib/markdown';
import { raw } from 'hono/html';
const fmtMoney = (n: number, cur: string) => `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(n)} ${cur}`;
import { fmtWhen } from '../../lib/tz';
import { getGroups } from '../../lib/groups';
import { parseDateInput, stripDashes, addDaysISO } from '../../lib/format';
import { atsScan, atsTone, variantsFor } from '../../lib/ats';
import { cvFor, jobCvLinks } from '../cv/service';
import { notFoundPage } from '../../views/notfound';
import { RejectionPanel, getRejection } from '../rejections/routes';
import { TrustBadge, TrustPanel } from '../trust/view';
import { scamSignals } from '../trust/signals';
import { StageDots, TodoChip, NextIvChip, StagePanel, STAGE_KEYS } from './stage';
import { ReadyHero, ReviewHero, DetailCards, CvRequest, NextSteps } from './overview';
import { GapChip, GapPanel } from './gapsView';
import { KCard, SIGNAL_ICONS, cardNext } from './card';
import { FitRing, Icon, IconSprite, StageMark, Mi } from '../../views/icon';
import { jobEmails } from '../emails/routes';
import { lastStep } from '../../lib/mailfmt';
import { invalidateGaps, reportFor, cardGaps, type CardGap } from '../../lib/gapsStore';
import {
  listJobs,
  getJob,
  createJob,
  updateJob,
  setStatus,
  setFollowUp,
  addEvent,
  listEvents,
  getPackage,
  savePackage,
  excludeJob,
  deleteJob,
  statusSideEffects,
  type JobInput,
} from './service';

type Vars = { user: SessionUser | null };
export const jobRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const OK_MSG: Record<string, string> = {
  cv: 'CV za ovaj oglas je sačuvan.',
  cvreq: 'Agent pravi prilagođen CV. Obično traje nekoliko minuta; osveži stranicu.',
  cvreqq: 'Zahtev je sačuvan, ali agent nije mogao odmah da se pokrene. CV će napraviti pri sledećem pokretanju.',
  cvreqm: 'Zahtev je sačuvan. Veliki agent pravi CV pri sledećem pokretanju (radnim danima ujutru); za odmah pokreni ga sa Run now (Agent → Pokretanje).',
  ats: 'Tekst oglasa je sačuvan; ATS poklapanje je preračunato.',
  cvlink: 'Napravljen je novi link za CV.',
  stage: 'Faza procesa je sačuvana.',
  todo: 'Zadatak je sačuvan.',
  tododone: 'Zadatak je označen kao urađen.',
  trust: 'Ocena legitimnosti je sačuvana.',
  rej: 'Odbijenica je sačuvana.',
  rejtpl: 'Odgovor je vraćen na šablon.',
  created: 'Posao je dodat.',
  saved: 'Sačuvano.',
  status: 'Status je promenjen.',
  note: 'Beleška je dodata.',
  pkg: 'Paket je sačuvan.',
  ans: 'Odgovor je sačuvan u biblioteku.',
  imported: 'Oglas je uvezen. Fit, nivo, domen i rizike dopunjuje agent pri sledećem pokretanju.',
  exists: 'Ovaj oglas je već u bazi.',
  iv: 'Intervju je sačuvan.',
  ct: 'Kontakt je sačuvan.',
  fb: 'Ocena intervjua je sačuvana.',
  fu: 'Follow-up je podešen.',
  excluded: 'Posao je izbačen. Agent ga više neće vraćati.',
  deleted: 'Posao je obrisan.',
};

function str(v: unknown): string | null {
  const s = String(v ?? '').trim();
  return s ? s : null;
}

function readInput(body: Record<string, unknown>): JobInput | string {
  const company = str(body.company);
  const title = str(body.title);
  if (!company || !title) return 'Firma i pozicija su obavezne.';
  const fitN = Number(String(body.fit ?? '').trim());
  const url = str(body.url);
  if (url && !safeUrl(url)) return 'Link mora da počinje sa http:// ili https://';
  return {
    company,
    title,
    level: isLevel(body.level) ? body.level : 'head',
    fit: Number.isInteger(fitN) && fitN >= 1 && fitN <= 10 ? fitN : null,
    location: str(body.location),
    contract_type: str(body.contract_type),
    domain: str(body.domain),
    url,
    risks: str(body.risks) && stripDashes(str(body.risks)!),
    next_step: str(body.next_step),
    notes: str(body.notes),
    ...readSalary(body),
  };
}

function numOrNull(v: unknown): number | null {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return String(v ?? '').trim() && isFinite(n) && n > 0 ? n : null;
}

function readSalary(body: Record<string, unknown>) {
  let min = numOrNull(body.salary_min);
  let max = numOrNull(body.salary_max);
  if (min != null && max != null && min > max) [min, max] = [max, min];
  const has = min != null || max != null;
  const cur = String(body.salary_currency ?? '');
  const per = String(body.salary_period ?? '');
  const kind = String(body.salary_kind ?? '');
  return {
    salary_min: min,
    salary_max: max,
    salary_currency: has ? (['EUR', 'USD', 'GBP', 'RSD'].includes(cur) ? cur : 'EUR') : null,
    salary_period: has ? (['month', 'year', 'hour'].includes(per) ? per : 'month') : null,
    salary_kind: has ? (kind === 'net' ? 'net' : 'gross') : null,
  };
}

/** Contractor-style postings default the calculator to the paušal view. */
export function defaultCalcMode(j: JobRow): 'emp' | 'pausal' | 'frilenser' {
  const t = `${j.contract_type ?? ''} ${j.risks ?? ''}`.toLowerCase();
  if (/upwork|freelanc|contra\b|braintrust/.test(t)) return 'frilenser';
  return /contractor|contract|b2b|hourly|ugovor o delu|paušal/.test(t) && !/ugovor o radu|permanent/.test(t) ? 'pausal' : 'emp';
}

export function offerOf(j: JobRow): CalcOffer | null {
  const label = salaryText(j);
  if (!label) return null;
  const min = (j.salary_min ?? j.salary_max)!;
  const max = (j.salary_max ?? j.salary_min)!;
  return { min, max, currency: j.salary_currency ?? 'EUR', period: j.salary_period ?? 'month', kind: j.salary_kind ?? 'gross', label };
}

const CONF_LABEL: Record<string, string> = { high: 'visoka pouzdanost', medium: 'srednja pouzdanost', low: 'niska pouzdanost' };
const KIND_WORD: Record<string, string> = { gross: 'bruto', net: 'neto', invoice: 'faktura' };

/** Market estimate on the Plata tab: band, the three numbers to negotiate with, and the line to say. */
function MarketView({ m, job }: { m: MarketRow; job: JobRow }) {
  const cur = m.market_currency ?? 'EUR';
  const per = m.market_period === 'year' ? '/ god.' : m.market_period === 'hour' ? '/ h' : '/ mes.';
  const kind = m.market_kind ? ` ${KIND_WORD[m.market_kind] ?? ''}` : '';
  const steps: [string, number | null, string][] = [['Minimum', m.floor_amount, 'ispod ovoga ne ideš'], ['Meta', m.target_amount, 'ovo tražiš'], ['Ambiciozno', m.stretch_amount, 'prvi broj ako pitaju „koliko želiš“']];
  return (
    <>
      <div class="mk-head">
        <div>
          <div class="k">{salaryText(job) ? 'Plata iz oglasa' : 'Procena tržišta'}{m.confidence && <span class={`mk-conf mk-${m.confidence}`}>{CONF_LABEL[m.confidence] ?? m.confidence}</span>}</div>
          <div class="mk-band">
            {salaryText(job) && <><SalaryTag job={job} /> <span class="faint">· tržište </span></>}
            {m.market_min != null ? `${fmtMoney(m.market_min, cur)} – ${fmtMoney(m.market_max ?? m.market_min, cur)}` : '—'}<span class="faint"> {per}{kind}</span>
          </div>
          {m.role_group && <div class="faint mk-grp">Grupa: {m.role_group} · ažurirano {fmtDate(m.updated_at)}</div>}
        </div>
      </div>
      {steps.some(([, v]) => v != null) && (
        <div class="mk-steps">
          {steps.map(([l, v, d]) => v != null && (
            <div class={`mk-step${l === 'Meta' ? ' on' : ''}`}><span class="k">{l}</span><b>{fmtMoney(v, cur)}</b><span class="faint">{per}{kind} · {d}</span></div>
          ))}
        </div>
      )}
      {m.rationale && <div class="mk-why">{m.rationale}</div>}
      {m.expectation_line && (
        <div class="field pkg-field">
          <div class="pkg-label"><label>Kad pitaju za očekivanja</label><button type="button" class="btn btn-line btn-sm" data-copy-text={m.expectation_line}><Mi n="kopiraj" />Kopiraj</button></div>
          <div class="prewrap quote">{m.expectation_line}</div>
        </div>
      )}
      {m.counter_amount != null && <div class="faint" style="font-size:.86rem;margin:8px 0">Predlog kontraponude: <b>{fmtMoney(m.counter_amount, cur)}</b></div>}
      {m.counter_text && (
        <div class="field pkg-field">
          <div class="pkg-label"><label>Tekst za pregovore</label><button type="button" class="btn btn-line btn-sm" data-copy-text={m.counter_text}><Mi n="kopiraj" />Kopiraj</button></div>
          <div class="prewrap quote">{m.counter_text}</div>
        </div>
      )}
      {m.market_sources && <details class="calc-sec"><summary>Izvori</summary><div class="prose sources" style="padding:0;font-size:.9rem">{raw(renderMarkdown(m.market_sources))}</div></details>}
    </>
  );
}

/** A market estimate used as the posting's salary when the posting has none. */
function estimateOffer(m: MarketRow | null): CalcOffer | null {
  if (!m || m.market_min == null) return null;
  const cur = m.market_currency ?? 'EUR';
  const per = m.market_period ?? 'month';
  const max = m.market_max ?? m.market_min;
  const unit = per === 'year' ? '/ god.' : per === 'hour' ? '/ h' : '/ mes.';
  return { min: m.market_min, max, currency: cur, period: per, kind: m.market_kind ?? 'gross', estimate: true, target: m.target_amount,
    label: `${fmtMoney(m.market_min, cur)}–${fmtMoney(max, cur)} ${unit} ${KIND_WORD[m.market_kind ?? 'gross']} (procena)` };
}

/** Link to the big calculator, prefilled with this job's salary (upper bound). */
export function calcLink(j: JobRow): string {
  const o = offerOf(j);
  if (!o) return '/calculator';
  const mode = defaultCalcMode(j);
  const kind = o.kind === 'net' ? 'net' : mode === 'emp' ? 'gross1' : 'invoice';
  const q = new URLSearchParams({ a: String(o.max), c: o.currency, p: o.period, k: kind, m: mode, l: `${j.company} · ${o.label}` });
  return `/calculator?${q}`;
}

/** Kartica po koloni pre „Prikaži još“ (isto i u CSS-u: .col .kc:nth-child). */
const SHOWN = 8;
/** Redosled na tabli; SIDE su uvek skupljene uz desnu ivicu. */
const BOARD: JobStatus[] = ['review', 'ready', 'interview', 'applied', 'rejected'];
const SIDE: JobStatus[] = ['applied', 'rejected'];
const SHORT_STATUS: Record<JobStatus, string> = { review: 'Pregled', ready: 'Spremno', applied: 'Poslato', interview: 'Intervju', offer: 'Ponuda', rejected: 'Odbijeno' };
const plural = (n: number, one: string, few: string, many: string) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many; };
const SORT_LABEL = { fit: 'Po oceni', found: 'Najnoviji', updated: 'Izmenjeni', company: 'Firma A–Z' } as const;

function dueTag(j: JobRow) {
  if (j.status !== 'applied' || !j.follow_up_on) return null;
  const t = todayISO();
  if (j.follow_up_on > t) return <span class="due">podsetnik {fmtDate(j.follow_up_on)}</span>;
  return <span class="due over"><span class="reddot"></span>podsetnik {j.follow_up_on === t ? 'danas' : 'kasni'}</span>;
}

// Small at-a-glance icons on Kanban cards.
interface CardExtra {
  mail?: { n: number; waiting: boolean };
  pkg: boolean;
  est?: { target: number | null; min: number | null; max: number | null; cur: string; conf: string | null };
  ivN?: number;
  platform?: string;
  gap?: CardGap;
}

/** Pull one labelled line out of risks, e.g. riskLine(j, 'Prijava') → "lako, kratka forma". */
function riskLine(job: JobRow, label: string): string | null {
  const m = (job.risks ?? '').match(new RegExp(`(?:^|\\n)\\s*[-•]?\\s*${label}:\\s*([^\\n]+)`, 'i'));
  return m ? m[1].trim() : null;
}

function CardIcons({ job, x, full = false }: { job: JobRow; x: CardExtra; full?: boolean }) {
  const days = Math.max(0, Math.floor((Date.now() - new Date((job.updated_at ?? job.found_at ?? '').replace(' ', 'T') + (String(job.updated_at ?? '').includes('Z') ? '' : 'Z')).getTime()) / 86400e3));
  const host = job.url ? hostOf(job.url)?.replace(/^(www|jobs|careers|apply|boards)\./, '').split('.')[0] : null;
  const remote = /remote|daljin/i.test(`${job.location ?? ''} ${job.contract_type ?? ''}`);
  const items: [string, string, string][] = [];
  const cvQueued = !!job.cv_requested_at && (!job.cv_tailored_at || job.cv_requested_at > job.cv_tailored_at);
  if (cvQueued) items.push(['cvq', 'CV', `Agent je primio zahtev (${fmtDate(job.cv_requested_at!.slice(0, 10))}) i napraviće prilagođen CV pri sledećem pokretanju.`]);
  else if (job.cv_tailored) items.push(['cv', 'CV', 'Prilagođen CV je spreman']);
  if (x.pkg) items.push(['pkg', 'Paket', 'Cover letter i odgovori su spremni']);
  if (x.gap?.total) items.push([x.gap.have / x.gap.total >= 0.8 ? 'atshi' : x.gap.have / x.gap.total >= 0.5 ? 'ats' : 'atslo', `Obavezno ${x.gap.have} od ${x.gap.total}`, `Obavezni zahtevi iz oglasa koje pokriva tvoj CV: ${x.gap.have} od ${x.gap.total}.${x.gap.ko === 'risk' ? ' Neki knockout uslov možda ne prolazi.' : ''}`]);
  else if (job.ats_score != null && job.ats_score >= 0) items.push([job.ats_score >= 70 ? 'atshi' : job.ats_score >= 45 ? 'ats' : 'atslo', `ATS ${job.ats_score}%`, `Poklapanje CV-a sa ključnim rečima iz oglasa: ${job.ats_score}%.${job.ats_score < 45 ? ' Prilagođen CV bi pomogao.' : ''}`]);
  else if (job.ats_keywords) items.push(['ats', 'ATS', 'Ima ključne reči iz oglasa za ATS']);
  const ageDays = job.found_at ? Math.floor((Date.now() - Date.parse(job.found_at.slice(0, 10) + 'T12:00:00Z')) / 86400e3) : 0;
  if ((job.status === 'review' || job.status === 'ready') && ageDays >= 21) items.push(['old', `${ageDays} d`, `Oglas je nađen pre ${ageDays} dana. Možda je zatvoren ili „večiti“ oglas: proveri pre prijave.`]);
  if (x.mail) items.push([x.mail.waiting ? 'mailin' : 'mail', `${x.mail.n} mejl${x.mail.n === 1 ? '' : 'ova'}`, x.mail.waiting ? 'Poslednji mejl je od njih: možda čeka tvoj odgovor' : `${x.mail.n} mejlova u prepisci`]);
  if (x.est?.target != null && job.salary_min == null && job.salary_max == null) {
    const cur = x.est.cur;
    items.push(['est', `≈ ${fmtMoney(x.est.target, cur)}`, `Procena tržišta: ${x.est.min != null ? `${fmtMoney(x.est.min, cur)}–${fmtMoney(x.est.max ?? x.est.min, cur)}` : ''}. Tvoja meta ${fmtMoney(x.est.target, cur)}${x.est.conf ? ` · pouzdanost: ${x.est.conf === 'high' ? 'visoka' : x.est.conf === 'low' ? 'niska' : 'srednja'}` : ''}.`]);
  }
  if (job.ml_score != null && !job.applied_at) items.push([job.ml_score >= 65 ? 'mlhi' : 'ml', `Ukus ${job.ml_score}%`, `Model ukusa: ${job.ml_score}% liči na oglase na koje se prijavljuješ.\n${job.ml_explain ?? ''}`]);
  const prijava = riskLine(job, 'Prijava');
  if (prijava) items.push(['ap', `Prijava: ${prijava.split(/[\s,;(]/)[0]}`, `Prijava: ${prijava}`]);
  if (remote) items.push(['rem', 'Remote', job.location ?? 'Remote']);
  if (job.contract_type) items.push(['ctr', job.contract_type.split(/[,(]/)[0].trim().slice(0, 14), job.contract_type]);
  const rv = riskLine(job, 'Radno vreme');
  if (rv) items.push(['hrs', rv.split(';')[0].slice(0, 14), `Radno vreme: ${rv}`]);
  if (x.ivN) items.push(['ivn', `${x.ivN} ${x.ivN === 1 ? 'razgovor' : 'razgovora'}`, `${x.ivN} zakazan${x.ivN === 1 ? '' : 'ih'} ili održan${x.ivN === 1 ? '' : 'ih'} razgovora`]);
  const steps = (job.process ?? '').split('\n').filter((l) => l.trim()).length;
  if (steps >= 2) items.push(['proc', `${steps} koraka`, `Proces firme: ${(job.process ?? '').split('\n').filter((l) => l.trim()).join(' → ')}`]);
  for (const [k, lab] of [['iso', 'Isključivost'], ['mon', 'Monitoring'], ['met', 'Sastanci']] as const) {
    const v = riskLine(job, lab);
    if (v && !/nije pomenut/i.test(v)) items.push([k, `${lab}: ${v.split(/[\s,;(]/)[0]}`, `${lab}: ${v}`]);
  }
  if (x.platform) items.push(['plat', x.platform.slice(0, 16), `Agent je našao oglas na: ${x.platform}`]);
  if (job.found_at) items.push(['fnd', `nađen ${fmtDate(job.found_at)}`, `Agent je našao oglas ${fmtDate(job.found_at)}`]);
  const LIMIT = 6;
  const shown = full ? items : items.slice(0, LIMIT);
  const hidden = full ? [] : items.slice(LIMIT);
  return (
    <div class={`ci${full ? ' ci-full' : ''}`}>
      {shown.map(([k, t, title]) => <span class={`ci-i ${k}`} data-tip={title}>{t}</span>)}
      {hidden.length > 0 && <span class="ci-i more" data-tip={hidden.map(([, , t]) => t).join(' · ')}>+{hidden.length}</span>}
      <span class="ci-meta" data-tip={`Poslednja promena pre ${days} dana${host ? ` · ${host}` : ''}`}>{host && <><span data-pii>{host}</span> · </>}{days}d</span>
    </div>
  );
}

// ------------------------------------------------------------------ list / board

jobRoutes.get('/jobs', async (c) => {
  const user = c.get('user') as SessionUser;
  // Kanban (Tabla) is the default; the table is opt-in with ?view=grid.
  const view = c.req.query('view') === 'grid' ? 'grid' : 'board';
  const q = (c.req.query('q') ?? '').trim();
  // Nivo se bira u meniju levo (Svi oglasi → Head/Senior, Mid, Junior ops/admin). Stari ?level= i dalje radi.
  const grpQ = c.req.query('grp') ?? c.req.query('level');
  const grpObj = grpQ ? (await getGroups(c.env.DB)).find((g) => g.id === grpQ) : undefined;
  const grp = grpObj?.id;
  const sortQ = c.req.query('sort');
  const sort = sortQ === 'found' || sortQ === 'updated' || sortQ === 'company' ? sortQ : 'fit';
  const stQ = c.req.queries('status') ?? [];
  const statusSel = stQ.filter(isStatus) as JobStatus[];
  const active = statusSel.length ? statusSel : view === 'board' ? STATUSES : (['review', 'ready', 'applied', 'interview', 'offer'] as JobStatus[]);
  const platformQ = Number(c.req.query('platform')) || undefined;
  const platformName = platformQ
    ? (await c.env.DB.prepare('SELECT name FROM platforms WHERE id = ?').bind(platformQ).first<{ name: string }>())?.name ?? null
    : null;
  const platform = platformName ? platformQ : undefined;
  const jobs = await listJobs(c.env.DB, { status: active, group: grpObj, q: q || undefined, sort, platform, light: true });
  const nextIv = new Map<number, string>();
  const mailInfo = new Map<number, { n: number; waiting: boolean }>();
  const hasPkg = new Set<number>();
  const estInfo = new Map<number, NonNullable<CardExtra['est']>>();
  const ivCount = new Map<number, number>();
  const platName = new Map<number, string>();
  let gaps = new Map<number, CardGap>();
  const colQ = c.req.query('col');
  const focus = view === 'board' && isStatus(colQ) ? (colQ as JobStatus) : undefined;
  if (view === 'board') {
    const { results } = await c.env.DB.prepare("SELECT job_id, MIN(starts_at) AS at FROM interviews WHERE starts_at >= strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour') GROUP BY job_id").all<{ job_id: number; at: string }>();
    for (const r of results ?? []) nextIv.set(r.job_id, r.at);
    const [m, pk, est, ivc, pl] = await Promise.all([
      c.env.DB.prepare("SELECT job_id, COUNT(*) AS n, MAX(sent_at) AS last, (SELECT direction FROM emails e2 WHERE e2.job_id = e.job_id ORDER BY sent_at DESC LIMIT 1) AS dir FROM emails e GROUP BY job_id").all<{ job_id: number; n: number; last: string; dir: string }>(),
      c.env.DB.prepare('SELECT job_id FROM packages').all<{ job_id: number }>(),
      c.env.DB.prepare('SELECT job_id, target_amount, market_min, market_max, market_currency, confidence FROM salary_research').all<{ job_id: number; target_amount: number | null; market_min: number | null; market_max: number | null; market_currency: string | null; confidence: string | null }>().catch(() => ({ results: [] })),
      c.env.DB.prepare('SELECT job_id, COUNT(*) AS n FROM interviews WHERE job_id IS NOT NULL GROUP BY job_id').all<{ job_id: number; n: number }>(),
      c.env.DB.prepare('SELECT id, name FROM platforms').all<{ id: number; name: string }>(),
    ]);
    for (const r of m.results ?? []) mailInfo.set(r.job_id, { n: r.n, waiting: r.dir === 'in' });
    for (const r of pk.results ?? []) hasPkg.add(r.job_id);
    for (const r of est.results ?? []) estInfo.set(r.job_id, { target: r.target_amount, min: r.market_min, max: r.market_max, cur: r.market_currency ?? 'EUR', conf: r.confidence });
    for (const r of ivc.results ?? []) ivCount.set(r.job_id, r.n);
    for (const r of pl.results ?? []) platName.set(r.id, r.name);
    gaps = await cardGaps(c.env.DB);
  }
  const columns = focus ? [focus] : statusSel.length ? active : BOARD;
  // Animacija ponude: jednom, čim se nova ponuda pojavi. ?ponuda=proba je samo za gledanje.
  const trial = c.req.query('ponuda') === 'proba';
  const offer = user.imp ? null : await unseenOffer(c.env.DB, jobs.filter((j) => j.status === 'offer'));
  const ok = c.req.query('ok');

  const link = (over: Record<string, string | string[] | undefined>) => {
    const p = new URLSearchParams();
    const merged: Record<string, string | string[] | undefined> = { view: view === 'grid' ? 'grid' : undefined, q: q || undefined, grp, sort: sort === 'fit' ? undefined : sort, status: statusSel, platform: platform ? String(platform) : undefined, col: focus, ...over };
    for (const [k, v] of Object.entries(merged)) {
      if (Array.isArray(v)) v.forEach((x) => p.append(k, x));
      else if (v) p.set(k, v);
    }
    const s = p.toString();
    return s ? `/jobs?${s}` : '/jobs';
  };
  const toggleStatus = (s: JobStatus) => {
    const base = statusSel.length ? statusSel : [];
    return link({ status: base.includes(s) ? base.filter((x) => x !== s) : [...base, s] });
  };

  return c.html(
    <Layout title="Oglasi" active="jobs" user={user}>
      <Topbar right={<>
        {platformName && <a href={link({ platform: undefined })} class="btn btn-sm" data-tip="Ukloni filter">{platformName}<Icon n="x" /></a>}
        <details class="dd">
          <summary class="btn btn-sm">{statusSel.length ? `Status (${statusSel.length})` : 'Status'}<Icon n="dole" /></summary>
          <div class="dd-menu right">
            {STATUSES.map((st) => <a href={toggleStatus(st)} class="dd-opt"><StageMark s={st} />{STATUS_LABEL[st]}{statusSel.includes(st) && <span class="dd-ok"><Icon n="ok" /></span>}</a>)}
            {statusSel.length > 0 && <a href={link({ status: [] })} class="dd-opt">Prikaži sve</a>}
          </div>
        </details>
        {view === 'grid' && (
          <details class="dd">
            <summary class="btn btn-sm">{SORT_LABEL[sort]}<Icon n="dole" /></summary>
            <div class="dd-menu right">
              {(['fit', 'found', 'updated', 'company'] as const).map((k) => <a href={link({ sort: k === 'fit' ? undefined : k })} class="dd-opt">{SORT_LABEL[k]}{sort === k && <span class="dd-ok"><Icon n="ok" /></span>}</a>)}
            </div>
          </details>
        )}
        <div class="view-toggle">
          <a href={link({ view: undefined })} class={view === 'board' ? 'active' : ''} aria-current={view === 'board' ? 'true' : undefined}>Tabla</a>
          <a href={link({ view: 'grid' })} class={view === 'grid' ? 'active' : ''} aria-current={view === 'grid' ? 'true' : undefined}>Tabela</a>
        </div>
        <a href="/jobs/new" class="btn btn-go btn-sm add" aria-label="Dodaj oglas"><Icon n="plus" /><span>Dodaj oglas</span></a>
      </>} />
      <div class="content">
        {ok && OK_MSG[ok] && <Flash>{OK_MSG[ok]}</Flash>}
        {trial ? <OfferMoment trial j={{ id: 0, company: 'Ime firme', title: 'Naziv pozicije', applied_at: null }} /> : offer && <OfferMoment j={offer} />}
        <h1 class="vh">{grpObj ? grpObj.name : 'Svi oglasi'}</h1>
        {(q || statusSel.length > 0) && <p class="found">{jobs.length} {plural(jobs.length, 'oglas', 'oglasa', 'oglasa')}{statusSel.length ? ' u izabranim statusima' : ''}{q ? ` za „${q}“` : ''}. <a href="/jobs">Prikaži sve</a></p>}

        {jobs.length === 0 ? (
          <div class="panel">
            <div class="empty-state">
              <div class="es-title">Ovde još nema oglasa</div>
              <div class="es-text">Agent puni ovu listu svakog radnog dana ujutru. Možeš i sam da ga dodaš.</div>
              <div class="es-actions">
                <a href="/jobs/new" class="btn btn-solid btn-sm">Dodaj oglas</a>
              </div>
            </div>
          </div>
        ) : view === 'board' ? (
          <div class={`board${focus ? ' board-focus' : ''}`}>
            {!focus && <IconSprite names={SIGNAL_ICONS} />}
            {columns.map((s) => {
              // Ponuda nema svoju kolonu: takav oglas stoji na vrhu Intervjua (a kad stigne, javi se animacijom).
              const col = s === 'interview' && !statusSel.length ? [...jobs.filter((j) => j.status === 'offer'), ...jobs.filter((j) => j.status === s)] : jobs.filter((j) => j.status === s);
              // Poslato i Odbijeno su uske kolone uz ivicu: primaju karticu prevlačenjem, a lista se otvara klikom.
              if (!focus && !statusSel.length && SIDE.includes(s)) {
                const waits = s === 'applied' ? col.filter((j) => cardNext(j, { mail: mailInfo.get(j.id), pkg: hasPkg.has(j.id) })?.waits).length : 0;
                return (
                  <div class="col colx" data-status={s}>
                    <a href={link({ col: s })} class="col-head" data-tip={`Otvori: ${STATUS_LABEL[s]}${waits ? `. Čeka tebe: ${waits}` : ''}`}>{waits > 0 && <span class="reddot"></span>}<StageMark s={s} /><span class="t">{STATUS_LABEL[s]}</span><span class="n">{col.length}</span></a>
                    <div class="col-body" hidden></div>
                  </div>
                );
              }
              return (
                <div class="col" data-status={s}>
                  <a href={link({ col: focus ? undefined : s })} class="col-head" data-tip={focus ? 'Vrati sve kolone' : `Prikaži samo „${STATUS_LABEL[s]}“, sa svim detaljima`}>
                    <StageMark s={s} />
                    <span class="t">{STATUS_LABEL[s]}</span>
                    <span class="n">{col.length}</span>
                    {focus && <span class="col-x">Sve kolone<Icon n="x" /></span>}
                  </a>
                  <div class="col-body">
                    {col.length === 0 && <div class="col-empty">Prazno</div>}
                    {col.map((j) => !focus ? (
                      <KCard j={j} x={{ mail: mailInfo.get(j.id), pkg: hasPkg.has(j.id), ivAt: nextIv.get(j.id), gap: gaps.get(j.id) }} />
                    ) : (
                      <a href={`/jobs/${j.id}`} class="card-mini kc" data-id={j.id} draggable="false">
                        <span class="kt"><span><b class="name">{j.title}</b><span class="co" data-pii>{j.company}</span></span><FitRing fit={j.fit} /></span>
                        <SalaryTag job={j} />
                        {['applied', 'interview', 'offer'].includes(j.status) && <StageDots job={j} />}
                        <TodoChip job={j} />
                        <NextIvChip at={nextIv.get(j.id)} />
                        <span class="kb"><LevelTag level={j.level} /><TrustBadge trust={j.trust} compact />{dueTag(j)}</span>
                        <CardIcons job={j} full={!!focus} x={{ mail: mailInfo.get(j.id), pkg: hasPkg.has(j.id), est: estInfo.get(j.id), ivN: ivCount.get(j.id), platform: j.platform_id ? platName.get(j.platform_id) : undefined, gap: gaps.get(j.id) }} />
                      </a>
                    ))}
                  </div>
                  {!focus && col.length > SHOWN && <button type="button" class="col-more" data-col-more>Prikaži još {col.length - SHOWN}</button>}
                </div>
              );
            })}
          </div>
        ) : (
          <div class="panel flush table-wrap">
            <table class="wide compact jt" data-sortable>
              <thead>
                <tr>
                  <th data-k="0">Firma</th>
                  <th data-k="1">Pozicija</th>
                  <th data-k="2">Grupa</th>
                  <th data-k="3">Status</th>
                  <th data-k="4" data-num>Ocena</th>
                  <th data-k="5">Lokacija · ugovor</th>
                  <th>Sledeći korak</th>
                  <th data-k="7">Datum</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((j) => {
                  const risky = j.trust === 'scam' ? 'bad' : j.trust === 'caution' || j.risks ? 'warn' : null;
                  const riskTitle = j.trust === 'scam' ? 'Verovatno prevara' : (j.risks ?? '').replace(/\s+/g, ' ').slice(0, 160);
                  const date = j.applied_at && j.status !== 'review' && j.status !== 'ready' ? j.applied_at : j.found_at;
                  return (
                    <tr data-href={`/jobs/${j.id}`}>
                      <td data-v={j.company} class="jt-co">{j.company}</td>
                      <td data-v={j.title}>
                        <a href={`/jobs/${j.id}`} class="job-title">{j.title}</a>
                        {safeUrl(j.url) && <a class="jt-ext" href={safeUrl(j.url)!} target="_blank" rel="noopener noreferrer" data-tip={hostOf(j.url) ?? ''}>↗</a>}
                      </td>
                      <td data-v={j.level}><LevelTag level={j.level} /></td>
                      <td data-v={String(STATUSES.indexOf(j.status))}>
                        <span class="jt-st"><StatusPill status={j.status} />{dueTag(j)}</span>
                      </td>
                      <td data-v={String(j.fit ?? -1)}>
                        <span class="jt-st"><FitBadge fit={j.fit} />{risky && <span class={`kc-warn${risky === 'bad' ? ' bad' : ''}`} data-tip={riskTitle}><Icon n="upozorenje" /></span>}</span>
                      </td>
                      <td data-v={j.location ?? ''} class="jt-loc">{[j.location, j.contract_type].filter(Boolean).join(' · ') || '—'}</td>
                      <td class="jt-step" title={lastStep(j.next_step) ?? ''}><span data-pii>{lastStep(j.next_step) ?? '—'}</span></td>
                      <td data-v={date ?? ''} class="num">{fmtDate(date)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Layout>,
  );
});

// ------------------------------------------------------------------ form

function JobForm({ job, action, error, isNew = false }: { job?: Partial<JobRow>; action: string; error?: string; isNew?: boolean }) {
  return (
    <form method="post" action={action} class="panel">
      {error && <Flash kind="err">{error}</Flash>}
      {isNew && (
        <div class="applied-box">
          <label class="check"><input type="checkbox" name="already_applied" value="1" checked={!!job?.applied_at} /> <b>Već sam aplicirao</b> <span class="faint">(status „Poslato“, follow-up za 10 dana)</span></label>
          <div class="field" style="margin:0"><input type="date" name="applied_on" value={job?.applied_at ?? todayISO()} /></div>
        </div>
      )}
      <div class="form-grid">
        <div class="field"><label>Firma *</label><input name="company" required value={job?.company ?? ''} /></div>
        <div class="field"><label>Pozicija *</label><input name="title" required value={job?.title ?? ''} /></div>
      </div>
      <div class="form-grid four">
        <div class="field">
          <label>Nivo</label>
          <select name="level">
            {(['head', 'mid'] as const).map((l) => <option value={l} selected={job?.level === l}>{LEVEL_LABEL[l]}</option>)}
          </select>
        </div>
        <div class="field"><label>Ocena (1–10)</label><input name="fit" type="number" min={1} max={10} value={job?.fit ?? ''} /></div>
        <div class="field"><label>Ugovor</label><input name="contract_type" placeholder="employee / contractor / B2B" value={job?.contract_type ?? ''} /></div>
        <div class="field"><label>Domen</label><input name="domain" placeholder="fintech, payments…" value={job?.domain ?? ''} /></div>
      </div>
      <div class="form-grid">
        <div class="field"><label>Lokacija</label><input name="location" placeholder="Remote Europe, Srbija na listi" value={job?.location ?? ''} /></div>
        <div class="field"><label>Link (originalni oglas)</label><input name="url" type="url" value={job?.url ?? ''} /></div>
      </div>
      <div class="form-grid five">
        <div class="field"><label>Plata od</label><input name="salary_min" inputmode="decimal" value={job?.salary_min ?? ''} /></div>
        <div class="field"><label>Plata do</label><input name="salary_max" inputmode="decimal" value={job?.salary_max ?? ''} /></div>
        <div class="field">
          <label>Valuta</label>
          <select name="salary_currency">
            {['EUR', 'USD', 'GBP', 'RSD'].map((c) => <option value={c} selected={(job?.salary_currency ?? 'EUR') === c}>{c}</option>)}
          </select>
        </div>
        <div class="field">
          <label>Period</label>
          <select name="salary_period">
            {([['month', 'Mesečno'], ['year', 'Godišnje'], ['hour', 'Po satu']] as const).map(([v, l]) => <option value={v} selected={(job?.salary_period ?? 'month') === v}>{l}</option>)}
          </select>
        </div>
        <div class="field">
          <label>Bruto / neto</label>
          <select name="salary_kind">
            <option value="gross" selected={job?.salary_kind !== 'net'}>Bruto</option>
            <option value="net" selected={job?.salary_kind === 'net'}>Neto</option>
          </select>
        </div>
      </div>
      <div class="field"><label>Zašto / rizici</label><textarea name="risks" rows={3}>{job?.risks ?? ''}</textarea></div>
      <div class="field"><label>Sledeći korak</label><input name="next_step" value={job?.next_step ?? ''} /></div>
      <div class="field"><label>Moje beleške</label><textarea name="notes" rows={3}>{job?.notes ?? ''}</textarea></div>
      <div class="form-actions">
        <a href={job?.id ? `/jobs/${job.id}` : '/jobs'} class="btn btn-line">Otkaži</a>
        <button type="submit" class="btn btn-solid">Sačuvaj</button>
      </div>
    </form>
  );
}

function NewJobPage({ user, job, raw = '', applied = true, info, err }: { user: SessionUser; job?: Partial<JobRow>; raw?: string; applied?: boolean; info?: string | null; err?: string | null }) {
  return (
    <Layout title="Dodaj oglas" active="jobs" user={user}>
      <Topbar crumb={<><a href="/jobs">Oglasi</a> / <b>Novi</b></>} />
      <div class="content narrow">
        <section class="tus import-row">
          <h1>Dodaj oglas</h1>
          <p>Nalepi link. Oglas se odmah sačuva, a agent pri sledećem pokretanju dopuni ocenu, nivo i rizike.</p>
          <form method="post" action="/jobs/import">
            <input type="url" name="url" value={raw} placeholder="https://… link oglasa" aria-label="Link oglasa" required autofocus />
            <button class="btn" type="submit" data-busy="Uvozim…">Uvezi</button>
            <label class="check"><input type="checkbox" name="applied" value="1" checked={applied} /> Već sam poslao prijavu</label>
          </form>
        </section>
        {info && <Flash>{info}</Flash>}
        {err && <Flash kind="err">{err}</Flash>}
        <h2 class="ov-h">{job ? 'Proveri i dopuni pa sačuvaj' : 'Ili unesi ručno'}</h2>
        <JobForm action="/jobs/new" job={job} isNew />
      </div>
    </Layout>
  );
}

jobRoutes.get('/jobs/new', (c) => c.html(<NewJobPage user={c.get('user') as SessionUser} />));

/** One step: read the posting, save it, mark it applied if asked. The agent fills the rest later. */
jobRoutes.post('/jobs/import', async (c) => {
  const body = await c.req.parseBody();
  return importLink(c, String(body.url ?? '').trim(), !!body.applied);
});

// "Podeli → Jobseeker": Android share sheet (manifest share_target) and the iPhone Shortcut land here.
// The link may come as url, or inside text (Android often puts it there).
jobRoutes.get('/share', async (c) => {
  const q = c.req.query();
  const pool = [q.url, q.text, q.title].filter(Boolean).join(' ');
  const found = pool.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? '';
  if (!found) return c.html(<NewJobPage user={c.get('user') as SessionUser} raw={pool.slice(0, 300)} err="U podeljenom sadržaju nisam našao link oglasa. Nalepi ga ovde." />, 400);
  return importLink(c, found.replace(/[).,;]+$/, ''), false);
});

// How to put "Jobseeker" into the share sheet (iPhone needs a Shortcut; Android installs it with the app).
jobRoutes.get('/share/setup', (c) => {
  const user = c.get('user') as SessionUser;
  const origin = new URL(c.req.url).origin;
  return c.html(
    <Layout title="Podeli → Jobseeker" active="jobs" user={user}>
      <Topbar crumb={<><a href="/how">Kako radi</a> / <b>Podeli u Jobseeker</b></>} />
      <div class="content narrow">
        <div class="page-head"><div><h1>Podeli u Jobseeker</h1><p class="sub">Podesiš jednom. Vidiš oglas bilo gde (Safari, LinkedIn, mejl), klikneš „Podeli“ i izabereš Jobseeker. Aplikacija sama pročita oglas i otvori ga, a agent dopuni ostalo.</p></div></div>
        <div class="panel share-steps">
          <h3>iPhone (Prečice / Shortcuts)</h3>
          <ol>
            <li>Otvori aplikaciju <b>Prečice</b> (Shortcuts) i dodirni <b>+</b> za novu prečicu. Nazovi je <b>Jobseeker</b>.</li>
            <li>Dodirni ikonu sa informacijama (ⓘ) i uključi <b>Prikaži u listi za deljenje</b> (Show in Share Sheet). Za tip ulaza ostavi <b>URL-ovi</b> i <b>Safari web stranice</b>.</li>
            <li>Dodaj akciju <b>Kodiraj URL</b> (URL Encode) i kao ulaz izaberi <b>Ulaz prečice</b> (Shortcut Input).</li>
            <li>Dodaj akciju <b>URL</b> i u nju upiši tačno ovo, pa na kraju ubaci promenljivu <b>Kodiran tekst</b> (Encoded Text):
              <div class="share-url"><code>{origin}/share?url=</code><button type="button" class="btn btn-line btn-sm ask-copy" data-copy-text={`${origin}/share?url=`}><Mi n="kopiraj" />Kopiraj</button></div></li>
            <li>Dodaj akciju <b>Otvori URL-ove</b> (Open URLs). Gotovo.</li>
          </ol>
          <p class="faint">Proba: otvori bilo koji oglas u Safariju → Podeli → Jobseeker. Ako nisi prijavljen, prvo se prijaviš, pa te vrati na oglas.</p>
        </div>
        <div class="panel share-steps">
          <h3>Android</h3>
          <p>Dodaj Jobseeker na početni ekran (u Chrome-u: meni ⋮ → <b>Instaliraj aplikaciju</b>). Posle toga se Jobseeker sam pojavljuje u meniju „Podeli“.</p>
        </div>
        <div class="panel share-steps">
          <h3>Bez telefona</h3>
          <p>Nalepi link u <a href="/jobs/new">Dodaj oglas</a>. Radi isto.</p>
        </div>
      </div>
    </Layout>,
  );
});

async function importLink(c: Context<{ Bindings: Env; Variables: { user: SessionUser | null } }>, raw: string, applied: boolean) {
  const user = c.get('user') as SessionUser;
  const url = safeUrl(raw);
  if (!url) return c.html(<NewJobPage user={user} raw={raw} applied={applied} err="Link nije ispravan (treba da počinje sa https://)." />, 400);

  const dup = await c.env.DB.prepare('SELECT id FROM jobs WHERE url = ? LIMIT 1').bind(url).first<{ id: number }>();
  if (dup) return c.redirect(`/jobs/${dup.id}?ok=exists`);

  let job: Partial<JobRow> = { url };
  let note: string | null = null;
  try {
    const r = await importFromUrl(url);
    job = r.job;
    note = r.note;
  } catch (e) {
    note = `Nisam uspeo da pročitam stranicu (${e instanceof Error ? e.message : 'greška'}).`;
  }
  if (!job.company || !job.title) {
    return c.html(<NewJobPage user={user} raw={raw} applied={applied} job={{ ...job, applied_at: applied ? todayISO() : null }} err={`${note ?? 'Fale podaci.'} Upiši firmu i poziciju, ostalo dopunjuje agent.`} />);
  }
  const id = await createJob(
    c.env.DB,
    {
      company: job.company, title: job.title, level: 'mid', fit: null, location: job.location ?? null, contract_type: job.contract_type ?? null,
      domain: null, url, risks: null, next_step: 'Agent dopunjuje fit, nivo, domen i rizike pri sledećem pokretanju.', notes: job.notes ?? null,
      salary_min: job.salary_min ?? null, salary_max: job.salary_max ?? null, salary_currency: job.salary_currency ?? null, salary_period: job.salary_period ?? null, salary_kind: job.salary_kind ?? null,
    } as any,
    'manual',
    user.name,
  );
  if (applied) {
    const d = todayISO();
    const fu = new Date(Date.parse(d + 'T12:00:00Z') + FOLLOW_UP_DAYS * 86400000).toISOString().slice(0, 10);
    await c.env.DB.prepare(`UPDATE jobs SET status = 'applied', applied_at = ?, follow_up_on = ?, updated_at = datetime('now') WHERE id = ?`).bind(d, fu, id).run();
    await c.env.DB.prepare('INSERT INTO job_events (job_id, actor, body) VALUES (?, ?, ?)').bind(id, user.name, `Uvezeno iz linka kao poslata prijava (${fmtDate(d)}). Follow-up ${fmtDate(fu)}.`).run();
  }
  return c.redirect(`/jobs/${id}?ok=imported`);
}

jobRoutes.post('/jobs/new', async (c) => {
  const user = c.get('user') as SessionUser;
  const body = await c.req.parseBody();
  const input = readInput(body);
  if (typeof input === 'string') {
    return c.html(
      <Layout title="Dodaj oglas" active="jobs" user={user}>
        <Topbar crumb={<><a href="/jobs">Oglasi</a> / <b>Novi</b></>} />
        <div class="content" style="max-width:900px"><JobForm action="/jobs/new" error={input} isNew /></div>
      </Layout>,
      400,
    );
  }
  const id = await createJob(c.env.DB, input, 'manual', user.name);
  if (body.already_applied) {
    const d = /^\d{4}-\d{2}-\d{2}$/.test(String(body.applied_on ?? '')) ? String(body.applied_on) : todayISO();
    const fu = new Date(Date.parse(d + 'T12:00:00Z') + FOLLOW_UP_DAYS * 86400000).toISOString().slice(0, 10);
    await c.env.DB.prepare(`UPDATE jobs SET status = 'applied', applied_at = ?, follow_up_on = ?, updated_at = datetime('now') WHERE id = ?`).bind(d, fu, id).run();
    await c.env.DB.prepare('INSERT INTO job_events (job_id, actor, body) VALUES (?, ?, ?)').bind(id, user.name, `Ručno dodato kao poslata prijava (${fmtDate(d)}). Follow-up ${fmtDate(fu)}.`).run();
  }
  return c.redirect(`/jobs/${id}?ok=created`);
});

// ------------------------------------------------------------------ detail

const TABS = [
  ['pregled', 'Pregled'],
  ['prijava', 'Prijava'],
  ['intervjui', 'Intervjui i ljudi'],
  ['plata', 'Plata'],
  ['istorija', 'Istorija'],
] as const;
type Tab = (typeof TABS)[number][0];

const FACT_ICON: Record<string, string> = {
  // 24×24 line icons, stroke = currentColor
  group: '<path d="M4 7h16v12H4z"/><path d="M9 7V5h6v2"/><path d="M4 12h16"/>',
  apply: '<path d="M6 3h9l3 3v15H6z"/><path d="M9 12l2 2 4-4"/>',
  auto: '<path d="M13 3L5 13h6l-1 8 8-10h-6z"/>',
  excl: '<circle cx="9" cy="9" r="5"/><circle cx="15" cy="15" r="5"/>',
  meet: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  hours: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  mon: '<path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6z"/><circle cx="12" cy="12" r="2.5"/>',
  ai: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18.5 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
};

function FactTile({ f }: { f: Fact }) {
  const ic = FACT_ICON[f.key];
  return (
    <div class={`fact ${f.tone ? `t-${f.tone}` : ''}`}>
      {ic && raw(`<svg class="fact-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ic}</svg>`)}
      <div class="k">{f.label}</div>
      <div class="h">{f.head}</div>
      {f.detail && <div class="d">{f.detail}</div>}
      {f.key === 'hours' && <HoursExtra text={`${f.head} ${f.detail ?? ''}`} />}
    </div>
  );
}

function HoursExtra({ text }: { text: string }) {
  const h = parseHours(text);
  if (!h.zone && !h.mode) return null;
  const diff = h.diffH == null ? null : h.diffH === 0 ? 'Isto vreme kao Beograd' : `Beograd je ${Math.abs(h.diffH)} h ${h.diffH > 0 ? 'ispred' : 'iza'}${h.zone ? ` (${h.zone})` : ''}`;
  const mode = h.mode === 'full' ? 'Pun poklop sa radnim vremenom' : h.mode === 'overlap' ? `Samo preklapanje${h.overlapH ? `, min. ${h.overlapH} h` : ''}` : h.mode === 'flex' ? 'Fleksibilno, bez fiksnih sati' : null;
  return (
    <div class="hours-x">
      {h.local && <div class="hx-local"><span>Kod tebe</span><b>{h.local}</b>{h.span && h.span !== h.local && <em>({h.span} {h.zone ?? ''})</em>}</div>}
      {diff && <div class="hx-row">{diff}</div>}
      {mode && <div class={`hx-mode m-${h.mode}`}>{mode}</div>}
    </div>
  );
}

jobRoutes.get('/jobs/:id', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const job = await getJob(c.env.DB, id);
  if (!job) return notFoundPage(c, 'Ovaj posao ne postoji ili je uklonjen.', '/jobs', 'Na poslove');
  const q = c.req.query('tab');
  const tab: Tab = (TABS.find(([k]) => k === q)?.[0] ?? 'pregled') as Tab;
  const [events, pkg, fx, ivs, people, cvs, market, rej, mails] = await Promise.all([
    listEvents(c.env.DB, id),
    getPackage(c.env.DB, id),
    tab === 'plata' ? getRates(c.env.DB) : Promise.resolve(null),
    jobInterviews(c.env.DB, id),
    jobContacts(c.env.DB, id, job.company),
    tab === 'prijava' ? listCvs(c.env.DB) : Promise.resolve([]),
    tab === 'plata' || tab === 'pregled' ? c.env.DB.prepare('SELECT * FROM salary_research WHERE job_id = ?').bind(id).first<MarketRow>() : Promise.resolve(null),
    getRejection(c.env.DB, id),
    tab === 'pregled' ? jobEmails(c.env.DB, id, 100) : Promise.resolve([]),
  ]);
  // Faza B: ko iz te firme već postoji u kontaktima / prepisci (preporuka), i da li je oglas već jednom izbačen (ponovo objavljen)
  const coKey = (job.company.toLowerCase().replace(/\(.*?\)/g, '').match(/[\p{L}\p{N}][\p{L}\p{N}&.-]{2,}/u)?.[0] ?? job.company.toLowerCase()) + '%';
  const [refC, refM, repost] = await Promise.all([
    c.env.DB.prepare(`SELECT c.id, c.name, c.role, c.email, c.job_id, j.title AS job_title, j.status AS job_status FROM contacts c LEFT JOIN jobs j ON j.id = c.job_id
      WHERE lower(c.company) LIKE ? AND (c.job_id IS NULL OR c.job_id <> ?) ORDER BY c.updated_at DESC LIMIT 6`).bind(coKey, id)
      .all<{ id: number; name: string; role: string | null; email: string | null; job_id: number | null; job_title: string | null; job_status: string | null }>(),
    c.env.DB.prepare(`SELECT e.from_name, e.from_email, MAX(e.sent_at) AS last_at, j.id AS job_id, j.title AS job_title FROM emails e JOIN jobs j ON j.id = e.job_id
      WHERE lower(j.company) LIKE ? AND j.id <> ? AND e.direction = 'in' AND e.from_email NOT LIKE '%no-reply%' AND e.from_email NOT LIKE '%noreply%'
      GROUP BY lower(e.from_email) ORDER BY last_at DESC LIMIT 5`).bind(coKey, id)
      .all<{ from_name: string | null; from_email: string; last_at: string; job_id: number; job_title: string }>(),
    c.env.DB.prepare(`SELECT reason, created_at FROM excluded WHERE lower(company) = lower(?) AND (title IS NULL OR lower(title) = lower(?)) ORDER BY created_at DESC LIMIT 1`)
      .bind(job.company, job.title).first<{ reason: string | null; created_at: string }>(),
  ]);
  const refs = { contacts: refC.results ?? [], mails: (refM.results ?? []).filter((m) => !(refC.results ?? []).some((x) => x.email && x.email.toLowerCase() === m.from_email.toLowerCase())) };
  const refCount = refs.contacts.length + refs.mails.length;
  const cvSrc = await cvFor(c.env.DB, job);
  const gap = await reportFor(c.env.DB, job, pkg?.cv_bullets ?? '').catch(() => null);
  const ats = gap ? null : atsScan(job.description, cvSrc ? `${cvSrc.markdown}\n${pkg?.cv_bullets ?? ''}` : null, job.ats_keywords);
  const cvLinks = tab === 'prijava' ? await jobCvLinks(c.env.DB, id) : [];
  const origin = new URL(c.req.url).origin;
  const plat = job.platform_id
    ? await c.env.DB.prepare('SELECT id, name FROM platforms WHERE id = ?').bind(job.platform_id).first<{ id: number; name: string }>()
    : null;
  const pastRounds = ivs.filter((x) => new Date(x.starts_at).getTime() <= Date.now()).length;
  const signals = scamSignals(job, people);
  const trustTop = job.trust === 'scam' || job.trust === 'caution' || signals.some((x) => x.level === 'red');
  const ivx = tab === 'intervjui' ? await extrasFor(c.env.DB, ivs.map((x) => x.id)) : { fb: new Map(), rec: new Map() };
  const tests = tab === 'intervjui' ? await assessmentsForJob(c.env.DB, id) : [];
  const mockPrompt = tab === 'intervjui'
    ? await (async () => {
        const [prof, st] = await Promise.all([
          c.env.DB.prepare("SELECT value FROM app_settings WHERE key = 'profile'").first<{ value: string }>(),
          c.env.DB.prepare("SELECT title FROM stories WHERE COALESCE(status,'') <> 'draft' ORDER BY updated_at DESC LIMIT 10").all<{ title: string }>(),
        ]);
        const brief = ivs.find((x) => x.brief)?.brief ?? null;
        return PROMPTS.mock({ company: job.company, title: job.title, description: job.description, brief, profile: prof?.value ?? null, stories: (st.results ?? []).map((x) => x.title) });
      })()
    : '';
  const nextIv = ivs.find((x) => new Date(x.starts_at).getTime() > Date.now() - 2 * 3600e3);
  const ok = c.req.query('ok');
  const edit = c.req.query('edit') === '1';
  const link = safeUrl(job.url);
  const { facts, notes, pay } = parseRisks(job.risks);
  const salary = salaryText(job);
  const hasPkg = !!(pkg && (pkg.cover_letter || pkg.cv_bullets || pkg.answers));
  const tabHref = (t: Tab) => (t === 'pregled' ? `/jobs/${id}` : `/jobs/${id}?tab=${t}`);
  const due = job.follow_up_on && job.status === 'applied' && job.follow_up_on <= todayISO();
  const offer = job.status === 'offer' && !user.imp ? await unseenOffer(c.env.DB, [job]) : null;

  return c.html(
    <Layout title={`${job.title} · ${job.company}`} active="jobs" user={user}>
      <Topbar crumb={<><a href="/jobs">Oglasi</a> / <b data-pii>{job.company}</b></>} />
      <div class="content job-page">
        {offer && <OfferMoment j={offer} />}
        {ok && OK_MSG[ok] && <Flash>{OK_MSG[ok]}</Flash>}
        {repost && (job.status === 'review' || job.status === 'ready') && (
          <div class="ghost-warn"><Icon n="upozorenje" /><span><b>Ponovo objavljen oglas.</b> Isti oglas si već izbacio {fmtDate(repost.created_at.slice(0, 10))}{repost.reason ? ` (razlog: ${repost.reason})` : ''}. Oglasi koji se stalno vraćaju često su „večiti“ ili se ne popunjavaju.</span></div>
        )}

        <div class="job-head">
          <div class="job-head-main">
            <div class="job-co-line">{job.company}</div>
            <h1>{job.title}</h1>
            <div class="job-meta">
              <LevelTag level={job.level} />
              {job.fit != null && job.status !== 'review' && job.status !== 'ready' && <span class="pill">Ocena {job.fit} od 10</span>}
              {job.ml_score != null && !job.applied_at && <a href="/ml" class={`ml-score ${job.ml_score >= 65 ? 'hi' : job.ml_score >= 40 ? 'mid' : 'lo'}`} data-tip={`Model ukusa: koliko liči na oglase na koje se prijavljuješ.\n${job.ml_explain ?? ''}`}><Icon n="srce" />{job.ml_score}%</a>}
              {gap ? <GapChip r={gap.report} href={`/jobs/${id}?tab=prijava#ats`} /> : ats && <a href={`/jobs/${id}?tab=prijava#ats`} class={`chip-s ats-chip ats-${atsTone(ats.score)}`} data-tip="Stara procena: poklapanje ključnih reči. Agent će uskoro analizirati oglas (obavezno / poželjno / knockout).">ATS {ats.score}%, stara procena</a>}
              {refCount > 0 && <a href={`/jobs/${id}?tab=intervjui#preporuke`} class="ref-chip" data-tip="Ljudi iz ove firme koje već imaš u kontaktima ili prepisci"><Icon n="ljudi" />{refCount} {refCount === 1 ? 'poznanik' : 'poznanika'} u firmi</a>}
              {salary && <SalaryTag job={job} />}
              <a href="#legitimnost" class="trust-link"><TrustBadge trust={job.trust} /></a>
              {plat && <a href={`/platforms/${plat.id}`} class="chip-s" data-tip="Platforma na kojoj je agent našao oglas">{plat.name}</a>}
            </div>
          </div>
          <div class="inline-actions">
            {link && job.status !== 'ready' && job.status !== 'review' && <a href={link} target="_blank" rel="noopener noreferrer" class="btn btn-line btn-sm"><Mi n="otvori" />Otvori oglas</a>}
            <a href={`/jobs/${id}?edit=1`} class="btn btn-line btn-sm"><Mi n="izmeni" />Izmeni</a>
          </div>
        </div>

        <form method="post" action={`/jobs/${id}/status`} class="stg" aria-label="Status">
          {STATUSES.map((s) => <button type="submit" name="status" value={s} aria-pressed={job.status === s ? 'true' : 'false'}><StageMark s={s} />{SHORT_STATUS[s]}</button>)}
        </form>

        {edit ? (
          <JobForm job={job} action={`/jobs/${id}/edit`} />
        ) : (
          <>
            {nextIv && (
              <a href={`/jobs/${id}?tab=intervjui`} class="next-step iv-next">
                <div class="k">Sledeći intervju</div>
                <div class="v">{fmtWhen(nextIv.starts_at)} · {nextIv.title || 'Intervju'}{nextIv.with_whom ? <span data-pii>{` · ${nextIv.with_whom}`}</span> : ''}</div>
              </a>
            )}
            {(job.next_step || due) && (
              <div class={`next-step ${due ? 'due' : ''}`}>
                <div class="k">{due ? 'Podsetnik je na redu' : 'Sledeći korak'}</div>
                <NextSteps raw={job.next_step} due={!!due} />
              </div>
            )}
            {job.follow_up_text && ['applied', 'interview'].includes(job.status) && (
              <div class="panel fu-panel" id="followup">
                <div class="panel-head"><h3>Podsetnik za firmu</h3><span class="faint mono" style="font-size:.9rem">šalješ ti · kopiraj i nalepi</span></div>
                {job.follow_up_to && <div class="fu-row"><span class="k">Kome</span><span>{job.follow_up_to}</span></div>}
                {job.follow_up_subject && <div class="fu-row"><span class="k">Naslov</span><span>{job.follow_up_subject}</span><button type="button" class="btn btn-line btn-sm" data-copy-text={job.follow_up_subject}><Mi n="kopiraj" />Kopiraj</button></div>}
                <form method="post" action={`/jobs/${id}/follow-up`}>
                  <textarea name="follow_up_text" id={`fu-${id}`} rows={9}>{job.follow_up_text}</textarea>
                  <div class="form-actions" style="justify-content:space-between">
                    <button type="button" class="btn btn-go btn-sm" data-copy={`fu-${id}`}><Mi n="kopiraj" />Kopiraj poruku</button>
                    <span style="display:flex;gap:8px"><button type="submit" class="btn btn-line btn-sm">Sačuvaj izmene</button><button type="submit" name="sent" value="1" class="btn btn-line btn-sm" data-confirm="Označi kao poslato?"><Mi n="posalji" />Poslao sam</button></span>
                  </div>
                </form>
              </div>
            )}

            <nav class="tabs">
              {TABS.map(([k, l]) => (
                <a href={tabHref(k)} class={tab === k ? 'active' : ''}>
                  {l}
                  {k === 'prijava' && hasPkg && <span class="tab-dot" title="Paket je spreman"></span>}
                  {k === 'istorija' && events.length > 0 && <span class="tab-n">{events.length}</span>}
                  {k === 'intervjui' && ivs.length + people.length > 0 && <span class="tab-n">{ivs.length + people.length}</span>}
                </a>
              ))}
            </nav>

            {tab === 'pregled' && (
              <div class="ov">
                {job.status === 'ready' && <ReadyHero job={job} pkg={pkg} cvSrc={cvSrc} ats={ats} gap={gap?.report ?? null} link={link} />}
                {job.status === 'review' && <ReviewHero job={job} link={link} gap={gap?.report ?? null} />}
                {['applied', 'interview', 'offer'].includes(job.status) && <StagePanel job={job} />}
                {(job.status === 'rejected' || rej) && <RejectionPanel job={job} r={rej} rounds={pastRounds} />}
                {trustTop && <TrustPanel job={job} signals={signals} />}
                <div class="ov-h">Detalji oglasa</div>
                <DetailCards job={job} facts={facts} notes={notes} pay={pay} salary={salary} signals={signals} people={people} ivs={ivs} events={events} market={market} link={link} host={job.url ? hostOf(job.url) : null} sourceLabel={SOURCE_LABEL[job.source]} mails={mails} />
                <div class="ov-foot">
                  {!trustTop && <TrustPanel job={job} signals={signals} />}
                  <details class="panel danger-zone" id="ukloni">
                    <summary>Ukloni oglas</summary>
                    <form method="post" action={`/jobs/${id}/exclude`} style="margin-top:12px">
                      <div class="field"><input name="reason" placeholder="Razlog (npr. ne primaju Srbiju)" /></div>
                      <button type="submit" class="btn btn-line btn-sm" style="width:100%;justify-content:center"><Mi n="obrisi" />Izbaci, agent ga više ne vraća</button>
                    </form>
                    <form method="post" action={`/jobs/${id}/delete`} style="margin-top:8px" onsubmit="return confirm('Obrisati ovaj posao? Agent može ponovo da ga nađe.')">
                      <button type="submit" class="btn btn-danger btn-sm" style="width:100%;justify-content:center"><Mi n="obrisi" />Samo obriši</button>
                    </form>
                  </details>
                </div>
              </div>
            )}

            {tab !== 'pregled' && (
            <div class="layout">
              <div class="stack">
                {tab === 'prijava' && gap && <GapPanel r={gap.report} a={gap.analysis} source={gap.source} />}
                {tab === 'prijava' && (
                  <div class="panel" id={gap ? 'oglas-tekst' : 'ats'}>
                    <div class="panel-head">
                      <h3>{gap ? 'Tekst oglasa' : 'ATS poklapanje, stara procena'}</h3>
                      {ats && <span class="faint mono" style="font-size:.9rem">{ats.mode === 'agent' ? 'ključni zahtevi iz oglasa (agent)' : 'rečnik pojmova iz oglasa'}</span>}
                    </div>
                    {ats ? (
                      <>
                        <div class="ats-row">
                          <div class={`ats-score ats-${atsTone(ats.score)}`}><b>{ats.score}%</b><span>{ats.matched.length} od {ats.matched.length + ats.missing.length}</span></div>
                          <div class="ats-lists">
                            {ats.missing.length > 0 && <div><div class="k">Fali u CV-u</div><div class="ats-chips">{ats.missing.map((m) => <span class="ats-miss">{m}</span>)}</div></div>}
                            {ats.matched.length > 0 && <div><div class="k">Ima u CV-u</div><div class="ats-chips">{ats.matched.map((m) => <span class="ats-hit">{m}</span>)}</div></div>}
                          </div>
                        </div>
                        <div class="faint" style="font-size:.9rem;margin-top:8px">Dodaj u CV samo ono što stvarno radiš. Proverava se {cvSrc?.origin === 'tailored' ? 'prilagođen CV' : `CV „${cvSrc?.versionName}“`}{pkg?.cv_bullets ? ' i CV bulleti iz paketa' : ''}.</div>
                      </>
                    ) : gap ? null : (
                      <div class="faint" style="font-size:.88rem">{cvSrc ? 'Nema teksta oglasa. Agent ga upisuje za nove oglase; za ovaj ga nalepi ispod.' : 'Nema CV teksta. Dodaj CV verziju u Materijalima.'}</div>
                    )}
                    {job.description && (
                      <details class="jd-wrap" open>
                        <summary class="panel-sum">Tekst oglasa{ats?.matched.length ? <span class="faint" style="font-weight:400"> · označeno je ono što već imaš u CV-u</span> : null}</summary>
                        <JobDescription text={job.description} terms={(ats?.matched ?? []).flatMap(variantsFor)} />
                      </details>
                    )}
                    <details style="margin-top:10px">
                      <summary class="panel-sum">{job.description ? 'Izmeni tekst oglasa i ključne zahteve' : 'Nalepi tekst oglasa'}</summary>
                      <form method="post" action={`/jobs/${id}/description`} style="margin-top:12px">
                        <div class="field"><label>Tekst oglasa</label><textarea name="description" rows={10}>{job.description ?? ''}</textarea></div>
                        <div class="field"><label>Ključni zahtevi (zarezom; ako je prazno, koristi se ugrađeni rečnik)</label><input name="ats_keywords" value={job.ats_keywords ?? ''} /></div>
                        <div class="form-actions"><button class="btn btn-solid btn-sm" type="submit">Sačuvaj i preračunaj</button></div>
                      </form>
                    </details>
                  </div>
                )}

                {tab === 'prijava' && (
                  <div class="panel" id="cv">
                    <div class="panel-head"><h3>CV za ovaj oglas</h3><a href="/materials" class="faint mono" style="font-size:.9rem">CV verzije</a></div>
                    {cvs.length === 0 ? (
                      <div class="faint" style="font-size:.88rem">Još nema CV verzija. Dodaj ih u <a href="/materials">Materijali</a>; agent će birati pravu za svaki oglas.</div>
                    ) : (
                      <form method="post" action={`/jobs/${id}/cv`} class="cv-pick">
                        <select name="cv_version_id">
                          <option value="">— nije izabrano —</option>
                          {cvs.map((cv) => <option value={cv.id} selected={job.cv_version_id === cv.id}>{cv.name}{cv.is_default ? ' (podrazumevani)' : ''}</option>)}
                        </select>
                        <button class="btn btn-line btn-sm" type="submit">Sačuvaj</button>
                        {(() => {
                          const cur = cvs.find((x) => x.id === job.cv_version_id);
                          return cur?.has_file ? <a class="btn btn-solid btn-sm" href={`/materials/cv/${cur.id}/file`} target="_blank">Otvori PDF ↓</a> : null;
                        })()}
                      </form>
                    )}
                    {cvSrc && (
                      <div class="cv-tailor">
                        <div class="cv-tailor-head">
                          <span class={`chip-s ${cvSrc.origin === 'tailored' ? 'cv-tailored' : ''}`}>
                            {cvSrc.origin === 'tailored' ? `Prilagođen za ovaj oglas${job.cv_tailored_at ? ` · ${fmtDate(job.cv_tailored_at)}` : ''}` : `Osnovna verzija: ${cvSrc.versionName}`}
                          </span>
                          <span style="display:flex;gap:6px"><a class="btn btn-go btn-sm" href={`/jobs/${id}/cv.pdf`} target="_blank" rel="noopener"><Mi n="download" />Preuzmi PDF</a><a class="btn btn-line btn-sm" href={`/jobs/${id}/cv`} data-panel="cv">Pregled</a></span>
                        </div>
                        <CvRequest job={job} />
                        {cvSrc.origin !== 'tailored' && <div class="faint" style="font-size:.9rem;margin-top:6px">Agent sam pravi prilagođen CV uz paket za oglase sa ocenom 7+. Za ostale klikni dugme iznad, ili izmeni tekst ispod i sačuvaj.</div>}
                        <details style="margin-top:10px">
                          <summary class="panel-sum">{cvSrc.origin === 'tailored' ? 'Izmeni prilagođen CV' : 'Ili ga napravi ručno od ove verzije'}</summary>
                          <form method="post" action={`/jobs/${id}/cv-tailored`} style="margin-top:12px">
                            <div class="field"><label>CV (Markdown)</label><textarea name="cv_tailored" rows={18} class="mono-ta">{cvSrc.markdown}</textarea></div>
                            <div class="form-actions">
                              {cvSrc.origin === 'tailored' && <button class="btn btn-line btn-sm" type="submit" name="clear" value="1" style="margin-right:auto">Vrati osnovnu verziju</button>}
                              <button class="btn btn-solid btn-sm" type="submit">Sačuvaj prilagođen CV</button>
                            </div>
                          </form>
                        </details>
                      </div>
                    )}
                  </div>
                )}

                {tab === 'prijava' && cvSrc && (
                  <div class="panel" id="cvlink">
                    <div class="panel-head"><h3>Link za CV sa praćenjem</h3></div>
                    <div class="faint" style="font-size:.9rem;margin-bottom:10px">Pošalji link umesto PDF-a: vidiš kad i odakle je CV otvoren i dobiješ notifikaciju. Tvoja otvaranja se ne broje.</div>
                    {cvLinks.map((l) => (
                      <div class={`cvl ${l.active ? '' : 'off'}`}>
                        <div class="cvl-main">
                          <div class="cvl-url mono" id={`cvl-${l.id}`}>{`${origin}/cv/${l.token}`}</div>
                          <div class="faint" style="font-size:.9rem">
                            {l.label ? `${l.label} · ` : ''}{l.views ? `otvoren ${l.views}×, poslednji put ${fmtDateTime(l.last_view_at!)}` : 'još nije otvoren'}{l.active ? '' : ' · isključen'}
                          </div>
                        </div>
                        <button type="button" class="btn btn-line btn-sm" data-copy-text={`${origin}/cv/${l.token}`}><Mi n="kopiraj" />Kopiraj</button>
                        <form method="post" action={`/cv-links/${l.id}/toggle`}><button class="btn btn-line btn-sm" type="submit">{l.active ? 'Isključi' : 'Uključi'}</button></form>
                      </div>
                    ))}
                    <form method="post" action={`/jobs/${id}/cv-links`} class="cvl-new">
                      <div class="field" style="flex:1;margin:0"><input name="label" placeholder="Za koga (npr. recruiter, forma)" /></div>
                      <button class="btn btn-solid btn-sm" type="submit">Napravi link</button>
                    </form>
                  </div>
                )}

                {tab === 'prijava' && (
                  <div class="panel">
                    <div class="panel-head">
                      <h3>Paket za prijavu</h3>
                      {pkg && <span class="faint mono" style="font-size:.9rem">izmenjen {fmtDateTime(pkg.updated_at)}</span>}
                    </div>
                    {!hasPkg && <div class="faint" style="font-size:.88rem;margin-bottom:12px">Agent pravi paket za oglase sa ocenom 7+. Možeš i sam da ga napišeš.</div>}
                    <form method="post" action={`/jobs/${id}/package`}>
                      {([['cover_letter', 'pkg-cl', 'Cover letter', 14], ['cv_bullets', 'pkg-cv', 'CV bulleti za ovaj oglas', 8], ['answers', 'pkg-ans', 'Odgovori na pitanja iz prijave', 10]] as const).map(([name, elId, label, rows]) => {
                        const val = (pkg as any)?.[name] as string | null | undefined;
                        return (
                          <div class="field pkg-field">
                            <div class="pkg-label"><label for={elId}>{label}</label>{val && <button type="button" class="btn btn-line btn-sm" data-copy={elId}><Mi n="kopiraj" />Kopiraj</button>}</div>
                            <textarea name={name} rows={val ? rows : 3} id={elId}>{val ?? ''}</textarea>
                          </div>
                        );
                      })}
                      <div class="form-actions"><button type="submit" class="btn btn-solid btn-sm">Sačuvaj paket</button></div>
                    </form>
                  </div>
                )}

                {tab === 'prijava' && (
                  <details class="panel">
                    <summary class="panel-sum">Sačuvaj pitanje i odgovor u biblioteku</summary>
                    <form method="post" action="/materials/answers" style="margin-top:12px">
                      <input type="hidden" name="job_id" value={id} />
                      <input type="hidden" name="company" value={job.company} />
                      <input type="hidden" name="back" value={`/jobs/${id}?tab=prijava&ok=ans`} />
                      <div class="field"><label>Pitanje iz forme</label><input name="question" required /></div>
                      <div class="field"><label>Tvoj odgovor</label><textarea name="answer" rows={5} required></textarea></div>
                      <div class="field"><label>Tagovi (zarezom)</label><input name="tags" /></div>
                      <div class="form-actions"><a href="/materials?tab=answers" class="faint mono" style="font-size:.9rem;margin-right:auto">otvori biblioteku</a><button class="btn btn-solid btn-sm" type="submit">Sačuvaj u biblioteku</button></div>
                    </form>
                  </details>
                )}

                {tab === 'intervjui' && (
                  <>
                    <div class="panel" id="testovi">
                      <div class="panel-head"><h3>Testovi</h3><a class="btn btn-line btn-sm" href={`/tests?job=${id}`}>+ Dodaj test</a></div>
                      <AssessmentList rows={tests} compact back={`/jobs/${id}?tab=intervjui`} />
                    </div>
                    <div class="panel">
                      <div class="panel-head"><h3>Intervjui</h3><AskClaude prompt={PROMPTS.prep(id, job.company, job.title)} label="Pripremi me za intervju" /></div>
                      <div class="mock-iv">
                        <div><b>Vežbaj intervju</b><span class="faint">Claude glumi recruitera ove firme: pitanje po pitanje, na kraju ocena i saveti. Najbolje u glasovnom modu: otvori, pa uključi glas.</span></div>
                        <AskClaude prompt={mockPrompt} label="Vežbaj intervju" solid />
                      </div>
                      {ivs.length === 0 && <div class="faint" style="font-size:.88rem;margin-bottom:10px">Nema zakazanih intervjua. Kad agent nađe poziv u mejlu, upisaće ga ovde.</div>}
                      {ivs.map((r) => <InterviewItem r={r} showJob={false} back={`/jobs/${id}?tab=intervjui`} fb={ivx.fb.get(r.id)} rec={ivx.rec.get(r.id)} />)}
                      <details style="margin-top:10px">
                        <summary class="panel-sum">Zakaži intervju</summary>
                        <div style="margin-top:12px"><InterviewForm jobId={id} back={`/jobs/${id}?tab=intervjui`} /></div>
                      </details>
                    </div>
                    <div class="panel">
                      <div class="panel-head"><h3>Ljudi u firmi</h3><a href="/contacts" class="faint mono" style="font-size:.9rem">svi kontakti</a></div>
                      {people.length === 0 && <div class="faint" style="font-size:.88rem;margin-bottom:10px">Još nema kontakata za ovaj oglas.</div>}
                      <div class="contact-list">{people.map((p) => <ContactChip r={p} />)}</div>
                      <details style="margin-top:10px">
                        <summary class="panel-sum">Dodaj kontakt</summary>
                        <div style="margin-top:12px"><ContactForm jobId={id} company={job.company} back={`/jobs/${id}?tab=intervjui`} /></div>
                      </details>
                    </div>
                    <div class="panel" id="preporuke">
                      <div class="panel-head"><h3>Ko te može preporučiti</h3><AskClaude prompt={PROMPTS.outreach({ company: job.company, title: job.title, url: job.url, people: [...people.map((p) => `${p.name}${p.role ? ` (${p.role})` : ''}${p.email ? ` <${p.email}>` : ''}`), ...refs.contacts.map((p) => `${p.name}${p.role ? ` (${p.role})` : ''}${p.email ? ` <${p.email}>` : ''}`)] })} label="Napiši outreach poruku" /></div>
                      {refCount === 0 ? (
                        <div class="faint" style="font-size:.88rem">Nema nikog iz ove firme u tvojim kontaktima ni u prepisci sa drugim oglasima. Outreach poruka može da ide hiring manageru ili recruiteru čiji je mejl javno objavljen.</div>
                      ) : (
                        <div class="ref-list">
                          {refs.contacts.map((p) => (
                            <div class="ref-row"><b>{p.name}</b>{p.role && <span class="faint">{p.role}</span>}{p.email && <span class="mono faint">{p.email}</span>}{p.job_id && <a href={`/jobs/${p.job_id}`} class="faint">iz oglasa: {p.job_title}</a>}</div>
                          ))}
                          {refs.mails.map((m) => (
                            <div class="ref-row"><b>{m.from_name ?? m.from_email}</b><span class="mono faint">{m.from_email}</span><a href={`/jobs/${m.job_id}`} class="faint">prepiska: {m.job_title} · {fmtDate(m.last_at.slice(0, 10))}</a></div>
                          ))}
                        </div>
                      )}
                    </div>
                  </>
                )}

                <div class="plata-stack">
                {tab === 'plata' && fx && (
                  <div class="panel">
                    <div class="panel-head">
                      <h3>Kalkulator plate</h3>
                      <a href={calcLink(job)} class="faint mono" style="font-size:.9rem">{offerOf(job) ? 'otvori u velikom kalkulatoru →' : 'veliki kalkulator'}</a>
                    </div>
                    {!offerOf(job) && !market && <div class="faint" style="font-size:.86rem;margin-bottom:10px">Oglas nema navedenu platu. Upiši je u „Izmeni“ ako je saznaš, pa ćeš ovde dobiti poređenje sa svojom ponudom.</div>}
                    <CalcPanel fx={fx} offer={offerOf(job) ?? estimateOffer(market)} mode={defaultCalcMode(job)} compact />
                  </div>
                )}

                {tab === 'plata' && (
                  <div class="panel" style={!offerOf(job) ? 'order:-1' : undefined}>
                    <div class="panel-head">
                      <h3>{offerOf(job) ? 'Tržište i kontraponuda' : 'Koliko da tražiš'}</h3>
                      <AskClaude prompt={PROMPTS.salary(id, job.company, job.title)} label={market ? 'Osveži istraživanje' : 'Istraži tržište'} />
                    </div>
                    {!market && <div class="faint" style="font-size:.88rem;margin-bottom:12px">{salaryText(job) ? 'Claude istraži plate za ovu ulogu i predloži kontraponudu.' : 'Oglas nema platu. Agent ovde upisuje procenu tržišta kad oglas pređe u „Spremno za slanje“ ili ima ocenu 7+; možeš i odmah da pokreneš istraživanje.'} Rezultat se upiše ovde.</div>}
                    {market && <MarketView m={market} job={job} />}
                    <details style="margin-top:12px">
                      <summary class="panel-sum">Unesi ili ispravi ručno</summary>
                      <form method="post" action={`/jobs/${id}/market`} style="margin-top:12px">
                        <div class="form-grid four">
                          <div class="field"><label>Tržište od</label><input name="market_min" inputmode="decimal" value={market?.market_min ?? ''} /></div>
                          <div class="field"><label>Tržište do</label><input name="market_max" inputmode="decimal" value={market?.market_max ?? ''} /></div>
                          <div class="field"><label>Valuta</label><select name="market_currency">{['EUR', 'USD', 'GBP', 'RSD'].map((cur) => <option selected={(market?.market_currency ?? job.salary_currency ?? 'EUR') === cur}>{cur}</option>)}</select></div>
                          <div class="field"><label>Period</label><select name="market_period">{([['month', 'Mesečno'], ['year', 'Godišnje'], ['hour', 'Po satu']] as const).map(([v, l]) => <option value={v} selected={(market?.market_period ?? job.salary_period ?? 'month') === v}>{l}</option>)}</select></div>
                        </div>
                        <div class="form-grid four">
                          <div class="field"><label>Iznos je</label><select name="market_kind">{([['gross', 'bruto plata'], ['net', 'neto'], ['invoice', 'faktura (ugovor)']] as const).map(([v, l]) => <option value={v} selected={(market?.market_kind ?? 'gross') === v}>{l}</option>)}</select></div>
                          <div class="field"><label>Minimum (ispod ne ideš)</label><input name="floor_amount" inputmode="decimal" value={market?.floor_amount ?? ''} /></div>
                          <div class="field"><label>Meta</label><input name="target_amount" inputmode="decimal" value={market?.target_amount ?? ''} /></div>
                          <div class="field"><label>Ambiciozno</label><input name="stretch_amount" inputmode="decimal" value={market?.stretch_amount ?? ''} /></div>
                        </div>
                        <div class="form-grid">
                          <div class="field"><label>Kontraponuda</label><input name="counter_amount" inputmode="decimal" value={market?.counter_amount ?? ''} /></div>
                          <div class="field"><label>Izvori (link po redu)</label><textarea name="market_sources" rows={2}>{market?.market_sources ?? ''}</textarea></div>
                        </div>
                        <div class="field"><label>Rečenica za „expectations“ (engleski)</label><textarea name="expectation_line" rows={2}>{market?.expectation_line ?? ''}</textarea></div>
                        <div class="field"><label>Tekst za pregovore</label><textarea name="counter_text" rows={4}>{market?.counter_text ?? ''}</textarea></div>
                        <div class="form-actions"><button class="btn btn-solid btn-sm" type="submit">Sačuvaj</button></div>
                      </form>
                    </details>
                  </div>
                )}
                </div>

                {tab === 'istorija' && (
                  <div class="panel">
                    <form method="post" action={`/jobs/${id}/note`} style="display:flex;gap:8px;margin-bottom:10px">
                      <div class="field" style="flex:1;margin:0"><input name="body" placeholder="Dodaj belešku u istoriju…" required /></div>
                      <button type="submit" class="btn btn-line btn-sm">Dodaj</button>
                    </form>
                    {events.length === 0 && <div class="faint" style="font-size:.86rem">Još nema zapisa.</div>}
                    {events.map((e) => (
                      <div class="ev">
                        <div class="who">{fmtDateTime(e.created_at)}<br />{e.actor}</div>
                        <div class="body" data-pii>{e.body}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div class="stack">
                <div class="panel">
                  <div class="panel-head"><h3>Tok</h3></div>
                  <div class="timeline">
                    <div class="done"><span class="k">Pronađeno</span><span class="v">{fmtDate(job.found_at)}</span></div>
                    <div class={job.verified_at ? 'done' : ''}><span class="k">Oglas proveren</span><span class="v">{job.verified_at ? fmtDate(job.verified_at) : '—'}</span></div>
                    <div class={job.applied_at ? 'done' : ''}><span class="k">Prijava poslata</span><span class="v">{job.applied_at ? fmtDate(job.applied_at) : '—'}</span></div>
                  </div>
                  <div class="side-field" style="margin-top:14px">
                    <div class="k">Podsetnik</div>
                    <form method="post" action={`/jobs/${id}/followup`} style="display:flex;gap:6px">
                      <input class="date-input" name="date" placeholder="dd.mm.gggg." value={job.follow_up_on ? fmtDate(job.follow_up_on) : ''} style="flex:1;min-width:0" />
                      <button type="submit" class="btn btn-line btn-sm">OK</button>
                    </form>
                  </div>
                  <div class="side-field" style="margin:0"><div class="k">Izvor</div><div class="v">{SOURCE_LABEL[job.source]}{link && <> · <a href={link} target="_blank" rel="noopener noreferrer" class="host">{hostOf(job.url)} ↗</a></>}</div></div>
                </div>

                <details class="panel danger-zone">
                  <summary>Ukloni oglas</summary>
                  <form method="post" action={`/jobs/${id}/exclude`} style="margin-top:12px">
                    <div class="field"><input name="reason" placeholder="Razlog (npr. ne primaju Srbiju)" /></div>
                    <button type="submit" class="btn btn-line btn-sm" style="width:100%;justify-content:center"><Mi n="obrisi" />Izbaci, agent ga više ne vraća</button>
                  </form>
                  <form method="post" action={`/jobs/${id}/delete`} style="margin-top:8px" onsubmit="return confirm('Obrisati ovaj posao? Agent može ponovo da ga nađe.')">
                    <button type="submit" class="btn btn-danger btn-sm" style="width:100%;justify-content:center"><Mi n="obrisi" />Samo obriši</button>
                  </form>
                </details>
              </div>
            </div>
            )}
          </>
        )}
      </div>
      {!edit && tab === 'plata' && <script src="/calculator.js" defer></script>}
    </Layout>,
  );
});

interface MarketRow {
  job_id: number;
  market_min: number | null;
  market_max: number | null;
  market_currency: string | null;
  market_period: string | null;
  market_sources: string | null;
  counter_amount: number | null;
  counter_text: string | null;
  market_kind: string | null;
  floor_amount: number | null;
  target_amount: number | null;
  stretch_amount: number | null;
  confidence: string | null;
  role_group: string | null;
  expectation_line: string | null;
  rationale: string | null;
  updated_at: string;
}

jobRoutes.post('/jobs/:id/cv', async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const cv = Number(b.cv_version_id) || null;
  await c.env.DB.prepare(`UPDATE jobs SET cv_version_id = ?, updated_at = datetime('now') WHERE id = ?`).bind(cv, id).run();
  await invalidateGaps(c.env.DB, id);
  return c.redirect(`/jobs/${id}?tab=prijava&ok=saved`);
});

jobRoutes.post('/jobs/:id/market', async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const n = (v: unknown) => numOrNull(v);
  const cur = ['EUR', 'USD', 'GBP', 'RSD'].includes(String(b.market_currency)) ? String(b.market_currency) : 'EUR';
  const per = ['month', 'year', 'hour'].includes(String(b.market_period)) ? String(b.market_period) : 'month';
  await c.env.DB.prepare(
    `INSERT INTO salary_research (job_id, market_min, market_max, market_currency, market_period, market_sources, counter_amount, counter_text,
       market_kind, floor_amount, target_amount, stretch_amount, expectation_line, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(job_id) DO UPDATE SET market_min=excluded.market_min, market_max=excluded.market_max, market_currency=excluded.market_currency,
       market_period=excluded.market_period, market_sources=excluded.market_sources, counter_amount=excluded.counter_amount,
       counter_text=excluded.counter_text, market_kind=excluded.market_kind, floor_amount=excluded.floor_amount, target_amount=excluded.target_amount,
       stretch_amount=excluded.stretch_amount, expectation_line=excluded.expectation_line, updated_at=datetime('now')`,
  ).bind(id, n(b.market_min), n(b.market_max), cur, per, str(b.market_sources), n(b.counter_amount), str(b.counter_text),
    ['gross', 'net', 'invoice'].includes(String(b.market_kind)) ? String(b.market_kind) : 'gross', n(b.floor_amount), n(b.target_amount), n(b.stretch_amount), str(b.expectation_line)).run();
  return c.redirect(`/jobs/${id}?tab=plata&ok=saved`);
});

jobRoutes.post('/jobs/:id/edit', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const input = readInput(await c.req.parseBody());
  if (typeof input === 'string') return c.redirect(`/jobs/${id}?edit=1`);
  await updateJob(c.env.DB, id, input, user.name);
  return c.redirect(`/jobs/${id}?ok=saved`);
});

jobRoutes.post('/jobs/:id/stage', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const st = String(b.stage);
  if (!STAGE_KEYS.includes(st as any)) return c.redirect(`/jobs/${id}#proces`);
  // Reaching an interview-type stage also moves the card to the Intervju column; Ponuda moves it to Ponuda.
  const status = st === 'offer' ? 'offer' : st === 'applied' ? null : 'interview';
  const r = await c.env.DB.prepare(
    `UPDATE jobs SET stage = ?, status = CASE WHEN ? IS NULL OR status IN ('rejected') THEN status ELSE ? END, updated_at = datetime('now') WHERE id = ?`,
  ).bind(st, status, status, id).run();
  if (!r.meta.changes) return c.redirect('/jobs');
  if (status) {
    const now = await c.env.DB.prepare('SELECT status FROM jobs WHERE id = ?').bind(id).first<{ status: string }>();
    if (now?.status === status) await c.env.DB.batch(statusSideEffects(c.env.DB, id, status));
  }
  await addEvent(c.env.DB, id, user.name, `Faza procesa: ${st}.`);
  return c.redirect(`/jobs/${id}?ok=stage#proces`);
});

// Company's own process: Alex can move the current step by hand (the agent moves it from mail).
jobRoutes.post('/jobs/:id/process-step', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const at = Number(b.at);
  const job = await c.env.DB.prepare('SELECT process FROM jobs WHERE id = ?').bind(id).first<{ process: string | null }>();
  const steps = (job?.process ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  if (!job || !Number.isInteger(at) || at < 0 || at >= steps.length) return c.redirect(`/jobs/${id}#proces`);
  const status = at === steps.length - 1 ? 'offer' : at > 0 ? 'interview' : null;
  await c.env.DB.prepare(`UPDATE jobs SET process_at = ?, status = CASE WHEN ? IS NULL OR status = 'rejected' THEN status ELSE ? END, updated_at = datetime('now') WHERE id = ?`)
    .bind(at, status, status, id).run();
  await addEvent(c.env.DB, id, user.name, `Korak procesa: ${steps[at]}.`);
  return c.redirect(`/jobs/${id}?ok=stage#proces`);
});

jobRoutes.post('/jobs/:id/todo', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const done = b.done === '1';
  const todo = done ? null : String(b.todo ?? '').trim() || null;
  const due = done || !todo ? null : /^\d{4}-\d{2}-\d{2}$/.test(String(b.todo_due)) ? String(b.todo_due) : null;
  const prev = await c.env.DB.prepare('SELECT todo FROM jobs WHERE id = ?').bind(id).first<{ todo: string | null }>();
  if (!prev) return c.redirect('/jobs');
  await c.env.DB.prepare("UPDATE jobs SET todo = ?, todo_due = ?, updated_at = datetime('now') WHERE id = ?").bind(todo, due, id).run();
  await addEvent(c.env.DB, id, user.name, done ? `Urađeno: ${prev.todo ?? 'zadatak'}.` : todo ? `Zadatak: ${todo}${due ? ` (rok ${due})` : ''}.` : 'Zadatak uklonjen.');
  return c.redirect(`/jobs/${id}?ok=${done ? 'tododone' : 'todo'}#proces`);
});

jobRoutes.post('/jobs/:id/trust', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const t = ['ok', 'caution', 'scam'].includes(String(b.trust)) ? String(b.trust) : null;
  const r = await c.env.DB.prepare("UPDATE jobs SET trust = ?, trust_checked_at = CASE WHEN ? IS NULL THEN trust_checked_at ELSE datetime('now') END, updated_at = datetime('now') WHERE id = ?").bind(t, t, id).run();
  if (!r.meta.changes) return c.redirect('/jobs');
  await addEvent(c.env.DB, id, user.name, `Legitimnost: ${t ? { ok: 'firma proverena', caution: 'oprez', scam: 'verovatno prevara' }[t] : 'nije provereno'} (ručno).`);
  return c.redirect(`/jobs/${id}?ok=trust#legitimnost`);
});

jobRoutes.post('/jobs/:id/follow-up', async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const user = c.get('user') as SessionUser;
  const text = String(b.follow_up_text ?? '').trim().slice(0, 6000);
  if (b.sent === '1') {
    const next = addDaysISO(todayISO(), 7);
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE jobs SET follow_up_text = NULL, follow_up_subject = NULL, follow_up_to = NULL, follow_up_on = ?, updated_at = datetime('now') WHERE id = ?").bind(next, id),
      c.env.DB.prepare('INSERT INTO job_events (job_id, actor, body) VALUES (?, ?, ?)').bind(id, user.name, `Follow-up poslat. Sledeća provera ${next.split('-').reverse().join('.')}.`),
    ]);
    return c.redirect(`/jobs/${id}`);
  }
  await c.env.DB.prepare("UPDATE jobs SET follow_up_text = ?, updated_at = datetime('now') WHERE id = ?").bind(text || null, id).run();
  return c.redirect(`/jobs/${id}#followup`);
});

jobRoutes.post('/jobs/:id/status', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const body = await c.req.parseBody();
  if (isStatus(body.status)) await setStatus(c.env.DB, id, body.status, user.name);
  return c.redirect(`/jobs/${id}?ok=status`);
});

/** Animacija ponude je puštena: ne ponavlja se. */
jobRoutes.post('/jobs/:id/ponuda', async (c) => {
  const id = Number(c.req.param('id'));
  const job = await c.env.DB.prepare("SELECT id FROM jobs WHERE id = ? AND status = 'offer'").bind(id).first();
  if (job) await markOfferSeen(c.env.DB, id);
  return c.json({ ok: !!job });
});

jobRoutes.post('/jobs/:id/followup', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const body = await c.req.parseBody();
  await setFollowUp(c.env.DB, id, parseDateInput(body.date), user.name);
  return c.redirect(`/jobs/${id}?ok=fu`);
});

jobRoutes.post('/jobs/:id/note', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const body = await c.req.parseBody();
  const text = str(body.body);
  if (text) await addEvent(c.env.DB, id, user.name, text);
  return c.redirect(`/jobs/${id}?tab=istorija&ok=note`);
});

jobRoutes.post('/jobs/:id/package', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const body = await c.req.parseBody();
  await savePackage(c.env.DB, id, { cover_letter: str(body.cover_letter), cv_bullets: str(body.cv_bullets), answers: str(body.answers) }, user.name);
  return c.redirect(`/jobs/${id}?tab=prijava&ok=pkg`);
});

jobRoutes.post('/jobs/:id/exclude', async (c) => {
  const id = Number(c.req.param('id'));
  const body = await c.req.parseBody();
  await excludeJob(c.env.DB, id, str(body.reason));
  return c.redirect('/jobs?ok=excluded');
});

jobRoutes.post('/jobs/:id/delete', async (c) => {
  await deleteJob(c.env.DB, Number(c.req.param('id')));
  return c.redirect('/jobs?ok=deleted');
});
