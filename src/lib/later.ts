/** Run work after the response; where there is no execution context (local tests), just let it run. */
export function later(c: { executionCtx: { waitUntil(p: Promise<unknown>): void } }, p: Promise<unknown>): void {
  const safe = p.catch(() => null);
  try { c.executionCtx.waitUntil(safe); } catch { /* no context: the promise still runs */ }
}
