// Local state for Spatial Architecture: selection, focus, filters, search, local overrides and
// token accounting. Nothing here talks to an LLM; see llm.js for the one explicit call.

const OVERRIDES_KEY = 'sp-overrides-v1';

function loadOverrides() {
  try { return JSON.parse(localStorage.getItem(OVERRIDES_KEY) || '{}') || {}; } catch (e) { return {}; }
}

export function createStore(graph) {
  const overrides = loadOverrides(); // { nodes: {id: {config, instructions}}, edges: {id: {active}} }
  overrides.nodes ??= {}; overrides.edges ??= {};
  for (const n of graph.nodes) {
    const o = overrides.nodes[n.id];
    if (o?.config) n.config = { ...n.config, ...o.config };
    if (typeof o?.instructions === 'string') n.instructions = o.instructions;
  }
  for (const e of graph.edges) if (typeof overrides.edges[e.id]?.active === 'boolean') e.active = overrides.edges[e.id].active;

  const state = {
    graph,
    selectedId: null,
    hoverId: null,
    search: '',
    groups: new Set(['agent', 'tool', 'rules', 'data', 'external']),
    tokensUsed: 0,
    simulating: false,
  };
  const subs = new Set();
  const emit = (what) => subs.forEach((f) => f(what, state));

  const persist = () => { try { localStorage.setItem(OVERRIDES_KEY, JSON.stringify(overrides)); } catch (e) { /* storage blocked: keep in memory */ } };

  return {
    state,
    subscribe(f) { subs.add(f); return () => subs.delete(f); },
    node: (id) => graph.nodes.find((n) => n.id === id),
    edge: (id) => graph.edges.find((e) => e.id === id),
    incoming: (id) => graph.edges.filter((e) => e.target === id),
    outgoing: (id) => graph.edges.filter((e) => e.source === id),
    neighbours(id) {
      const s = new Set([id]);
      for (const e of graph.edges) { if (e.source === id) s.add(e.target); if (e.target === id) s.add(e.source); }
      return s;
    },
    visible(n) { return state.groups.has(n.group); },
    matches(n) {
      const q = state.search.trim().toLowerCase();
      if (!q) return true;
      const refs = n.sourceRef.map((r) => Object.values(r).join(' ')).join(' ');
      return `${n.label} ${n.role} ${n.group} ${refs}`.toLowerCase().includes(q);
    },
    select(id) { state.selectedId = id; emit('select'); },
    hover(id) { if (state.hoverId !== id) { state.hoverId = id; emit('hover'); } },
    setSearch(q) { state.search = q; emit('filter'); },
    toggleGroup(g) { state.groups.has(g) ? state.groups.delete(g) : state.groups.add(g); emit('filter'); },
    setConfig(id, key, value) {
      const n = this.node(id); if (!n) return;
      n.config[key] = value;
      (overrides.nodes[id] ??= {}).config = { ...(overrides.nodes[id].config || {}), [key]: value };
      persist(); emit('node');
    },
    setInstructions(id, text) {
      const n = this.node(id); if (!n) return;
      n.instructions = text; (overrides.nodes[id] ??= {}).instructions = text; persist();
    },
    setEdgeActive(id, active) {
      const e = this.edge(id); if (!e) return;
      e.active = active; overrides.edges[id] = { active }; persist(); emit('edge');
    },
    resetOverrides() { try { localStorage.removeItem(OVERRIDES_KEY); } catch (e) { /* ignore */ } location.reload(); },
    setRuntime(id, patch) { const n = this.node(id); if (!n) return; Object.assign(n.runtimeState, patch); emit('runtime'); },
    setEdgeSummary(id, text) { const e = this.edge(id); if (e) { e.lastPayloadSummary = text; emit('edge'); } },
    addTokens(n) { state.tokensUsed += n; emit('tokens'); },
    setSimulating(v) { state.simulating = v; emit('sim'); },
  };
}
