import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { findGroup, getGroups, groupJobIds } from '../../lib/groups';
import { Icon } from '../../views/icon';
import {
  AGENTS, AGENT_LABEL, PERIODS, PERIOD_LABEL, QRANGES,
  type AgentKey, type CheckAgg, type DayAgg, type Filters, type JobAgg, type PlatformRow, type RunAgg,
  buckets, byAgent, byPlatform, checksQuery, daysQuery, daysSince, filterQuery, jobsQuery, parseFilters, platformsQuery, removalCandidate, runsQuery, toggle,
} from '../../lib/agentStats';

type Vars = { user: SessionUser | null };
export const agentStatsRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const ALL_KEYS: AgentKey[] = [...AGENTS, 'unknown'];
/** Agenti se razlikuju po tonu i šari, bez boja: klasa za stubiće i crta za grafikon. */
const LINE: Record<AgentKey, [stroke: string, dash?: string]> = { cloud: ['var(--ink)'], macbook: ['var(--t2)'], mali: ['var(--ink)', '2 6'], other: ['var(--t2)', '2 6'], unknown: ['var(--t1)'] };
const RESULT_LABEL: Record<string, string> = { ok: 'radi', empty: 'prazno', blocked: 'blokirano', error: 'greška', login: 'traži prijavu' };
const fmtNum = (n: number | null, d = 0) => (n == null ? '—' : n.toFixed(d));

function Dd({ label, children, wide }: { label: string; children: unknown; wide?: boolean }) {
  return (
    <details class={`dd${wide ? ' ap-wide' : ''}`}>
      <summary class="btn btn-sm">{label}<Icon n="dole" /></summary>
      <div class="dd-menu">{children}</div>
    </details>
  );
}

const Opt = ({ href, on, children }: { href: string; on: boolean; children: unknown }) => (
  <a href={href} class="dd-opt">{children}{on && <span class="dd-ok"><Icon n="ok" /></span>}</a>
);

/** Stacked horizontal bars: added jobs per platform, split by agent. */
function PlatformBars({ rows }: { rows: ReturnType<typeof byPlatform> }) {
  const max = Math.max(1, ...rows.map((r) => r.added));
  if (!rows.length) return <div class="faint ap-empty">Nema upisanih oglasa za izabrane filtere.</div>;
  return (
    <div class="ap-bars">
      {rows.map((r) => (
        <div class="ap-row" data-tip={`${r.name}: ${r.added} upisano, ocena 7+: ${r.fit7}, prijavljeno ${r.applied}, intervju ${r.iv}`}>
          <span class="l">{r.id ? <a href={`/jobs?platform=${r.id}`}>{r.name}</a> : r.name}</span>
          <span class="bar">
            {ALL_KEYS.filter((a) => r.by[a]?.added).map((a) => (
              <i class={`ag-${a}`} style={`width:${(r.by[a]!.added / max) * 100}%`}></i>
            ))}
          </span>
          <b>{r.added}</b>
        </div>
      ))}
    </div>
  );
}

/** Line chart: added jobs per bucket, one line per agent. */
function Trend({ data, agents }: { data: ReturnType<typeof buckets>; agents: AgentKey[] }) {
  const W = 640, H = 200, P = 26;
  const max = Math.max(1, ...data.flatMap((b) => agents.map((a) => b.v[a] ?? 0)));
  const n = Math.max(1, data.length - 1);
  const x = (i: number) => P + (i / n) * (W - 2 * P);
  const y = (v: number) => H - P - (v / max) * (H - 2 * P);
  const step = Math.max(1, Math.ceil(data.length / 10));
  if (!data.length) return <div class="faint ap-empty">Nema podataka.</div>;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} class="ap-trend" role="img" aria-label="Upisani oglasi kroz vreme po agentu">
      {[0, 0.5, 1].map((t) => (
        <g>
          <line x1={P} x2={W - P} y1={y(max * t)} y2={y(max * t)} class="ap-grid" />
          <text x={P - 6} y={y(max * t) + 3} text-anchor="end" class="ap-ax">{Math.round(max * t)}</text>
        </g>
      ))}
      {data.map((b, i) => (i % step === 0 || i === data.length - 1) && <text x={x(i)} y={H - 6} text-anchor="middle" class="ap-ax">{b.label}</text>)}
      {agents.map((a) => (
        <g>
          <polyline fill="none" stroke={LINE[a][0]} stroke-dasharray={LINE[a][1]} stroke-width="3" stroke-linejoin="round" stroke-linecap="round" points={data.map((b, i) => `${x(i).toFixed(1)},${y(b.v[a] ?? 0).toFixed(1)}`).join(' ')} />
          {data.map((b, i) => (b.v[a] ? <circle cx={x(i)} cy={y(b.v[a]!)} r="4" fill={LINE[a][0]}><title>{`${AGENT_LABEL[a]}, ${b.label}: ${b.v[a]}`}</title></circle> : null))}
        </g>
      ))}
    </svg>
  );
}

