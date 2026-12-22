/**
 * Kako radi → Spatial Architecture (samo vlasnik), 14.12.2026.
 *
 * 3D graf agenata iz repoa, u vizuelnom stilu projekta atharv1205/synapse (MIT): tamna pozadina,
 * mat sfere, linije sa prelazom boje u smeru veze, glatko fokusiranje kamere. Podaci su statični
 * (public/spatial/graph-data.json, pravi ih `npm run graph` iz koda), a jedino što dolazi iz baze su
 * brojevi uživo u bočnom panelu (GET /how/spatial/live). Prikaz: public/spatial/app.js.
 * Stari prikaz (bloom, GLSL jezgra, „Run“ preko Workers AI) je na grani spatial-v1.
 */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { getGroups } from '../../lib/groups';
import graph from '../../../public/spatial/graph-data.json';

type Vars = { user: SessionUser | null };
export const spatialRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const isOwner = (u: SessionUser | null) => !!u && u.role === 'admin' && (u.db ?? 'DB') === 'DB';

spatialRoutes.get('/how/spatial', (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.redirect('/how');
  // Three.js r170 je self-hosted (public/vendor/three, MIT): bez spoljnog CDN-a.
  const importMap = { imports: { three: '/vendor/three/build/three.module.min.js', 'three/addons/': '/vendor/three/addons/' } };
  return c.html(
    <Layout title="Spatial Architecture" active="how" user={user}>
      <Topbar crumb={<><a href="/how">Kako radi</a> / <b>Spatial Architecture</b></>} />
      {raw('<!--noi18n-->')}
      <link rel="stylesheet" href="/spatial/spatial.css" />
      <div class="ag-root" id="ag-root">
        <canvas id="ag-canvas" role="img" aria-label="Dijagram arhitekture: agenti, alati, pravila i podaci Jobseeker-a"></canvas>
        <div class="ag-labels" id="ag-labels" aria-hidden="true"></div>
        <div class="ag-hud ag-top">
          <div class="ag-brand"><b>Jobseeker</b><span>arhitektura agenata</span></div>
          <div class="ag-search">
            <input id="ag-q" placeholder="Pretraga po imenu…  (/)" autocomplete="off" spellcheck={false} />
            <ul id="ag-res" hidden></ul>
          </div>
          <details class="ag-filter" id="ag-filter">
            <summary>Tip ▾</summary>
            <div id="ag-types"></div>
          </details>
          <button type="button" class="ag-btn" id="ag-view" title="Nagnut pogled (3D)">3D</button>
          <button type="button" class="ag-btn" id="ag-reset" title="Ceo graf">⤢</button>
        </div>
        <div class="ag-hud ag-legend" id="ag-legend"></div>
        <aside class="ag-hud ag-panel" id="ag-panel" hidden aria-live="polite"></aside>
        <div class="ag-fallback" id="ag-fallback" hidden>WebGL nije dostupan u ovom browseru.</div>
      </div>
      <script type="importmap">{raw(JSON.stringify(importMap))}</script>
      <script type="module" src="/spatial/app.js"></script>
    </Layout>,
  );
});

type Live = Record<string, [string, string][]>;

/** Brojevi uživo za bočni panel (samo čitanje, samo vlasnikova baza). */
spatialRoutes.get('/how/spatial/live', async (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.json({}, 403);
  const db = c.env.DB;
  const out: Live = {};
  const add = (id: string, k: string, v: string | number | null | undefined) => { if (v == null || v === '') return; (out[id] ??= []).push([k, String(v)]); };

  // Tabele iz grafa (ime proveravamo pre nego što uđe u SQL).
  const tables = (graph as { nodes: { id: string; type: string; name: string }[] }).nodes.filter((n) => n.type === 'data' && /^[a-z_]+$/.test(n.name)).map((n) => n.name);
  const counts = await db.batch(tables.map((t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`))).catch(() => []);
  tables.forEach((t, i) => add(`data:${t}`, 'Redova', (counts[i]?.results?.[0] as { n?: number } | undefined)?.n ?? null));

  const q1 = <T,>(sql: string) => db.prepare(sql).first<T>().catch(() => null);
  const [cloud, mali, mac, st, jobs, an, plat, groups, lastCall] = await Promise.all([
    q1<{ started_at: string; added: number }>("SELECT started_at, added FROM agent_runs WHERE summary LIKE '[CLOUD]%' ORDER BY id DESC LIMIT 1"),
    q1<{ started_at: string; updated: number }>("SELECT started_at, updated FROM agent_runs WHERE summary LIKE '%Gmail provera%' ORDER BY id DESC LIMIT 1"),
    q1<{ started_at: string; added: number }>("SELECT started_at, added FROM agent_runs WHERE COALESCE(summary,'') NOT LIKE '[CLOUD]%' AND COALESCE(summary,'') NOT LIKE '%Gmail provera%' ORDER BY id DESC LIMIT 1"),
    db.prepare("SELECT key, updated_at FROM app_settings WHERE key IN ('criteria','procedure','profile','profile_facts','lessons')").all<{ key: string; updated_at: string }>().catch(() => ({ results: [] as { key: string; updated_at: string }[] })),
    db.prepare('SELECT status, COUNT(*) AS n FROM jobs GROUP BY status').all<{ status: string; n: number }>().catch(() => ({ results: [] as { status: string; n: number }[] })),
    q1<{ n: number; risk: number }>("SELECT COUNT(*) AS n, SUM(ko_state = 'risk') AS risk FROM job_analysis"),
    q1<{ n: number; fresh: number }>("SELECT COUNT(*) AS n, SUM(CASE WHEN last_checked_at > datetime('now','-2 days') THEN 1 ELSE 0 END) AS fresh FROM platforms WHERE in_search = 1"),
    getGroups(db).catch(() => []),
    q1<{ value: string }>("SELECT value FROM app_settings WHERE key = 'ai_last_call'"),
  ]);
  if (cloud) add('orchestrator:veliki-cloud', 'Poslednje pokretanje', `${cloud.started_at} · +${cloud.added ?? 0} oglasa`);
  if (mac) add('orchestrator:veliki-macbook', 'Poslednje pokretanje', `${mac.started_at} · +${mac.added ?? 0} oglasa`);
  if (mali) add('orchestrator:mali', 'Poslednje pokretanje', `${mali.started_at} · ${mali.updated ?? 0} izmena`);
  add('orchestrator:tester-ai', 'Poslednji MCP poziv (OAuth)', lastCall?.value ?? null);
  for (const r of st.results ?? []) add(`config:${r.key}`, 'Izmenjeno', r.updated_at);
  add('config:groups', 'Grupa', groups.length);
  const by = new Map((jobs.results ?? []).map((r) => [r.status, r.n]));
  add('tool:add_job', 'Za pregled / spremno', `${by.get('review') ?? 0} / ${by.get('ready') ?? 0}`);
  add('tool:record_email', 'Poslato / intervju', `${by.get('applied') ?? 0} / ${by.get('interview') ?? 0}`);
  if (an) add('tool:analyze_job', 'Analiziranih oglasa', `${an.n ?? 0}${an.risk ? ` · ${an.risk} sa knockout rizikom` : ''}`);
  if (plat) add('tool:platform_checked', 'Provereno u 2 dana', `${plat.fresh ?? 0} od ${plat.n ?? 0} platformi`);
  return c.json(out);
});
