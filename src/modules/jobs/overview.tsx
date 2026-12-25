// Job page "Pregled": one stage-driven action block on top, then every detail
// in always-open, categorised cards (no tabs, no accordions to click through).
import { raw } from 'hono/html';
import type { JobRow, PackageRow, EventRow } from '../../types';
import type { AtsResult } from '../../lib/ats';
import { atsTone } from '../../lib/ats';
import type { Fact, Note } from './facts';
import { parseHours } from './facts';
import { fmtDate, fmtDateTime, SalaryTag } from '../../views/helpers';
import { fmtWhen } from '../../lib/tz';
import { renderMarkdown } from '../../lib/markdown';
import { TrustBadge } from '../trust/view';
import { TRUST_LABEL, type Signal } from '../trust/signals';
import { ContactChip, type ContactRow } from '../contacts/routes';
import type { InterviewRow } from '../calendar/service';
import { parseSteps } from '../../lib/mailfmt';
import { MailCard, type EmailRow } from '../emails/routes';
import type { GapReport } from '../../lib/gaps';
import { gapLine } from './gapsView';
import { FitRing, Icon as Ico, Mi } from '../../views/icon';

type CvSrc = { markdown: string; origin: string; versionName: string | null } | null;

const IC: Record<string, string> = {
  fit: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>',
  pay: '<circle cx="12" cy="12" r="9"/><path d="M15 9h-4a2 2 0 0 0 0 4h2a2 2 0 0 1 0 4H9M12 6v2M12 16v2"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.5 3-6 6.5-6s6.5 2.5 6.5 6"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.5 0 4.5 2 4.5 5"/>',
  hist: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  text: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  note: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
};
const Icon = ({ k }: { k: string }) => raw(`<span class="dc-ic" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[k]}</svg></span>`);

function Card({ icon, title, right, wide, id, children }: { icon: string; title: string; right?: any; wide?: boolean; id?: string; children?: any }) {
  return (
    <section class={`dcard${wide ? ' wide' : ''}`} id={id}>
      <div class="dc-head"><Icon k={icon} /><h3>{title}</h3>{right && <div class="dc-right">{right}</div>}</div>
      {children}
    </section>
  );
}

const Row = ({ k, children, tone }: { k: string; children?: any; tone?: string | null }) => (
  <div class="dc-row"><span class="k">{k}</span><span class={`v${tone ? ` t-${tone}` : ''}`}>{children}</span></div>
);

/* ---------- "Sledeći korak": timestamped bullets, newest highlighted ---------- */

export function NextSteps({ raw: text, due }: { raw: string | null; due: boolean }) {
  const steps = parseSteps(text);
  if (!steps.length) return <div class="v">Javi se poslodavcu.</div>;
  return (
    <ul class="ns-list">
      {steps.map((s, i) => (
        <li class={`${i === steps.length - 1 ? 'now' : ''}${s.date ? '' : ' nodate'}`}>
          {s.date && <span class="ns-ts">{s.date}{s.time && <span class="ns-time">{s.time}</span>}</span>}
          <span class="ns-t">{s.text}</span>
        </li>
      ))}
    </ul>
  );
}

/* ---------- "Napravi prilagođen CV" ---------- */

export const cvPending = (job: JobRow) => !!job.cv_requested_at && (!job.cv_tailored_at || job.cv_tailored_at < job.cv_requested_at);

export function CvRequest({ job, compact }: { job: JobRow; compact?: boolean }) {
  if (cvPending(job))
    return <span class="cvreq-wait"><i></i>Agent pravi prilagođen CV (zatraženo {fmtDateTime(job.cv_requested_at!)})</span>;
  return (
    <form method="post" action={`/jobs/${job.id}/cv-request`} class="cvreq" onsubmit={job.cv_tailored ? "return confirm('Agent će napraviti novi prilagođen CV umesto postojećeg. Nastaviti?')" : undefined}>
      <button type="submit" class={compact ? 'linkbtn' : 'btn btn-go btn-sm'} data-busy="Šaljem…">{job.cv_tailored ? 'Napravi ponovo' : compact ? 'napravi prilagođen CV' : 'Napravi prilagođen CV'}</button>
    </form>
  );
}

/* ---------- Top block: what to do now ---------- */

