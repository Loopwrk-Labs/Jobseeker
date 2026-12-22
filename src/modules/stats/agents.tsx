import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { getGroups } from '../../lib/groups';
import {
  AGENTS, AGENT_COLOR, AGENT_LABEL, PERIODS, PERIOD_LABEL, QRANGES,
  type AgentKey, type CheckAgg, type DayAgg, type Filters, type JobAgg, type PlatformRow, type RunAgg,
  buckets, byAgent, byPlatform, checksQuery, daysQuery, daysSince, filterQuery, jobsQuery, parseFilters, platformsQuery, removalCandidate, runsQuery, toggle,
} from '../../lib/agentStats';

type Vars = { user: SessionUser | null };
export const agentStatsRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const ALL_KEYS: AgentKey[] = [...AGENTS, 'unknown'];
const RESULT_LABEL: Record<string, string> = { ok: 'radi', empty: 'prazno', blocked: 'blokirano', error: 'greška', login: 'traži prijavu' };
const fmtNum = (n: number | null, d = 0) => (n == null ? '—' : n.toFixed(d));

function Dd({ label, children, wide }: { label: string; children: unknown; wide?: boolean }) {
  return (
    <details class={`dd jl-dd ap-dd${wide ? ' ap-wide' : ''}`}>
      <summary>{label}<span class="jl-car">▾</span></summary>
      <div class="dd-menu">{children}</div>
    </details>
  );
}

const Opt = ({ href, on, children }: { href: string; on: boolean; children: unknown }) => (
  <a href={href} class="dd-opt">{children}{on && <span class="jl-chk">✓</span>}</a>
);

