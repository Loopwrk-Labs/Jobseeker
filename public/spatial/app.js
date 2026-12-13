// Spatial Architecture: wires the local store, the 3D scene, the HUD, the Inspector, the local
// flow simulation and the one explicit LLM call (llm.js).
import { createStore } from './store.js';
import { createScene, GROUP_COLOR } from './scene.js';
import { selectiveContext, estimateTokens, runNode } from './llm.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const GROUP_NAME = { agent: 'agent', tool: 'alat', rules: 'pravila', data: 'podaci', external: 'spolja' };
const STATUS_NAME = { idle: 'miruje', queued: 'u redu', running: 'radi', done: 'gotovo', error: 'greška' };
const refText = (r) => r.kind === 'setting' ? `app_settings · ${r.key}` : r.kind === 'procedure' ? `Postupak · ${r.section}` : r.kind === 'agent' ? `agent_setup · ${r.which}` : r.kind === 'tool' ? `MCP · ${r.name}` : `D1 · ${r.name}`;

function webglOk() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } }

function main() {
  const graph = JSON.parse($('sp-graph').textContent);
  const store = createStore(graph);
  if (!webglOk()) { $('sp-fallback').hidden = false; return; }

  // ---------------- labels (HTML over the canvas: crisp text at any zoom) ----------------
  const labelBox = $('sp-labels');
  const nodeLabels = new Map(), edgeLabels = new Map();
  for (const n of graph.nodes) {
    const el = document.createElement('div'); el.className = 'sp-label';
    el.innerHTML = `<b>${esc(n.label)}</b><small>${esc(n.runtimeState.metric || GROUP_NAME[n.group])}</small>`;
    labelBox.appendChild(el); nodeLabels.set(n.id, el);
  }
  for (const e of graph.edges) {
    const el = document.createElement('div'); el.className = 'sp-elabel'; el.textContent = e.payloadType;
    labelBox.appendChild(el); edgeLabels.set(e.id, el);
  }
  const pt = { x: 0, y: 0, behind: false };
  function placeLabels() {
    const sel = store.state.selectedId;
    for (const [id, el] of nodeLabels) {
      const n = store.node(id);
      if (!store.visible(n) || !scene.screenOf(id, pt) || pt.behind) { el.style.display = 'none'; continue; }
      el.style.display = ''; el.style.left = pt.x + 'px'; el.style.top = pt.y + 'px';
      el.classList.toggle('dim', scene.nodeDim(id) < 0.5);
    }
    for (const [id, el] of edgeLabels) {
      const e = store.edge(id);
      const show = sel && (e.source === sel || e.target === sel) && store.visible(store.node(e.source)) && store.visible(store.node(e.target));
      if (!show || !scene.screenOfEdge(id, pt) || pt.behind) { el.style.display = 'none'; continue; }
      el.style.display = ''; el.style.left = pt.x + 'px'; el.style.top = pt.y + 'px';
    }
  }

  const scene = createScene($('sp-canvas'), store, {
    onPick: (id) => { if (id) { store.select(id); scene.focus(id); } else if (store.state.selectedId) { store.select(null); } },
    onFrame: placeLabels,
  });

  // ---------------- HUD: filters, search, simulate, reset ----------------
  const filters = $('sp-filters');
  filters.innerHTML = Object.keys(GROUP_NAME).map((g) => `<button type="button" class="sp-chip on" data-g="${g}"><i style="--c:${GROUP_COLOR[g]}"></i>${GROUP_NAME[g]}</button>`).join('');
  filters.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-g]'); if (!b) return;
    store.toggleGroup(b.dataset.g); b.classList.toggle('on', store.state.groups.has(b.dataset.g));
  });
  $('sp-search').addEventListener('input', (ev) => store.setSearch(ev.target.value));
  $('sp-search').addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter') return;
    const hit = graph.nodes.find((n) => store.visible(n) && store.matches(n) && store.state.search.trim());
    if (hit) { store.select(hit.id); scene.focus(hit.id); }
  });
  $('sp-reset').addEventListener('click', () => scene.home());
  $('sp-sim').addEventListener('click', () => simulate(null));
  $('sp-close').addEventListener('click', () => { store.select(null); scene.home(); });
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && document.activeElement?.tagName !== 'TEXTAREA') { store.select(null); scene.home(); } });

  // ---------------- Inspector ----------------
  const insp = $('sp-inspector');
  let tab = 'config';
  insp.querySelector('.sp-tabs').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tab]'); if (!b) return;
    tab = b.dataset.tab; renderInspector();
  });

  function renderInspector() {
    const n = store.node(store.state.selectedId);
    insp.hidden = !n; if (!n) return;
    insp.style.setProperty('--c', GROUP_COLOR[n.group]);
    $('sp-i-group').textContent = `${GROUP_NAME[n.group]} · ${n.id}`;
    $('sp-i-title').textContent = n.label;
    $('sp-i-role').textContent = n.role;
    insp.querySelectorAll('.sp-tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    insp.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== tab; });

    // Config: live state, definition sources, locally editable config.
    const st = n.runtimeState;
    $('sp-p-config').innerHTML = `
      <div class="sp-h">Stanje</div>
      <dl class="sp-kv">
        <dt>Status</dt><dd><span class="sp-status ${esc(st.status)}"><i></i>${esc(STATUS_NAME[st.status] || st.status)}</span></dd>
        ${st.metric ? `<dt>Sada</dt><dd>${esc(st.metric)}</dd>` : ''}
        ${st.lastRunAt ? `<dt>Poslednje</dt><dd>${esc(st.lastRunAt)} UTC</dd>` : ''}
        ${st.note ? `<dt>Napomena</dt><dd>${esc(st.note)}</dd>` : ''}
      </dl>
      <div class="sp-h">Definicija (sourceRef)</div>
      <div class="sp-refs">${n.sourceRef.map((r) => `<span class="sp-ref">${esc(refText(r))}</span>`).join('') || '<span class="sp-note">—</span>'}</div>
      <div class="sp-h">Konfiguracija · lokalno</div>
      ${Object.entries(n.config).map(([k, v]) => `<label class="sp-field"><span>${esc(k)}</span><input data-cfg="${esc(k)}" value="${esc(Array.isArray(v) ? v.join(', ') : v)}" /></label>`).join('') || '<p class="sp-note">Nema podešavanja.</p>'}
      <p class="sp-note">Izmene ovde su samo u ovom browseru (pregled i simulacija). Pravi agenti i dalje čitaju pravila iz aplikacije.</p>
      <button type="button" class="sp-btn sp-ghost" id="sp-reset-local">Vrati lokalne izmene</button>`;
    $('sp-p-config').querySelectorAll('[data-cfg]').forEach((inp) => inp.addEventListener('change', () => {
      const k = inp.dataset.cfg, old = n.config[k];
      store.setConfig(n.id, k, Array.isArray(old) ? inp.value.split(',').map((s) => s.trim()).filter(Boolean) : inp.value);
    }));
    $('sp-reset-local').addEventListener('click', () => store.resetOverrides());

    // Data Flow: incoming and outgoing edges with payload type, transform mode and last payload.
    const edgeHtml = (e, dir) => {
      const other = store.node(dir === 'in' ? e.source : e.target);
      return `<div class="sp-edge" data-goto="${esc(other?.id)}">
        <b>${dir === 'in' ? '← ' : '→ '}${esc(other?.label)}</b><span class="pt">${esc(e.payloadType)}</span>
        <p>${esc(e.transformMode)} · ${esc(e.lastPayloadSummary)}</p>
        <label class="sp-note" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" data-edge="${esc(e.id)}" ${e.active ? 'checked' : ''}/> aktivan tok</label>
      </div>`;
    };
    const ins = store.incoming(n.id), outs = store.outgoing(n.id);
    $('sp-p-flow').innerHTML = `
      <div class="sp-h">Ulazi (${ins.length})</div>${ins.map((e) => edgeHtml(e, 'in')).join('') || '<p class="sp-note">Nema ulaznih tokova.</p>'}
      <div class="sp-h" style="margin-top:14px">Izlazi (${outs.length})</div>${outs.map((e) => edgeHtml(e, 'out')).join('') || '<p class="sp-note">Nema izlaznih tokova.</p>'}
      <button type="button" class="sp-btn" id="sp-sim-here" style="margin-top:10px">▶ Simuliraj odavde</button>`;
    $('sp-p-flow').querySelectorAll('[data-edge]').forEach((cb) => cb.addEventListener('change', (ev) => { ev.stopPropagation(); store.setEdgeActive(cb.dataset.edge, cb.checked); }));
    $('sp-p-flow').querySelectorAll('[data-goto]').forEach((d) => d.addEventListener('click', (ev) => {
      if (ev.target.closest('label')) return;
      const id = d.dataset.goto; if (id) { store.select(id); scene.focus(id); }
    }));
    $('sp-sim-here').addEventListener('click', () => simulate(n.id));

    // Prompt / Run: the node's instructions (editable locally) and the selective LLM call.
    $('sp-p-run').innerHTML = `
      <label class="sp-field"><span>Instrukcije čvora</span><textarea id="sp-instr" rows="9">${esc(n.instructions)}</textarea></label>
      <label class="sp-field"><span>Zadatak za ovaj čvor</span><textarea id="sp-prompt" rows="3" style="min-height:70px" placeholder="npr. Napravi 8 upita za grupu Mid za Remotive"></textarea></label>
      <p class="sp-note" id="sp-est"></p>
      <button type="button" class="sp-btn" id="sp-run">Run · pošalji samo ovaj čvor</button>
      <div id="sp-out"></div>`;
    const instr = $('sp-instr'), prompt = $('sp-prompt');
    const updateEst = () => {
      const ctx = selectiveContext(store, n.id, prompt.value);
      $('sp-est').textContent = `Šalje se: instrukcije ovog čvora (${ctx.instructions.length} znakova) + ${ctx.inputs.length} ulazna toka. Oko ${estimateTokens(ctx)} tokena. Ostatak grafa se ne šalje.`;
    };
    instr.addEventListener('input', () => { store.setInstructions(n.id, instr.value); updateEst(); });
    prompt.addEventListener('input', updateEst); updateEst();
    $('sp-run').addEventListener('click', async () => {
      const ctx = selectiveContext(store, n.id, prompt.value);
      if (!ctx.prompt) { prompt.focus(); return; }
      const btn = $('sp-run'); btn.disabled = true; btn.textContent = 'Radi…';
      store.setRuntime(n.id, { status: 'running' }); scene.pulseNode(n.id, 1.4);
      try {
        const r = await runNode(ctx);
        store.addTokens((r.tokensIn || 0) + Math.ceil((r.output || '').length / 4));
        store.setRuntime(n.id, { status: 'done', note: `Run: ${r.model}` });
        $('sp-out').innerHTML = `<div class="sp-out">${esc(r.output || '(prazan odgovor)')}</div><p class="sp-note">${esc(r.model)} · ulaz ≈ ${r.tokensIn} tokena</p>`;
      } catch (e) {
        store.setRuntime(n.id, { status: 'error', note: e.message });
        $('sp-out').innerHTML = `<div class="sp-out" style="border-color:rgba(255,143,168,.4);color:#ffd0da">${esc(e.message)}</div>`;
      } finally { btn.disabled = false; btn.textContent = 'Run · pošalji samo ovaj čvor'; }
    });
  }

  // ---------------- local cascade simulation (no LLM) ----------------
  async function simulate(startId) {
    if (store.state.simulating) return;
    store.setSimulating(true); $('sp-sim').disabled = true;
    const active = graph.edges.filter((e) => e.active && store.visible(store.node(e.source)) && store.visible(store.node(e.target)));
    const starts = startId ? [startId] : graph.nodes.filter((n) => store.visible(n) && !active.some((e) => e.target === n.id)).map((n) => n.id);
    const seen = new Set(starts); let frontier = starts; const STEP = 900;
    const stamp = () => new Date().toLocaleTimeString('sr-RS', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
    while (frontier.length) {
      frontier.forEach((id) => { store.setRuntime(id, { status: 'running' }); scene.pulseNode(id, 1.2); });
      await new Promise((r) => setTimeout(r, STEP * 0.45));
      const next = [];
      for (const id of frontier) {
        store.setRuntime(id, { status: 'done' });
        for (const e of active.filter((x) => x.source === id)) {
          scene.burstEdge(e.id, STEP);
          store.setEdgeSummary(e.id, `sim ${stamp()}: ${e.payloadType} → ${store.node(e.target)?.label}`);
          if (!seen.has(e.target)) { seen.add(e.target); next.push(e.target); }
        }
      }
      await new Promise((r) => setTimeout(r, STEP));
      frontier = next;
    }
    setTimeout(() => { graph.nodes.forEach((n) => { if (n.runtimeState.status === 'done') n.runtimeState.status = 'idle'; }); store.setRuntime(graph.nodes[0].id, {}); }, 2500);
    store.setSimulating(false); $('sp-sim').disabled = false;
  }

  // ---------------- react to state ----------------
  store.subscribe((what) => {
    scene.applyState();
    if (what === 'select') { tab = tab || 'config'; renderInspector(); }
    if (what === 'tokens') $('sp-tok').textContent = `LLM tokeni u ovoj sesiji: ≈${store.state.tokensUsed}`;
    if ((what === 'runtime' || what === 'edge') && !insp.hidden && tab !== 'run') renderInspector();
  });
  scene.applyState();
}

main();