export function ReadyHero({ job, pkg, cvSrc, ats, gap, link }: { job: JobRow; pkg: PackageRow | null; cvSrc: CvSrc; ats: AtsResult | null; gap?: GapReport | null; link: string | null }) {
  const id = job.id;
  const items: { tone: 'good' | 'warn' | 'bad' | 'none'; t: string; d?: any }[] = [];
  items.push(
    cvSrc
      ? { tone: cvSrc.origin === 'tailored' ? 'good' : 'warn', t: cvSrc.origin === 'tailored' ? 'CV prilagođen ovom oglasu' : `CV: ${cvSrc.versionName ?? "osnovna verzija"}`, d: <><a href={`/jobs/${id}/cv.pdf`} target="_blank" rel="noopener">preuzmi PDF</a> · <a href={`/jobs/${id}/cv`} data-panel="cv">pregled</a> · <a href={`/jobs/${id}?tab=prijava#cvlink`}>link sa praćenjem</a>{cvSrc.origin !== 'tailored' && <> · {cvPending(job) ? <span>agent ga pravi…</span> : <CvRequest job={job} compact />}</>}</> }
      : { tone: 'bad', t: 'Nema CV-a', d: <a href="/materials">dodaj CV verziju</a> },
  );
  if (gap) { const g = gapLine(gap); items.push({ tone: g.tone, t: g.t, d: <>{g.d} · <a href={`/jobs/${id}?tab=prijava#ats`}>detalji</a></> }); }
  else if (ats) items.push({ tone: atsTone(ats.score), t: `ATS poklapanje ${ats.score}%`, d: <>{ats.missing.length ? `Fali u CV-u: ${ats.missing.slice(0, 4).join(', ')}${ats.missing.length > 4 ? '…' : ''} (dodaj samo ako stvarno imaš)` : 'Sve ključne reči su u CV-u'} · <a href={`/jobs/${id}?tab=prijava#ats`}>detalji</a></> });
  else items.push({ tone: 'none', t: 'ATS poklapanje', d: <a href={`/jobs/${id}?tab=prijava#ats`}>nalepi tekst oglasa da se izračuna</a> });
  items.push(pkg?.cover_letter ? { tone: 'good', t: 'Cover letter', d: <><button type="button" class="linkbtn" data-copy-text={pkg.cover_letter}>Kopiraj</button> · <a href={`/jobs/${id}?tab=prijava`}>izmeni</a></> } : { tone: 'warn', t: 'Cover letter nije napisan', d: <a href={`/jobs/${id}?tab=prijava`}>napiši</a> });
  if (pkg?.answers) items.push({ tone: 'good', t: 'Odgovori na pitanja iz forme', d: <><button type="button" class="linkbtn" data-copy-text={pkg.answers}>Kopiraj</button> · <a href={`/jobs/${id}?tab=prijava`}>izmeni</a></> });
  return (
    <div class="tus hero">
      <div class="hero-top"><div><h2>Spremno za prijavu</h2><p>Sve za ovu prijavu je na jednom mestu. Prijavu šalješ ti.</p></div><FitRing fit={job.fit} big /></div>
      <ul class="hero-list">
        {items.map((x) => <li><Ico n={x.tone === 'good' ? 'ok' : x.tone === 'bad' ? 'x' : 'upozorenje'} /><span><b>{x.t}</b>{x.d && <span class="d">{x.d}</span>}</span></li>)}
      </ul>
      <div class="hero-actions">
        {link && <a href={link} target="_blank" rel="noopener noreferrer" class="btn"><Mi n="otvori" />Otvori oglas i prijavi se</a>}
        <form method="post" action={`/jobs/${id}/status`}><button type="submit" name="status" value="applied" class="btn btn-line">Označi kao prijavljen</button></form>
        <a href="#ukloni" class="btn btn-line" onclick="document.getElementById('ukloni').open=true">Preskoči oglas</a>
      </div>
    </div>
  );
}