/** Stacked horizontal bars: added jobs per platform, split by agent. */
function PlatformBars({ rows }: { rows: ReturnType<typeof byPlatform> }) {
  const max = Math.max(1, ...rows.map((r) => r.added));
  if (!rows.length) return <div class="faint ap-empty">Nema upisanih oglasa za izabrane filtere.</div>;
  return (
    <div class="ap-bars">
      {rows.map((r) => (
        <div class="ap-row" data-tip={`${r.name}: ${r.added} upisano, fit 7+: ${r.fit7}, prijavljeno ${r.applied}, intervju ${r.iv}`}>
          <span class="l">{r.id ? <a href={`/jobs?platform=${r.id}`}>{r.name}</a> : r.name}</span>
          <span class="bar">
            {ALL_KEYS.filter((a) => r.by[a]?.added).map((a) => (
              <i style={`width:${(r.by[a]!.added / max) * 100}%;background:${AGENT_COLOR[a]}`}></i>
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
          <polyline fill="none" stroke={AGENT_COLOR[a]} stroke-width="2" stroke-linejoin="round" points={data.map((b, i) => `${x(i).toFixed(1)},${y(b.v[a] ?? 0).toFixed(1)}`).join(' ')} />
          {data.map((b, i) => (b.v[a] ? <circle cx={x(i)} cy={y(b.v[a]!)} r="3" fill={AGENT_COLOR[a]}><title>{`${AGENT_LABEL[a]}, ${b.label}: ${b.v[a]}`}</title></circle> : null))}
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
  const [jobs, checks, days, runs, plats, groups] = await Promise.all([
    run<JobAgg>(jobsQuery(f, now)),
    run<CheckAgg>(checksQuery(f, now)),
    run<DayAgg>(daysQuery(f, now)),
    run<RunAgg>(runsQuery(f, now)),
    run<PlatformRow>(platformsQuery(f, now)),
    getGroups(db),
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
  const platLabel = f.platforms.length ? `Platforme · ${f.platforms.length}` : f.active ? 'Platforme · aktivne' : 'Platforme · sve';
  const agentLabel = f.agents.length ? `Agent · ${f.agents.map((a) => AGENT_LABEL[a]).join(', ')}` : 'Agent · svi';

  return c.html(
    <Layout title="Agenti i platforme" active="stats" user={user}>
      <Topbar crumb={<><a href="/profile">Ja</a> / <a href="/stats">Statistika</a> / <b>Agenti i platforme</b></>} />
      <div class="content dz mt">
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Statistika · Agenti i platforme</div>
            <h1>{tot.added} upisanih oglasa · {tot.fit7} sa fit 7+</h1>
            <p class="dz-lede">
              {PERIOD_LABEL[f.period]}{f.period === 'all' ? '' : ' unazad'}. {tot.queries ? `Agenti su poslali ${tot.queries} upita, to je ${(tot.added / tot.queries).toFixed(2)} upisanih oglasa po upitu.` : 'Broj upita se beleži od 22.12.2026.; za starije provere ga nema.'}
            </p>
          </div>
        </header>

        <div class="ap-filters">
          <Dd label={`Period · ${PERIOD_LABEL[f.period]}`}>
            {PERIODS.map((p) => <Opt href={link({ period: p })} on={f.period === p}>{PERIOD_LABEL[p]}</Opt>)}
          </Dd>
          <Dd label={agentLabel}>
            {ALL_KEYS.map((a) => (
              <Opt href={link({ agents: toggle(f.agents, a) })} on={f.agents.includes(a)}><span class="d" style={`--pc:${AGENT_COLOR[a]}`}></span>{AGENT_LABEL[a]}</Opt>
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
          <Dd label={`Upita po proveri · ${qLabel}`}>
            {QRANGES.map((r) => <Opt href={link({ q: r.id })} on={f.q === r.id}>{r.label}</Opt>)}
          </Dd>
          <Dd label={f.group ? `Grupa · ${f.group}` : 'Grupa · sve'}>
            <Opt href={link({ group: '' })} on={!f.group}>Sve grupe</Opt>
            {groups.map((g) => <Opt href={link({ group: g.name })} on={f.group === g.name}>{g.name}</Opt>)}
          </Dd>
          <Dd label={f.fit ? `Fit · ${f.fit}+` : 'Fit · svi'}>
            {[0, 5, 6, 7, 8].map((n) => <Opt href={link({ fit: n })} on={f.fit === n}>{n ? `${n}+` : 'Svi'}</Opt>)}
          </Dd>
          {filterQuery(f) && <a href="/stats/agents" class="ap-reset">Poništi filtere</a>}
        </div>
        {!!(f.q || f.group || f.fit) && (
          <p class="faint ap-note">
            {f.q ? 'Filter „upita po proveri“ važi za provere platformi (upiti, kandidati, blokade). ' : ''}
            {f.group || f.fit ? 'Grupa i fit važe za upisane oglase.' : ''}
          </p>
        )}

        <div class="ap-kpi">
          {perAgent.filter((s) => shownAgents.includes(s.agent)).map((s) => (
            <div class="ap-card" style={`--tc:${AGENT_COLOR[s.agent]}`}>
              <div class="ap-card-h"><i></i>{AGENT_LABEL[s.agent]}</div>
              <div class="ap-card-g">
                <span><b>{s.runs}</b>pokretanja</span>
                <span><b>{s.queries || '—'}</b>upita</span>
                <span><b>{s.found || '—'}</b>kandidata</span>
                <span><b>{s.added}</b>upisano</span>
                <span><b>{s.fit7}</b>fit 7+</span>
                <span><b>{fmtNum(s.fitAvg, 1)}</b>prosečan fit</span>
                <span><b>{s.platforms || '—'}</b>platformi</span>
                <span><b>{s.blocked || 0}</b>blokada</span>
              </div>
            </div>
          ))}
          {!shownAgents.length && <div class="faint ap-empty">Nema pokretanja ni oglasa za izabrane filtere.</div>}
        </div>

        <div class="sx-two">
          <div class="panel">
            <div class="panel-head">
              <h3>Upisani oglasi po platformi</h3>
              <span class="legend">{shownAgents.map((a) => <><i style={`background:${AGENT_COLOR[a]}`}></i>{AGENT_LABEL[a]} </>)}</span>
            </div>
            <PlatformBars rows={perPlatform.filter((r) => r.added > 0).slice(0, 20)} />
          </div>
          <div class="panel">
            <div class="panel-head"><h3>Upisani oglasi kroz vreme</h3><span class="legend">{f.period === '7' || f.period === '30' ? 'po danu' : 'po nedelji'}</span></div>
            <Trend data={trend} agents={shownAgents} />
          </div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3>Učinak po upitu</h3><span class="legend">upisanih oglasa na 10 upita</span></div>
          {yieldRows.length ? (
            <div class="ap-bars">
              {yieldRows.slice(0, 20).map((r) => (
                <div class="ap-row" data-tip={`${r.name}: ${r.added} upisano iz ${r.queries} upita (${r.found} kandidata, ${r.checks} provera)`}>
                  <span class="l">{r.name}</span>
                  <span class="bar"><i style={`width:${((r.perQuery ?? 0) / maxYield) * 100}%;background:var(--green)`}></i></span>
                  <b>{((r.perQuery ?? 0) * 10).toFixed(1)}</b>
                </div>
              ))}
            </div>
          ) : (
            <div class="faint ap-empty">{hasChecks ? 'Za izabrane filtere nema provera sa upisanim brojem upita.' : 'Još nema provera sa brojem upita. Agenti ga šalju od 22.12.2026; prvi podaci posle sledećeg pokretanja.'}</div>
          )}
        </div>

        <div class="panel flush table-wrap">
          <div class="panel-head" style="padding:16px 16px 0"><h3>Levak po platformi</h3></div>
          <table class="compact wide stats-t">
            <thead><tr><th>Platforma</th><th>Provera</th><th>Upita</th><th>Kandidata</th><th>Upisano</th><th>Fit 7+</th><th>Prijavljeno</th><th>Intervju</th><th>Upisano / 10 upita</th></tr></thead>
            <tbody>
              {perPlatform.filter((r) => r.added || r.checks).map((r) => (
                <tr>
                  <td class="job-title">{r.name}</td>
                  <td class="mono">{r.checks || '—'}</td>
                  <td class="mono">{r.qKnown ? r.queries : '—'}</td>
                  <td class="mono">{r.checks ? r.found : '—'}</td>
                  <td class="mono"><b>{r.added}</b></td>
                  <td class="mono">{r.fit7}</td>
                  <td class="mono">{r.applied}</td>
                  <td class="mono">{r.iv}</td>
                  <td class="mono">{r.perQuery == null ? '—' : (r.perQuery * 10).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div class="panel flush table-wrap">
          <div class="panel-head" style="padding:16px 16px 0">
            <h3>Zdravlje platformi</h3>
            <span class="legend">{candidates.length ? `${candidates.length} kandidat${candidates.length === 1 ? '' : 'a'} za izbacivanje` : 'nijedan kandidat za izbacivanje'}</span>
          </div>
          <table class="compact wide stats-t">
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
                      <td class="job-title">{p.name}{p.notes?.startsWith('SAMO MacBook') && <span class="ap-tag">samo MacBook</span>}{!p.in_search && <span class="ap-tag">van pretrage</span>}</td>
                      <td class={`ap-res ap-${p.last_result ?? 'none'}`}>{p.last_result ? RESULT_LABEL[p.last_result] ?? p.last_result : '—'}</td>
                      <td class="mono">{lc == null ? '—' : lc === 0 ? 'danas' : `pre ${lc} d`}</td>
                      <td class="mono">{p.checks || '—'}</td>
                      <td class="mono">{p.bad || '—'}</td>
                      <td class="mono">{lj == null ? 'nikad' : lj === 0 ? 'danas' : `pre ${lj} d`}</td>
                      <td>{cand && <span class="ap-flag" data-tip="Provera u poslednjih 14 dana, a nov oglas nije upisan 14+ dana">kandidat</span>}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <p class="faint ap-note">
          Agent za oglase pre 22.12.2026. je procenjen iz dnevnika pokretanja. Broj upita, kandidati i istorija provera beleže se tek od tada.
        </p>
      </div>
    </Layout>,
  );
});
