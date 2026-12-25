import { Hono } from 'hono';
import type { Env, SessionUser, JobRow } from '../../types';
import { STATUSES, STATUS_LABEL } from '../../types';
import { Icon, StageMark } from '../../views/icon';
import { Layout, Topbar } from '../../views/layout';
import { hostOf } from '../../views/helpers';
import { parseRisks } from '../jobs/facts';
import { FEELINGS } from '../calendar/service';
import { REPLY_STATUS_LABEL, type RejectionRow } from '../rejections/routes';
import { STAGE_LABEL } from '../rejections/template';
import { fmtDate } from '../../lib/format';

type Vars = { user: SessionUser | null };
export const statsRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

type J = Pick<JobRow, 'id' | 'status' | 'source' | 'url' | 'contract_type' | 'level' | 'risks' | 'applied_at' | 'found_at'> & { n_iv: number };

const APPLIED = new Set(['applied', 'interview', 'offer']);
const applied = (j: J) => !!j.applied_at || APPLIED.has(j.status);
const responded = (j: J) => applied(j) && (j.status === 'interview' || j.status === 'offer' || j.status === 'rejected' || j.n_iv > 0);
const interviewed = (j: J) => j.status === 'interview' || j.status === 'offer' || j.n_iv > 0;

const PLATFORMS: [RegExp, string][] = [
  [/greenhouse/, 'Greenhouse'], [/lever\.co/, 'Lever'], [/ashbyhq/, 'Ashby'], [/workable/, 'Workable'], [/teamtailor/, 'Teamtailor'],
  [/recruitee/, 'Recruitee'], [/pinpoint/, 'Pinpoint'], [/breezy/, 'Breezy'], [/personio/, 'Personio'], [/smartrecruiters/, 'SmartRecruiters'],
  [/workday|myworkdayjobs/, 'Workday'], [/upwork/, 'Upwork'], [/infostud/, 'Infostud'], [/helloworld/, 'HelloWorld'], [/joberty/, 'Joberty'],
  [/linkedin/, 'LinkedIn'], [/dynamitejobs/, 'Dynamite Jobs'], [/wellfound/, 'Wellfound'], [/braintrust/, 'Braintrust'], [/contra\.com/, 'Contra'],
];
function platform(j: J): string {
  if (j.source === 'gmail' && !j.url) return 'Iz Gmail-a';
  const h = hostOf(j.url);
  if (!h) return j.source === 'manual' ? 'Ručno (bez linka)' : 'Nepoznato';
  return PLATFORMS.find(([re]) => re.test(h))?.[1] ?? 'Sajt firme';
}
function contract(j: J): string {
  const t = `${j.contract_type ?? ''}`.toLowerCase();
  if (!t) return 'Nije navedeno';
  if (/upwork|freelanc|braintrust|contra\b/.test(t)) return 'Freelance platforma';
  if (/part-time|part time|\d+\s*h\/ned/.test(t) && !/full-time/.test(t)) return 'Part-time';
  if (/projek|project/.test(t)) return 'Projekat';
  if (/contractor|contract|b2b|eor/.test(t)) return 'Contractor / B2B';
  return 'Zaposlenje (full-time)';
}
function group(j: J): string {
  const g = parseRisks(j.risks).facts.find((f) => f.key === 'group')?.head;
  if (g) {
    const s = g.toLowerCase();
    // Custom group names (testers, new groups) are shown as they are.
    if (!/junior ops|quickbase|low-code|paralel|head|senior|\bmid\b/.test(s)) return g.replace(/\.$/, '').trim();
    if (s.includes('junior ops')) return 'Junior ops/admin';
    if (s.includes('quickbase') || s.includes('low-code')) return 'Quickbase / low-code';
    if (s.includes('paralel')) return 'Paralelno / Mid';
    if (s.includes('head') || s.includes('senior')) return 'Head / Senior';
    if (s.includes('mid')) return 'Mid';
  }
  return j.level === 'head' ? 'Head / Senior' : 'Mid';
}

interface Agg { key: string; total: number; applied: number; responded: number; interviews: number; offers: number }
function aggregate(jobs: J[], by: (j: J) => string): Agg[] {
  const m = new Map<string, Agg>();
  for (const j of jobs) {
    const k = by(j);
    const a = m.get(k) ?? { key: k, total: 0, applied: 0, responded: 0, interviews: 0, offers: 0 };
    a.total++;
    if (applied(j)) a.applied++;
    if (responded(j)) a.responded++;
    if (interviewed(j)) a.interviews++;
    if (j.status === 'offer') a.offers++;
    m.set(k, a);
  }
  return [...m.values()].sort((a, b) => b.applied - a.applied || b.total - a.total);
}
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