export function ReviewHero({ job, link, gap }: { job: JobRow; link: string | null; gap?: GapReport | null }) {
  const g = gap ? gapLine(gap) : null;
  return (
    <div class="tus hero">
      <div class="hero-top">
        <div>
          <h2>Da li se prijavljuješ?</h2>
          <p>Agent je našao oglas {fmtDate(job.found_at)}{job.fit != null ? ` i dao mu ${job.fit} od 10` : ''}.</p>
        </div>
        <FitRing fit={job.fit} big />
      </div>
      {g && <ul class="hero-list"><li><Ico n={g.tone === 'good' ? 'ok' : 'upozorenje'} /><span><b>{g.t}</b><span class="d">{g.d}. <a href={`/jobs/${job.id}?tab=prijava#ats`}>Detalji</a></span></span></li></ul>}
      <div class="hero-actions">
        <form method="post" action={`/jobs/${job.id}/status`}><button type="submit" name="status" value="ready" class="btn">Da, pripremi prijavu</button></form>
        {!job.cv_tailored && (cvPending(job) ? <span class="cvreq-wait big"><i></i>Agent pravi prilagođen CV</span> : <form method="post" action={`/jobs/${job.id}/cv-request`}><button type="submit" class="btn btn-line" data-busy="Šaljem…">Napravi prilagođen CV</button></form>)}
        {link && <a href={link} target="_blank" rel="noopener noreferrer" class="btn btn-line"><Mi n="otvori" />Otvori oglas</a>}
        <a href="#ukloni" class="btn btn-line" onclick="document.getElementById('ukloni').open=true">Ne, izbaci</a>
      </div>
    </div>
  );
}

/* ---------- Detail cards ---------- */

export interface DetailProps {
  job: JobRow;
  facts: Fact[];
  notes: Note[];
  pay: string | null;
  salary: string | null;
  signals: Signal[];
  people: ContactRow[];
  ivs: InterviewRow[];
  events: EventRow[];
  market: { market_min: number | null; market_max: number | null; market_currency: string | null; market_period: string | null; counter_amount: number | null; target_amount?: number | null; floor_amount?: number | null } | null;
  link: string | null;
  host: string | null;
  sourceLabel: string;
  mails: EmailRow[];
}

const money = (n: number, cur: string) => `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(n)} ${cur}`;
const plain = (md: string) => md.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim();

