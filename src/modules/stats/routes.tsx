import { Hono } from 'hono';
import type { Env, SessionUser, JobRow } from '../../types';
import { STATUSES, STATUS_LABEL, STATUS_COLOR } from '../../types';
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

function Breakdown({ title, rows }: { title: string; rows: Agg[] }) {
  const max = Math.max(1, ...rows.map((r) => r.applied));
  return (
    <div class="panel flush table-wrap">
      <div class="panel-head" style="padding:16px 16px 0"><h3>{title}</h3></div>
      <table class="compact wide stats-t">
        <thead><tr><th></th><th>Pronađeno</th><th>Poslato</th><th style="min-width:160px"></th><th>Odgovor</th><th>Intervju</th><th>Stopa odgovora</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr>
              <td class="job-title">{r.key}</td>
              <td class="mono">{r.total}</td>
              <td class="mono">{r.applied}</td>
              <td><div class="sbar"><span class="a" style={`width:${(r.applied / max) * 100}%`}></span><span class="r" style={`width:${(r.responded / max) * 100}%`}></span></div></td>
              <td class="mono">{r.responded}</td>
              <td class="mono">{r.interviews}</td>
              <td class="mono"><b>{r.applied ? `${pct(r.responded, r.applied)}%` : '—'}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Donut({ parts }: { parts: { label: string; n: number; color: string }[] }) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  if (!total) return <div class="faint">Nema podataka.</div>;
  const R = 42, C = 2 * Math.PI * R;
  let off = 0;
  return (
    <div class="st-donut">
      <svg viewBox="0 0 110 110">
        {parts.map((p) => {
          const len = (p.n / total) * C;
          const el = <circle cx="55" cy="55" r={R} fill="none" stroke={p.color} stroke-width="16" stroke-dasharray={`${Math.max(len - 1.5, 0.5)} ${C}`} stroke-dashoffset={-off} transform="rotate(-90 55 55)"><title>{p.label}: {p.n}</title></circle>;
          off += len;
          return el;
        })}
        <text x="55" y="58" text-anchor="middle" class="dn-donut-n">{total}</text>
      </svg>
      <ul>{parts.map((p) => <li><i style={`background:${p.color}`}></i>{p.label}<b>{p.n}</b></li>)}</ul>
    </div>
  );
}

function Stacked({ cols }: { cols: { label: string; iv: number; rej: number; wait: number; note: string }[] }) {
  const max = Math.max(1, ...cols.map((c) => c.iv + c.rej + c.wait));
  return (
    <div class="st-stack">
      {cols.map((c) => {
        const n = c.iv + c.rej + c.wait;
        return (
          <div class="sc" data-tip={`${c.label}: ${n} prijava (intervju ${c.iv}, odbijeno ${c.rej}, čeka ${c.wait})${c.note ? ` · ${c.note}` : ''}`}>
            <div class="n mono">{n || ''}</div>
            <div class="bars" style={`height:${Math.round((n / max) * 170)}px`}>
              {c.wait > 0 && <i style={`flex:${c.wait};background:#f5a524`}></i>}
              {c.rej > 0 && <i style={`flex:${c.rej};background:var(--bad)`}></i>}
              {c.iv > 0 && <i style={`flex:${c.iv};background:#4f8cff`}></i>}
            </div>
            <div class="l mono">{c.label}</div>
          </div>
        );
      })}
    </div>
  );
}

function HBars({ rows }: { rows: { label: string; a: number; b: number }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.a));
  return (
    <div class="st-h">
      {rows.map((r) => (
        <div class="row"><span class="l">{r.label}</span><span class="bar"><i class="a" style={`width:${(r.a / max) * 100}%`}></i><i class="b" style={`width:${(r.b / max) * 100}%`}></i></span><b>{r.a}</b></div>
      ))}
      <div class="legend" style="margin-top:6px"><i class="t-sent"></i>poslato <i class="t-resp"></i>odgovorili</div>
    </div>
  );
}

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
  const bySource = aggregate(jobs, platform).slice(0, 10);
  const byGroup = aggregate(jobs, group);
  const funnel = [
    ['Pronađeno', tot.total, 'var(--stage-new)'],
    ['Poslato', tot.applied, 'var(--stage-contacted)'],
    ['Odgovorili', tot.responded, '#f5a524'],
    ['Intervju', tot.interviews, '#4f8cff'],
    ['Ponuda', tot.offers, 'var(--go)'],
  ] as const;

  const rated = (rows: Agg[]) => rows.filter((r) => r.applied >= 3 && r.key !== 'Nepoznato').map((r) => ({ ...r, rate: pct(r.responded, r.applied) })).sort((a, b) => b.rate - a.rate || b.applied - a.applied);
  const srcR = rated(aggregate(jobs, platform));
  const grpR = rated(byGroup);
  const best = srcR[0], worst = srcR.length > 1 ? srcR[srcR.length - 1] : null;
  const bestG = grpR[0];
  const respRate = pct(tot.responded, tot.applied);
  const ivRate = pct(tot.interviews, tot.applied);
  const lede = tot.applied
    ? `Odgovor stiže na ${respRate}% prijava, a do intervjua dolazi ${ivRate}%. ${bestG ? `Najbolje ti ide grupa ${bestG.key} (${bestG.rate}% odgovora).` : ''} Tišina se ne računa kao odgovor.`
    : 'Kad pošalješ prve prijave, ovde se vidi šta donosi odgovore, a šta ne.';
  const RateList = ({ rows }: { rows: (Agg & { rate: number })[] }) => (
    <div class="sx-rates">
      {rows.slice(0, 7).map((r) => (
        <div class="sx-rate">
          <span class="l">{r.key}</span>
          <span class="bar"><i style={`width:${Math.max(r.rate, 2)}%`}></i></span>
          <b>{r.rate}%</b>
          <span class="n faint">{r.responded}/{r.applied}</span>
        </div>
      ))}
      {rows.length === 0 && <div class="faint" style="font-size:.86rem">Treba bar 3 prijave po grupi da bi poređenje imalo smisla.</div>}
    </div>
  );

  return c.html(
    <Layout title="Statistika" active="stats" user={user}>
      <Topbar crumb={<><a href="/profile">Ja</a> / <b>Statistika</b></>} />
      <div class="content dz mt">
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Ja · Statistika</div>
            <h1>{tot.applied} {tot.applied === 1 ? 'prijava' : 'prijava'} → {tot.interviews} {tot.interviews === 1 ? 'intervju' : 'intervjua'}{tot.offers ? ` → ${tot.offers} ${tot.offers === 1 ? 'ponuda' : 'ponude'}` : ''}</h1>
            <p class="dz-lede">{lede}</p>
            <p><a href="/stats/agents" class="btn btn-line">Agenti i platforme →</a></p>
          </div>
        </header>
        {best && (
          <section class="dz-next k-review">
            <div class="dz-next-l">
              <span class="dz-next-k">Šta radi</span>
              <div class="dz-next-t">Najviše odgovora donosi {best.key}: {best.rate}% od {best.applied} prijava</div>
              <div class="dz-next-s">{worst && worst.key !== best.key ? `Najslabije: ${worst.key}, ${worst.rate}% od ${worst.applied}. ` : ''}Računaju se izvori sa bar 3 prijave.</div>
            </div>
            <div class="dz-next-a"><a href="/platforms" class="btn btn-line">Platforme →</a></div>
          </section>
        )}
        <div class="as-kpi sx-kpi">
          {[
            ['Poslato', tot.applied, `od ${tot.total} pronađenih`, 'var(--stage-contacted)'],
            ['Odgovorili', tot.responded, `${respRate}% od poslatih`, '#f5a524'],
            ['Intervju', tot.interviews, `${ivRate}% od poslatih`, '#4f8cff'],
            ['Odbijeno', rejectedAfter, `${pct(rejectedAfter, tot.applied)}% od poslatih`, 'var(--bad)'],
            ['Ponuda', tot.offers, tot.offers ? `${pct(tot.offers, tot.applied)}% od poslatih` : 'još nema', 'var(--go)'],
          ].map(([l, n, sub, col]) => <div style={`--tc:${col}`}><b>{n}</b><span>{l} · {sub}</span></div>)}
        </div>
        <div class="dz-grid">
          <div class="sx-main">
            <div class="panel">
              <div class="panel-head"><h3>Prijave po nedeljama</h3><span class="legend"><i style="background:#4f8cff"></i>intervju <i style="background:var(--bad)"></i>odbijeno <i style="background:#f5a524"></i>čeka</span></div>
              <Stacked cols={weeks.map((w) => ({ label: `${w.w.slice(8, 10)}.${w.w.slice(5, 7)}.`, iv: w.iv, rej: w.rej, wait: w.wait, note: '' }))} />
            </div>
            <div class="sx-two">
              <div class="panel"><div class="panel-head"><h3>Stopa odgovora po izvoru</h3></div><RateList rows={srcR} /></div>
              <div class="panel"><div class="panel-head"><h3>Stopa odgovora po grupi uloga</h3></div><RateList rows={grpR} /></div>
            </div>
          </div>
          <aside class="dz-side">
            <div class="dz-panel">
              <div class="dz-panel-h">Levak</div>
              <div class="st-funnel">
                {funnel.map(([l, n, col]) => (
                  <div class="st-frow"><span class="l">{l}</span><span class="bar"><i style={`width:${tot.total ? Math.max((n / tot.total) * 100, n ? 1.5 : 0) : 0}%;background:${col}`}></i></span><b>{n}</b></div>
                ))}
              </div>
            </div>
            <div class="dz-panel">
              <div class="dz-panel-h">Oglasi po fazama</div>
              <Donut parts={statusN.map((x) => ({ label: STATUS_LABEL[x.st], n: x.n, color: STATUS_COLOR[x.st] }))} />
            </div>
            <div class="dz-panel">
              <div class="dz-panel-h">Odbijenice</div>
              <div class="dz-stats">
                <div class="dz-stat"><span class="dz-stat-l">ukupno</span><b>{rejList.length}</b></div>
                <div class="dz-stat"><span class="dz-stat-l">generičkih</span><b>{rejGeneric}</b></div>
                <div class="dz-stat"><span class="dz-stat-l">konkretnih</span><b>{rejList.length - rejGeneric}</b></div>
                <div class="dz-stat"><span class="dz-stat-l">bez tvog odgovora</span><b>{rejOpen}</b></div>
              </div>
            </div>
          </aside>
        </div>
        <details class="mt-add sx-more">
          <summary class="mt-add-s">Sve tabele: meseci, odbijenice, iskustvo sa intervjuima, izvori, grupe, ugovori</summary>
          <div class="panel">
            <div class="panel-head"><h3>Prijave po mesecima, {year}.</h3></div>
            <Stacked cols={months.map((m) => ({ label: MN[m.m], iv: m.iv, rej: m.rej, wait: m.wait, note: m.found ? `${m.found} pronađeno` : '' }))} />
          </div>
        {rejList.length > 0 && (
          <div class="panel flush table-wrap" style="margin-bottom:16px">
            <div class="panel-head" style="padding:16px 16px 0"><h3>Odbijenice: {rejList.length} · generičkih {rejGeneric} · bez odgovora {rejOpen}</h3></div>
            <table class="compact wide stats-t">
              <thead><tr><th>Firma</th><th>Primljeno</th><th>Faza</th><th>Vrsta</th><th>Odgovor</th></tr></thead>
              <tbody>
                {rejList.map((r) => (
                  <tr>
                    <td><a href={`/jobs/${r.job_id}#odbijenica`} class="job-title" data-pii>{r.company}</a><div class="job-co">{r.title}</div></td>
                    <td class="mono">{r.received_on ? fmtDate(r.received_on) : '—'}</td>
                    <td>{STAGE_LABEL[r.stage]}</td>
                    <td><span class={`rej-badge ${r.generic ? 'gen' : 'spec'}`}>{r.generic ? 'Generička' : 'Konkretna'}</span></td>
                    <td class={`rej-st rej-${r.reply_status}`}>{REPLY_STATUS_LABEL[r.reply_status]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {(exp ?? []).length > 0 && (
          <div class="panel flush table-wrap" style="margin-bottom:16px">
            <div class="panel-head" style="padding:16px 16px 0"><h3>Iskustvo sa intervjuima (tvoje ocene)</h3></div>
            <table class="compact wide stats-t">
              <thead><tr><th>Firma</th><th>Intervjua</th><th>Kako si se osećao</th><th>Ocena intervjuera</th><th>Radio bih kod njih</th><th>Red flags</th></tr></thead>
              <tbody>
                {(exp ?? []).map((e) => (
                  <tr>
                    <td class="job-title">{e.job_id ? <a href={`/jobs/${e.job_id}?tab=intervjui`} data-pii>{e.company}</a> : '—'}</td>
                    <td class="mono">{e.n}</td>
                    <td>{e.feeling ? FEELINGS[Math.round(e.feeling)] : '—'}</td>
                    <td class="mono"><b>{e.score ? e.score.toFixed(1) : '—'}</b> / 5</td>
                    <td class="mono">{e.yes ? 'da' : e.no ? 'ne' : '—'}</td>
                    <td>{e.flags ? <span class="flag">⚑ {e.flags}</span> : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div class="stack">
          <Breakdown title="Po izvoru (platforma / ATS)" rows={aggregate(jobs, platform)} />
          <Breakdown title="Po grupi uloga" rows={aggregate(jobs, group)} />
          <Breakdown title="Po tipu ugovora" rows={aggregate(jobs, contract)} />
        </div>
        </details>
      </div>
    </Layout>,
  );
});