const plural = (n: number, one: string, few: string, many: string) => { const d = n % 10, h = n % 100; return d === 1 && h !== 11 ? one : d >= 2 && d <= 4 && (h < 12 || h > 14) ? few : many; };

/** Tabela „šta donosi odgovore“ (izvor, grupa ili ugovor). */
function Rates({ first, rows, all }: { first: string; rows: Agg[]; all?: boolean }) {
  const shown = all ? rows : rows.filter((r) => r.applied > 0).slice(0, 7);
  if (!shown.length) return <p class="quiet">Ovde stiže poređenje čim pošalješ prve prijave.</p>;
  return (
    <div class="table-wrap">
      <table class="tb">
        <thead><tr><th>{first}</th>{all && <th>Pronađeno</th>}<th>Poslato</th><th>Odgovori</th><th>Intervjui</th><th>Odziv</th></tr></thead>
        <tbody>
          {shown.map((r) => <tr><th scope="row">{r.key}</th>{all && <td>{r.total}</td>}<td>{r.applied}</td><td>{r.responded}</td><td>{r.interviews}</td><td>{r.applied ? `${pct(r.responded, r.applied)}%` : '—'}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** Stubići: čeka (svetlo), odbijeno (sivo), došlo do intervjua (puno). */
function Bars({ cols }: { cols: { label: string; iv: number; rej: number; wait: number; note?: string }[] }) {
  const max = Math.max(1, ...cols.map((c) => c.iv + c.rej + c.wait));
  const h = (n: number) => `height:calc(${n} * var(--h) / ${max})`;
  return (
    <div class="bars">
      {cols.map((c) => {
        const n = c.iv + c.rej + c.wait;
        return (
          <div class="bw" data-tip={`${c.label} Poslato ${n}: čeka ${c.wait}, odbijeno ${c.rej}, intervju ${c.iv}${c.note ? `. ${c.note}` : ''}`}>
            <b>{n || ''}</b>
            <div class="st">{c.wait > 0 && <i class="w" style={h(c.wait)}></i>}{c.rej > 0 && <i class="r" style={h(c.rej)}></i>}{c.iv > 0 && <i class="k" style={h(c.iv)}></i>}{n === 0 && <i class="z"></i>}</div>
            <span>{c.label}</span>
          </div>
        );
      })}
    </div>
  );
}
const Legend = () => <div class="leg"><span><i></i>čeka</span><span><i class="r"></i>odbijeno</span><span><i class="k"></i>intervju</span></div>;

function isoWeekStart(d: Date): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (x.getUTCDay() + 6) % 7;
  x.setUTCDate(x.getUTCDate() - day);
  return x.toISOString().slice(0, 10);
}

statsRoutes.get('/stats', async (c) => {
  const user = c.get('user') as SessionUser;
  const { results } = await c.env.DB.prepare(
    `SELECT j.id, j.status, j.source, j.url, j.contract_type, j.level, j.risks, j.applied_at, j.found_at,
            (SELECT count(*) FROM interviews i WHERE i.job_id = j.id) AS n_iv FROM jobs j`,
  ).all<J>();
  const jobs = results ?? [];
  const { results: exp } = await c.env.DB.prepare(
    `SELECT j.id AS job_id, j.company, count(*) AS n, avg(f.feeling) AS feeling,
            avg((coalesce(f.r_respect,0)+coalesce(f.r_prep,0)+coalesce(f.r_clarity,0)+coalesce(f.r_time,0)+coalesce(f.r_comms,0)) * 1.0 /
                nullif((f.r_respect IS NOT NULL)+(f.r_prep IS NOT NULL)+(f.r_clarity IS NOT NULL)+(f.r_time IS NOT NULL)+(f.r_comms IS NOT NULL), 0)) AS score,
            sum(f.would_work = 'yes') AS yes, sum(f.would_work = 'no') AS no, sum(f.red_flags IS NOT NULL AND f.red_flags != '') AS flags
     FROM interview_feedback f JOIN interviews i ON i.id = f.interview_id LEFT JOIN jobs j ON j.id = i.job_id
     GROUP BY j.id ORDER BY score DESC`,
  ).all<{ job_id: number | null; company: string | null; n: number; feeling: number | null; score: number | null; yes: number; no: number; flags: number }>();
  const { results: rejs } = await c.env.DB.prepare(
    `SELECT r.*, j.company, j.title FROM rejections r JOIN jobs j ON j.id = r.job_id ORDER BY coalesce(r.received_on, r.created_at) DESC`,
  ).all<RejectionRow & { company: string; title: string }>();
  const rejList = rejs ?? [];
  const rejGeneric = rejList.filter((r) => r.generic === 1).length;
  const rejOpen = rejList.filter((r) => r.reply_status === 'none').length;
  const tot = aggregate(jobs, () => 'Sve')[0] ?? { key: '', total: 0, applied: 0, responded: 0, interviews: 0, offers: 0 };
  const rejectedAfter = jobs.filter((j) => applied(j) && j.status === 'rejected').length;


  // Applications per week, last 12 weeks, stacked by outcome.
  const outcome = (j: J) => (j.status === 'offer' || interviewed(j) ? 'iv' : j.status === 'rejected' ? 'rej' : 'wait');
  const weeks: { w: string; iv: number; rej: number; wait: number }[] = [];
  const now = new Date();
  for (let i = 11; i >= 0; i--) weeks.push({ w: isoWeekStart(new Date(now.getTime() - i * 7 * 86400000)), iv: 0, rej: 0, wait: 0 });
  // Months of the current year.
  const year = now.getUTCFullYear();
  const months = Array.from({ length: 12 }, (_, m) => ({ m, iv: 0, rej: 0, wait: 0, found: 0 }));
  for (const j of jobs) {
    if (j.found_at && j.found_at.startsWith(String(year))) months[Number(j.found_at.slice(5, 7)) - 1].found++;
    if (!j.applied_at) continue;
    const o = outcome(j);
    const w = weeks.find((x) => x.w === isoWeekStart(new Date(j.applied_at + 'T12:00:00Z')));
    if (w) w[o]++;
    if (j.applied_at.startsWith(String(year))) months[Number(j.applied_at.slice(5, 7)) - 1][o]++;
  }
  const MN = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'];
  const statusN = STATUSES.map((st) => ({ st, n: jobs.filter((j) => j.status === st).length })).filter((x) => x.n);
  const byGroup = aggregate(jobs, group);
  const funnel = [['Pronađeno', tot.total, 'b1'], ['Poslato', tot.applied, 'b3'], ['Odgovorili', tot.responded, 'b4'], ['Intervju', tot.interviews, 'b4'], ['Ponuda', tot.offers, 'b5']] as const;
  // Prazne nedelje na početku se ne crtaju (najmanje 6 poslednjih ostaje).
  const firstW = Math.min(weeks.findIndex((w) => w.iv + w.rej + w.wait > 0) >>> 0, weeks.length - 6);

  const rated = (rows: Agg[]) => rows.filter((r) => r.applied >= 3 && r.key !== 'Nepoznato').map((r) => ({ ...r, rate: pct(r.responded, r.applied) })).sort((a, b) => b.rate - a.rate || b.applied - a.applied);
  const srcR = rated(aggregate(jobs, platform));
  const best = srcR[0]?.rate ? srcR[0] : null;
  const respRate = pct(tot.responded, tot.applied);
  const lede = !tot.applied
    ? 'Kad pošalješ prve prijave, ovde se vidi šta donosi odgovore, a šta ne.'
    : best
      ? `Najviše odgovora donosi ${best.key}: ${best.responded} na ${best.applied} ${plural(best.applied, 'prijavu', 'prijave', 'prijava')}. Tišina se ne računa kao odgovor.`
      : `Odgovor stiže na ${respRate}% prijava. Tišina se ne računa kao odgovor.`;

  return c.html(
    <Layout title="Statistika" active="stats" user={user}>
      <Topbar right={<a href="/stats/agents" class="btn btn-sm">Agenti i platforme<Icon n="desno" /></a>} />
      <div class="content">
        <h1 class="vh">Statistika</h1>
        <div class="g12">
          <section class="tus s5 st-top">
            <div><b class="big">{tot.applied}</b><p>{plural(tot.applied, 'prijava', 'prijave', 'prijava')}, {tot.interviews} {plural(tot.interviews, 'intervju', 'intervjua', 'intervjua')} i {tot.offers} {plural(tot.offers, 'ponuda', 'ponude', 'ponuda')}</p></div>
            <div><p class="d">{lede}</p><a href="/platforms" class="btn">Platforme</a></div>
          </section>
          <section class="panel s7">
            <div class="ch"><h2>Prijave po nedeljama</h2><Legend /></div>
            <Bars cols={weeks.slice(firstW).map((w) => ({ label: `${Number(w.w.slice(8, 10))}. ${Number(w.w.slice(5, 7))}.`, iv: w.iv, rej: w.rej, wait: w.wait }))} />
          </section>
          <section class="panel s5">
            <div class="ch"><h2>Od oglasa do ponude</h2></div>
            <div class="fun">{funnel.map(([l, n, cls]) => <div><span>{l}</span><i class={cls} style={`width:${tot.total ? Math.max((n / tot.total) * 100, n ? 4 : 0) : 0}%`}></i><b>{n}</b></div>)}</div>
          </section>
          <section class="panel s7"><div class="ch"><h2>Odakle stižu odgovori</h2></div><Rates first="Izvor" rows={aggregate(jobs, platform)} /></section>
          <section class="panel s7"><div class="ch"><h2>Koja vrsta uloge ti ide</h2></div><Rates first="Grupa" rows={byGroup} /></section>
          <section class="panel s5">
            <div class="ch"><h2>Oglasi po fazama</h2></div>
            <div class="faze">{statusN.map((x) => <a href={`/jobs?col=${x.st}`}><StageMark s={x.st} /><span>{STATUS_LABEL[x.st]}</span><b>{x.n}</b></a>)}</div>
          </section>
          <section class="panel s12 nums4">
            <h2>Odbijenice</h2>
            <span><b>{rejectedAfter}</b>posle prijave, {pct(rejectedAfter, tot.applied)}%</span>
            <span><b>{rejGeneric}</b>{plural(rejGeneric, 'šablonska poruka', 'šablonske poruke', 'šablonskih poruka')}</span>
            <span><b>{rejList.length - rejGeneric}</b>sa konkretnim razlogom</span>
            <span><b>{rejOpen}</b>bez tvog odgovora</span>
          </section>
        </div>
        <details class="panel more-p">
          <summary class="fold">Sve tabele: meseci, odbijenice, iskustvo sa intervjuima, izvori, grupe i ugovori</summary>
          <div class="stack">
          <div>
            <h3>Prijave po mesecima, {year}.</h3>
            <Bars cols={months.map((m) => ({ label: MN[m.m], iv: m.iv, rej: m.rej, wait: m.wait, note: m.found ? `Pronađeno ${m.found}` : '' }))} />
          </div>
        {rejList.length > 0 && (
          <div>
            <h3>Odbijenice</h3>
            <div class="table-wrap"><table class="compact">
              <thead><tr><th>Firma</th><th>Primljeno</th><th>Faza</th><th>Vrsta</th><th>Odgovor</th></tr></thead>
              <tbody>
                {rejList.map((r) => (
                  <tr>
                    <td><a href={`/jobs/${r.job_id}#odbijenica`} class="job-title" data-pii>{r.company}</a><div class="job-co">{r.title}</div></td>
                    <td class="num">{r.received_on ? fmtDate(r.received_on) : '—'}</td>
                    <td>{STAGE_LABEL[r.stage]}</td>
                    <td>{r.generic ? 'Šablonska' : 'Konkretna'}</td>
                    <td class={`rej-st rej-${r.reply_status}`}>{REPLY_STATUS_LABEL[r.reply_status]}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}

        {(exp ?? []).length > 0 && (
          <div>
            <h3>Iskustvo sa intervjuima (tvoje ocene)</h3>
            <div class="table-wrap"><table class="compact">
              <thead><tr><th>Firma</th><th>Intervjua</th><th>Kako si se osećao</th><th>Ocena intervjuera</th><th>Radio bih kod njih</th><th>Upozorenja</th></tr></thead>
              <tbody>
                {(exp ?? []).map((e) => (
                  <tr>
                    <td class="job-title">{e.job_id ? <a href={`/jobs/${e.job_id}?tab=intervjui`} data-pii>{e.company}</a> : '—'}</td>
                    <td class="num">{e.n}</td>
                    <td>{e.feeling ? FEELINGS[Math.round(e.feeling)] : '—'}</td>
                    <td class="num">{e.score ? `${e.score.toFixed(1)} od 5` : '—'}</td>
                    <td class="num">{e.yes ? 'da' : e.no ? 'ne' : '—'}</td>
                    <td>{e.flags ? <span class="flag"><Icon n="upozorenje" />{e.flags}</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>
        )}

          <div><h3>Po izvoru</h3><Rates first="Izvor" rows={aggregate(jobs, platform)} all /></div>
          <div><h3>Po grupi uloga</h3><Rates first="Grupa" rows={byGroup} all /></div>
          <div><h3>Po tipu ugovora</h3><Rates first="Ugovor" rows={aggregate(jobs, contract)} all /></div>
          </div>
        </details>
      </div>
    </Layout>,
  );
});