agentStatsRoutes.get('/stats/agents', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const f: Filters = parseFilters((k) => c.req.query(k), (k) => c.req.queries(k) ?? []);
  const now = new Date();
  const run = <T,>(q: { sql: string; binds: unknown[] }) => db.prepare(q.sql).bind(...q.binds).all<T>().then((r) => r.results ?? []);
  const groups = await getGroups(db);
  const sel = f.group ? findGroup(groups, f.group) : null;
  const inGroup = sel ? await groupJobIds(db, groups, sel.id) : [];
  const [jobs, checks, days, runs, plats] = await Promise.all([
    run<JobAgg>(jobsQuery(f, now, inGroup)),
    run<CheckAgg>(checksQuery(f, now)),
    run<DayAgg>(daysQuery(f, now, inGroup)),
    run<RunAgg>(runsQuery(f, now)),
    run<PlatformRow>(platformsQuery(f, now)),
  ]);
  const names = new Map(plats.map((p) => [p.id, p.name]));
  const perPlatform = byPlatform(jobs, checks, names);
  const perAgent = byAgent(jobs, checks, runs);
  const shownAgents = (f.agents.length ? f.agents : ALL_KEYS).filter((a) => perAgent.some((s) => s.agent === a && (s.added || s.checks || s.runs)));
  const trend = buckets(f, days, now);
  const yieldRows = perPlatform.filter((p) => p.queries > 0).sort((a, b) => (b.perQuery ?? 0) - (a.perQuery ?? 0));
  const maxYield = Math.max(0.0001, ...yieldRows.map((r) => r.perQuery ?? 0));
  const hasChecks = checks.length > 0;
  const tot = perAgent.reduce((a, s) => ({ added: a.added + s.added, fit7: a.fit7 + s.fit7, queries: a.queries + s.queries }), { added: 0, fit7: 0, queries: 0 });
  const health = plats.filter((p) => (f.active ? p.in_search : true) && (!f.platforms.length || f.platforms.includes(p.id)));
  const candidates = health.filter((p) => removalCandidate(p, now));
  const link = (over: Partial<Filters>) => `/stats/agents${filterQuery(f, over)}`;
  const qLabel = QRANGES.find((r) => r.id === f.q)?.label ?? 'Svi';
  const platLabel = f.platforms.length ? `Platforme: ${f.platforms.length}` : f.active ? 'Platforme: aktivne' : 'Platforme: sve';
  const agentLabel = f.agents.length ? `Agent: ${f.agents.map((a) => AGENT_LABEL[a]).join(', ')}` : 'Agent: svi';

  return c.html(
    <Layout title="Agenti i platforme" active="stats" user={user}>
      <Topbar crumb={<><a href="/stats">Statistika</a> / <b>Agenti i platforme</b></>} />
      <div class="content">
        <div class="page-head"><div>
          <h1>Agenti i platforme</h1>
          <p class="sub">{PERIOD_LABEL[f.period]}{f.period === 'all' ? '' : ' unazad'}. {tot.queries ? `Agenti su poslali ${tot.queries} upita, to je ${(tot.added / tot.queries).toFixed(2).replace('.', ',')} upisanih oglasa po upitu.` : 'Broj upita se beleži od 22.12.2026; za starije provere ga nema.'}</p>
        </div></div>

        <div class="ap-filters">
          <Dd label={`Period: ${PERIOD_LABEL[f.period]}`}>
            {PERIODS.map((p) => <Opt href={link({ period: p })} on={f.period === p}>{PERIOD_LABEL[p]}</Opt>)}
          </Dd>
          <Dd label={agentLabel}>
            {ALL_KEYS.map((a) => (
              <Opt href={link({ agents: toggle(f.agents, a) })} on={f.agents.includes(a)}><i class={`sw ag-${a}`}></i>{AGENT_LABEL[a]}</Opt>
            ))}
            {f.agents.length > 0 && <a href={link({ agents: [] })} class="dd-opt faint">Svi agenti</a>}
          </Dd>
          <Dd label={platLabel} wide>
            <Opt href={link({ platforms: [], active: false })} on={!f.platforms.length && !f.active}>Sve platforme</Opt>
            <Opt href={link({ platforms: [], active: true })} on={!f.platforms.length && f.active}>Samo aktivne (u pretrazi)</Opt>
            <div class="ap-dd-sep"></div>
            <div class="ap-dd-list">
              {plats.map((p) => (
                <Opt href={link({ platforms: toggle(f.platforms, p.id) })} on={f.platforms.includes(p.id)}>
                  <span class={p.in_search ? '' : 'faint'}>{p.name}</span>
                </Opt>
              ))}
            </div>
          </Dd>
          <Dd label={`Upita po proveri: ${qLabel}`}>
            {QRANGES.map((r) => <Opt href={link({ q: r.id })} on={f.q === r.id}>{r.label}</Opt>)}
          </Dd>
          <Dd label={f.group ? `Grupa: ${f.group}` : 'Grupa: sve'}>
            <Opt href={link({ group: '' })} on={!f.group}>Sve grupe</Opt>
            {groups.map((g) => <Opt href={link({ group: g.name })} on={f.group === g.name}>{g.name}</Opt>)}
          </Dd>
          <Dd label={f.fit ? `Ocena: ${f.fit}+` : 'Ocena: sve'}>
            {[0, 5, 6, 7, 8].map((n) => <Opt href={link({ fit: n })} on={f.fit === n}>{n ? `${n} i više` : 'Sve ocene'}</Opt>)}
          </Dd>
          {filterQuery(f) && <a href="/stats/agents" class="more">Poništi filtere</a>}
        </div>
        {!!(f.q || f.group || f.fit) && (
          <p class="faint ap-note">
            {f.q ? 'Filter „upita po proveri“ važi za provere platformi (upiti, kandidati, blokade). ' : ''}
            {f.group || f.fit ? 'Grupa i ocena važe za upisane oglase.' : ''}
          </p>
        )}

        <div class="g12">
          <section class="tus s12 ap-tot">
            <div><b class="big">{tot.added}</b><p>upisanih oglasa, od toga {tot.fit7} sa ocenom 7 i više</p></div>
            {shownAgents.length > 0 && (
              <div class="table-wrap">
                <table class="tb">
                  <thead><tr><th>Agent</th><th>Pokretanja</th><th>Upita</th><th>Kandidata</th><th>Upisano</th><th>Ocena 7+</th><th>Prosek</th><th>Blokada</th></tr></thead>
                  <tbody>
                    {perAgent.filter((s) => shownAgents.includes(s.agent)).map((s) => <tr><th scope="row"><i class={`sw ag-${s.agent}`}></i>{AGENT_LABEL[s.agent]}</th><td>{s.runs}</td><td>{s.queries || '—'}</td><td>{s.found || '—'}</td><td>{s.added}</td><td>{s.fit7}</td><td>{fmtNum(s.fitAvg, 1).replace('.', ',')}</td><td>{s.blocked || 0}</td></tr>)}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section class="panel s5">
            <div class="ch"><h2>Upisani oglasi po platformi</h2></div>
            <PlatformBars rows={perPlatform.filter((r) => r.added > 0).slice(0, 20)} />
          </section>
          <section class="panel s7">
            <div class="ch"><h2>Kroz vreme, {f.period === '7' || f.period === '30' ? 'po danu' : 'po nedelji'}</h2></div>
            <Trend data={trend} agents={shownAgents} />
            <div class="leg">{shownAgents.map((a) => <span><svg viewBox="0 0 28 6" width="28" height="6" aria-hidden="true"><line x1="2" x2="26" y1="3" y2="3" stroke={LINE[a][0]} stroke-dasharray={LINE[a][1]} stroke-width="3" stroke-linecap="round" /></svg>{AGENT_LABEL[a]}</span>)}</div>
            <div class="ch ap-yh"><h2>Upisanih oglasa na 10 upita</h2></div>
          {yieldRows.length ? (
            <div class="ap-bars">
              {yieldRows.slice(0, 20).map((r) => (
                <div class="ap-row" data-tip={`${r.name}: ${r.added} upisano iz ${r.queries} upita (${r.found} kandidata, ${r.checks} provera)`}>
                  <span class="l">{r.name}</span>
                  <span class="bar"><i style={`width:${((r.perQuery ?? 0) / maxYield) * 100}%`} class="ag-cloud"></i></span>
                  <b>{((r.perQuery ?? 0) * 10).toFixed(1).replace('.', ',')}</b>
                </div>
              ))}
            </div>
          ) : (
            <div class="faint ap-empty">{hasChecks ? 'Za izabrane filtere nema provera sa upisanim brojem upita.' : 'Još nema provera sa brojem upita. Agenti ga šalju od 22.12.2026; prvi podaci posle sledećeg pokretanja.'}</div>
          )}
          </section>
        </div>

        <section class="panel">
          <div class="ch"><h2>Od provere do intervjua, po platformi</h2></div>
          <div class="table-wrap"><table class="tb">
            <thead><tr><th>Platforma</th><th>Provera</th><th>Upita</th><th>Kandidata</th><th>Upisano</th><th>Ocena 7+</th><th>Prijavljeno</th><th>Intervju</th><th>Upisano / 10 upita</th></tr></thead>
            <tbody>
              {perPlatform.filter((r) => r.added || r.checks).map((r) => (
                <tr>
                  <td class="nm">{r.name}</td>
                  <td>{r.checks || '—'}</td>
                  <td>{r.qKnown ? r.queries : '—'}</td>
                  <td>{r.checks ? r.found : '—'}</td>
                  <td><b>{r.added}</b></td>
                  <td>{r.fit7}</td>
                  <td>{r.applied}</td>
                  <td>{r.iv}</td>
                  <td>{r.perQuery == null ? '—' : (r.perQuery * 10).toFixed(1).replace('.', ',')}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>

        <section class="panel">
          <div class="ch">
            <h2>Zdravlje platformi</h2>
            <span class="faint">{candidates.length ? `${candidates.length} kandidat${candidates.length === 1 ? '' : 'a'} za izbacivanje` : 'nijedan kandidat za izbacivanje'}</span>
          </div>
          <div class="table-wrap"><table class="tb">
            <thead><tr><th>Platforma</th><th>Poslednji rezultat</th><th>Provereno</th><th>Provera u periodu</th><th>Blokada u periodu</th><th>Poslednji nov oglas</th><th></th></tr></thead>
            <tbody>
              {health
                .slice()
                .sort((a, b) => Number(removalCandidate(b, now)) - Number(removalCandidate(a, now)) || b.in_search - a.in_search || a.name.localeCompare(b.name))
                .map((p) => {
                  const lj = daysSince(p.last_job, now);
                  const lc = daysSince(p.last_checked_at, now);
                  const cand = removalCandidate(p, now);
                  return (
                    <tr class={cand ? 'ap-cand' : ''}>
                      <td class="nm">{p.name}{p.notes?.startsWith('SAMO MacBook') && <span class="ap-tag">samo MacBook</span>}{!p.in_search && <span class="ap-tag">van pretrage</span>}</td>
                      <td class={`ap-res ap-${p.last_result ?? 'none'}`}>{p.last_result ? RESULT_LABEL[p.last_result] ?? p.last_result : '—'}</td>
                      <td>{lc == null ? '—' : lc === 0 ? 'danas' : `pre ${lc} d`}</td>
                      <td>{p.checks || '—'}</td>
                      <td>{p.bad || '—'}</td>
                      <td>{lj == null ? 'nikad' : lj === 0 ? 'danas' : `pre ${lj} d`}</td>
                      <td>{cand && <span class="ap-flag" data-tip="Provera u poslednjih 14 dana, a nov oglas nije upisan 14+ dana">kandidat</span>}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table></div>
        </section>
        <p class="faint ap-note">
          Agent za oglase pre 22.12.2026. je procenjen iz dnevnika pokretanja. Broj upita, kandidati i istorija provera beleže se tek od tada.
        </p>
      </div>
    </Layout>,
  );
});
