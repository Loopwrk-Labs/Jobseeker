/**
 * Kako radi → Spatial Architecture (samo vlasnik), 24.12.2026.
 *
 * Funkcije aplikacije gore (9 koraka i „Svuda“), ispod njih slojevi koji ih pokreću: ko radi, MCP alati,
 * pravila, podaci i spoljni servisi. Čvorovi i veze su statični (public/spatial/graph-data.json, pravi ih
 * `npm run graph` iz koda), funkcije i nazivi su u public/spatial/features.json, a iz baze dolaze samo
 * brojevi uživo (GET /how/spatial/live). Prikaz: public/spatial/app.js (2D canvas, bez biblioteka).
 */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { getGroups } from '../../lib/groups';
import { fmtDateTime } from '../../lib/format';
import graph from '../../../public/spatial/graph-data.json';

type Vars = { user: SessionUser | null };
export const spatialRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const isOwner = (u: SessionUser | null) => !!u && u.role === 'admin' && (u.db ?? 'DB') === 'DB';

spatialRoutes.get('/how/spatial', (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.redirect('/how');
  return c.html(
    <Layout title="Spatial Architecture" active="how" user={user}>
      <Topbar crumb={<><a href="/how">Kako radi</a> / <b>Spatial Architecture</b></>} />
      {raw('<!--noi18n-->')}
      <link rel="stylesheet" href="/spatial/spatial.css" />
      <div class="arch" id="arch">
        <header class="arch-head">
          <div class="arch-story" aria-live="polite">
            <div class="dz-date" id="arch-k">Spatial Architecture</div>
            <h1 id="arch-t">Jobseeker</h1>
            <p id="arch-d"></p>
            <div class="arch-who" id="arch-w"></div>
          </div>
          <div class="arch-ctrl">
            <button type="button" class="btn btn-line btn-sm" id="arch-all" aria-pressed="false">Ceo sistem</button>
            <button type="button" class="btn btn-line btn-sm" id="arch-reset">Vrati pogled</button>
          </div>
        </header>
        <div class="panel flush arch-stage">
          <span class="corner tl"></span><span class="corner tr"></span><span class="corner bl"></span><span class="corner br"></span>
          <div class="arch-scroll" id="arch-stage">
            <canvas id="arch-c" tabindex={0} role="img" aria-label="Slojevi Jobseeker-a: funkcije, agenti, alati, pravila, podaci i spoljni servisi"></canvas>
            <p class="arch-fail" id="arch-fail" hidden>Mapa nije učitana. Osveži stranu.</p>
          </div>
        </div>
        <nav class="arch-rail" id="arch-rail" aria-label="Koraci">
          <button type="button" class="btn btn-line btn-sm arch-play" id="arch-play" aria-label="Pauziraj obilazak"></button>
        </nav>
      </div>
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
  if (cloud) add('orchestrator:veliki-cloud', 'Poslednje pokretanje', `${fmtDateTime(cloud.started_at)} · +${cloud.added ?? 0} oglasa`);
  if (mac) add('orchestrator:veliki-macbook', 'Poslednje pokretanje', `${fmtDateTime(mac.started_at)} · +${mac.added ?? 0} oglasa`);
  if (mali) add('orchestrator:mali', 'Poslednje pokretanje', `${fmtDateTime(mali.started_at)} · ${mali.updated ?? 0} izmena`);
  add('orchestrator:tester-ai', 'Poslednji MCP poziv (OAuth)', lastCall?.value ? fmtDateTime(lastCall.value) : null);
  for (const r of st.results ?? []) add(`config:${r.key}`, 'Izmenjeno', fmtDateTime(r.updated_at));
  add('config:groups', 'Grupa', groups.length);
  const by = new Map((jobs.results ?? []).map((r) => [r.status, r.n]));
  add('tool:add_job', 'Za pregled / spremno', `${by.get('review') ?? 0} / ${by.get('ready') ?? 0}`);
  add('tool:record_email', 'Poslato / intervju', `${by.get('applied') ?? 0} / ${by.get('interview') ?? 0}`);
  if (an) add('tool:analyze_job', 'Analiziranih oglasa', `${an.n ?? 0}${an.risk ? ` · ${an.risk} sa knockout rizikom` : ''}`);
  if (plat) add('tool:platform_checked', 'Provereno u 2 dana', `${plat.fresh ?? 0} od ${plat.n ?? 0} platformi`);
  return c.json(out);
});