export function DetailCards(p: DetailProps) {
  const { job } = p;
  const id = job.id;
  const good = p.facts.filter((f) => f.tone === 'good');
  const warnFacts = p.facts.filter((f) => f.tone === 'warn' || f.tone === 'bad');
  const t = job.trust ?? 'none';
  const legit = job.trust_notes ? plain(job.trust_notes) : null;
  const nextIv = p.ivs.find((x) => new Date(x.starts_at).getTime() > Date.now() - 2 * 3600e3);
  const hoursFact = p.facts.find((f) => f.key === 'hours');
  const h = hoursFact ? parseHours(`${hoursFact.head} ${hoursFact.detail ?? ''}`) : null;
  const workFacts = p.facts.filter((f) => f.key !== 'hours');

  return (
    <div class="dgrid">
      <Card icon="fit" title="Da li vredi" wide right={job.fit != null && <span class="pill">Ocena {job.fit} od 10</span>}>
        <div class="dc-cols">
          <div>
            <div class="dc-sub">Šta je dobro</div>
            {good.length ? <ul class="dc-list">{good.map((f) => <li class="t-good">{f.label}: {f.head}</li>)}</ul> : <div class="faint dc-empty">Agent nije izdvojio prednosti.</div>}
          </div>
          <div>
            <div class="dc-sub">Na šta da paziš</div>
            {warnFacts.length + p.notes.length + p.signals.length ? (
              <ul class="dc-list">
                {p.signals.map((s) => <li class={s.level === 'red' ? 't-bad' : 't-warn'}>{s.text}</li>)}
                {warnFacts.map((f) => <li class={`t-${f.tone}`}>{f.label}: {f.head}</li>)}
                {p.notes.map((n) => <li class="t-warn">{n.label ? `${n.label}: ` : ''}{n.text}</li>)}
              </ul>
            ) : <div class="faint dc-empty">Ništa posebno.</div>}
          </div>
          <div>
            <div class="dc-sub">Legitimnost</div>
            <div class="dc-legit"><TrustBadge trust={job.trust} /></div>
            {legit ? <div class="dc-clip">{legit}</div> : <div class="faint dc-empty">{TRUST_LABEL[t]}. Agent proverava pri sledećem radu.</div>}
            <div class="dc-links">{job.trust_checked_at && <span class="faint">Provereno {fmtDate(job.trust_checked_at.slice(0, 10))} · </span>}<a href="#legitimnost" data-panel="#legitimnost" data-panel-title="Legitimnost">detaljno i ručna ocena</a></div>
          </div>
        </div>
      </Card>

      <Card icon="work" title="Uslovi rada">
        <Row k="Lokacija">{job.location ?? '—'}</Row>
        <Row k="Ugovor">{job.contract_type ?? '—'}</Row>
        {hoursFact && <Row k="Radno vreme" tone={hoursFact.tone}>{hoursFact.head}{h?.local ? <span class="faint"> · kod tebe {h.local}</span> : ''}</Row>}
        {workFacts.map((f) => <Row k={f.label} tone={f.tone}>{f.head}</Row>)}
        {job.domain && <Row k="Domen">{job.domain}</Row>}
      </Card>

      <Card icon="pay" title="Plata">
        <Row k="Iz oglasa">{p.salary ? <SalaryTag job={job} /> : p.pay ?? <span class="faint">nije navedena</span>}</Row>
        {p.market?.market_min != null && <Row k="Tržište">{money(p.market.market_min, p.market.market_currency ?? 'EUR')} – {money(p.market.market_max ?? p.market.market_min, p.market.market_currency ?? 'EUR')}</Row>}
        {p.market?.target_amount != null && <Row k="Tvoja meta">{money(p.market.target_amount, p.market.market_currency ?? 'EUR')}{p.market.floor_amount != null && <span class="faint"> · minimum {money(p.market.floor_amount, p.market.market_currency ?? 'EUR')}</span>}</Row>}
        {p.market?.counter_amount != null && <Row k="Kontraponuda">{money(p.market.counter_amount, p.market.market_currency ?? 'EUR')}</Row>}
        <div class="dc-links"><a href={`/jobs/${id}?tab=plata`}>Kalkulator i tržište</a></div>
      </Card>

      <Card icon="people" title="Ljudi">
        {nextIv && <Row k="Sledeći intervju">{fmtWhen(nextIv.starts_at)}{nextIv.with_whom ? <span data-pii>{` · ${nextIv.with_whom}`}</span> : ''}</Row>}
        {p.people.length ? <div class="contact-list">{p.people.slice(0, 4).map((c) => <ContactChip r={c} />)}</div> : <div class="faint dc-empty">Još nema kontakata.</div>}
        <div class="dc-links"><a href={`/jobs/${id}?tab=intervjui`} data-panel=".layout .stack" data-panel-title="Intervjui i kontakti">{p.people.length > 4 ? `Svi (${p.people.length}) i intervjui →` : 'Intervjui i kontakti'}</a></div>
      </Card>

      <Card icon="hist" title="Istorija">
        <Row k="Pronađeno">{fmtDate(job.found_at)} · {p.sourceLabel}{p.link && <> · <a href={p.link} target="_blank" rel="noopener noreferrer">{p.host} ↗</a></>}</Row>
        <Row k="Prijava">{job.applied_at ? fmtDate(job.applied_at) : <span class="faint">nije poslata</span>}</Row>
        <div class="dc-row">
          <span class="k">Podsetnik</span>
          <form method="post" action={`/jobs/${id}/followup`} class="dc-inline">
            <input class="date-input" name="date" placeholder="dd.mm.gggg." value={job.follow_up_on ? fmtDate(job.follow_up_on) : ''} />
            <button type="submit" class="btn btn-line btn-sm">OK</button>
          </form>
        </div>
        {p.events.slice(0, 3).map((e) => <Row k={fmtDateTime(e.created_at).split(' ')[0]}><span class="dc-ev">{e.body}</span></Row>)}
        <div class="dc-links"><a href={`/jobs/${id}?tab=istorija`} data-panel=".layout .stack" data-panel-title="Istorija i beleške">{p.events.length > 3 ? `Cela istorija (${p.events.length}) →` : 'Istorija i beleške'}</a></div>
      </Card>

      <MailCard job={job} mails={p.mails} />

      <Card icon="note" title="Moje beleške" wide right={<a href={`/jobs/${id}?edit=1`} class="dc-act">izmeni</a>}>
        {job.notes ? <div class="prose" style="padding:0">{raw(renderMarkdown(job.notes, { breaks: true }))}</div> : <div class="faint dc-empty">Još nema beležaka. Agent ovo polje nikad ne menja.</div>}
      </Card>

      <Card icon="text" title="Tekst oglasa" wide id="tekst">
        {job.description ? (
          <>
            <div class="dc-text" id="dcText">{job.description}</div>
            <button type="button" class="linkbtn" onclick="var t=document.getElementById('dcText');t.classList.toggle('open');this.textContent=t.classList.contains('open')?'Skupi tekst ↑':'Prikaži ceo tekst ↓'">Prikaži ceo tekst ↓</button>
          </>
        ) : (
          <div class="faint dc-empty">Nema sačuvanog teksta oglasa. <a href={`/jobs/${id}?tab=prijava#ats`}>Nalepi ga</a> da bi se izračunao ATS.</div>
        )}
      </Card>
    </div>
  );
}

