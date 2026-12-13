// The ONLY place that spends LLM tokens, and only when the user clicks „Run“ on one node.
// It sends that node's instructions and the summaries of its active incoming edges — never the graph.

/** Exactly what would be sent, so the Inspector can show it (and its size) before running. */
export function selectiveContext(store, nodeId, prompt) {
  const n = store.node(nodeId);
  const inputs = store.incoming(nodeId).filter((e) => e.active).map((e) => ({
    edgeId: e.id, from: store.node(e.source)?.label ?? e.source, payloadType: e.payloadType, summary: e.lastPayloadSummary,
  }));
  return { nodeId, prompt: prompt.trim(), instructions: n?.instructions ?? '', inputs };
}

/** Rough token estimate (≈4 characters per token), shown before the call. */
export function estimateTokens(ctx) {
  const chars = ctx.prompt.length + ctx.instructions.length + ctx.inputs.reduce((a, i) => a + i.summary.length + i.from.length + i.payloadType.length + 20, 0) + 300;
  return Math.ceil(chars / 4);
}

export async function runNode(ctx) {
  const r = await fetch('/how/spatial/run', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(ctx),
  });
  let j = null;
  try { j = await r.json(); } catch (e) { /* non-JSON */ }
  if (!r.ok || !j?.ok) throw new Error(j?.error || `HTTP ${r.status}`);
  return j;
}
