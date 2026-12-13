/**
 * Kako radi → Spatial Architecture (owner only).
 *
 * 3D inspector of the agent graph. Rendering, camera, focus, search, filters, local config edits
 * and the flow simulation run 100% in the browser (public/spatial/app.js, Three.js from the CDN).
 * The only server call that spends LLM tokens is POST /how/spatial/run, made when the user clicks
 * „Run“ on one node, and it carries only that node's instructions and its incoming edges.
 */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { buildGraph } from './spatial-graph';
import type { RunRequest, RunResponse } from './spatial-types';

type Vars = { user: SessionUser | null };
export const spatialRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const isOwner = (u: SessionUser | null) => !!u && u.role === 'admin' && (u.db ?? 'DB') === 'DB';
const RUN_MODEL = '@cf/meta/llama-3.1-8b-instruct';

spatialRoutes.get('/how/spatial', async (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.redirect('/how');
  const graph = await buildGraph(c.env.DB);
  // Three.js r170 is self-hosted (public/vendor/three, MIT): no outside CDN at runtime.
  const importMap = { imports: { three: '/vendor/three/build/three.module.min.js', 'three/addons/': '/vendor/three/addons/' } };
  return c.html(
    <Layout title="Spatial Architecture" active="how" user={user}>
      <Topbar crumb={<><a href="/how">Kako radi</a> / <b>Spatial Architecture</b></>} />
      {raw('<!--noi18n-->')}
      <link rel="stylesheet" href="/spatial/spatial.css" />
      <div class="sp-root" id="sp-root">
        <canvas id="sp-canvas" aria-label="3D graf agenata"></canvas>
        <div class="sp-hud sp-top">
          <div class="sp-brand"><span class="sp-dot"></span>JOBSEEKER · NEURAL ARCHITECTURE</div>
          <input id="sp-search" class="sp-input" placeholder="Pretraga čvorova…" autocomplete="off" />
          <div class="sp-filters" id="sp-filters"></div>
          <button type="button" class="sp-btn" id="sp-sim" title="Lokalna simulacija toka, bez LLM poziva">▶ Simuliraj tok</button>
          <button type="button" class="sp-btn sp-ghost" id="sp-reset" title="Pogled na ceo graf">⤢</button>
        </div>
        <div class="sp-hud sp-legend">
          <span><i style="--c:#7cc4ff"></i>agent</span><span><i style="--c:#9df5c8"></i>alat</span><span><i style="--c:#c7a6ff"></i>pravila</span><span><i style="--c:#ffd27a"></i>podaci</span><span><i style="--c:#ff8fa8"></i>spolja</span>
          <span class="sp-tok" id="sp-tok">LLM tokeni u ovoj sesiji: 0</span>
        </div>
        <aside class="sp-hud sp-inspector" id="sp-inspector" hidden>
          <header>
            <div><div class="sp-kicker" id="sp-i-group"></div><h2 id="sp-i-title"></h2><p id="sp-i-role"></p></div>
            <button type="button" class="sp-x" id="sp-close" aria-label="Zatvori">×</button>
          </header>
          <nav class="sp-tabs" role="tablist">
            <button type="button" data-tab="config" class="on">Config</button>
            <button type="button" data-tab="flow">Data Flow</button>
            <button type="button" data-tab="run">Prompt / Run</button>
          </nav>
          <section data-pane="config" id="sp-p-config"></section>
          <section data-pane="flow" id="sp-p-flow" hidden></section>
          <section data-pane="run" id="sp-p-run" hidden></section>
        </aside>
        <div class="sp-labels" id="sp-labels"></div>
        <div class="sp-fallback" id="sp-fallback" hidden>WebGL nije dostupan u ovom browseru.</div>
      </div>
      <script type="application/json" id="sp-graph">{raw(JSON.stringify(graph).replace(/</g, '\\u003c'))}</script>
      <script type="importmap">{raw(JSON.stringify(importMap))}</script>
      <script type="module" src="/spatial/app.js"></script>
    </Layout>,
  );
});

/** Selective LLM call: one node's instructions + its incoming edge summaries. Never the whole graph. */
spatialRoutes.post('/how/spatial/run', async (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.json<RunResponse>({ ok: false, error: 'Samo za vlasnika.' }, 403);
  if (!c.env.AI) return c.json<RunResponse>({ ok: false, error: 'Workers AI nije dostupan.' }, 503);
  let b: RunRequest;
  try { b = await c.req.json<RunRequest>(); } catch { return c.json<RunResponse>({ ok: false, error: 'Neispravan zahtev.' }, 400); }
  const prompt = String(b.prompt ?? '').trim().slice(0, 1500);
  if (!prompt) return c.json<RunResponse>({ ok: false, error: 'Upiši zadatak za ovaj čvor.' }, 400);
  const instructions = String(b.instructions ?? '').slice(0, 6000);
  const inputs = (Array.isArray(b.inputs) ? b.inputs : []).slice(0, 8)
    .map((i) => `- od ${String(i.from).slice(0, 40)} (${String(i.payloadType).slice(0, 40)}): ${String(i.summary).slice(0, 300)}`).join('\n');
  const system = `Ti si čvor „${String(b.nodeId).slice(0, 40)}“ u Jobseeker sistemu agenata. Radi samo po svojim instrukcijama i ulazima ispod. Odgovaraj na srpskom, kratko i konkretno. Nikad ne šalji mejlove ni prijave; predlaži samo nacrte.\n\n## Instrukcije čvora\n${instructions || '(nema)'}\n\n## Ulazni tokovi\n${inputs || '(nema)'}`;
  try {
    const r = (await c.env.AI.run(RUN_MODEL as any, { messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], max_tokens: 700 } as any)) as { response?: string };
    return c.json<RunResponse>({ ok: true, output: r.response ?? '', tokensIn: Math.ceil((system.length + prompt.length) / 4), model: 'Llama 3.1 8B (Workers AI)' });
  } catch (e) {
    return c.json<RunResponse>({ ok: false, error: `LLM greška: ${(e as Error).message}`.slice(0, 300) }, 502);
  }
});
