// Privacy blur audit: opens every page with the blur on and lists text that is still readable.
// Usage (local QA only): wrangler d1 execute jobseeker-db --local -c wrangler.qa.toml --file scripts/blur-seed.sql
//   then wrangler dev -c wrangler.qa.toml --port 8799, then: node scripts/blur-audit.mjs  (needs playwright-core + Chrome)
import { chromium } from 'playwright-core';
const BASE = process.env.BASE || 'http://localhost:8799';
const CHROME = process.env.CHROME || '/usr/bin/google-chrome';
const pages = ['/','/jobs','/jobs?view=list','/jobs/950','/jobs/950/prepiska','/jobs/950/cv','/jobs/951','/jobs/952','/jobs/953','/jobs/954','/excluded','/excluded/reasons','/calendar','/contacts','/contacts/1','/tests','/stats','/agent','/agent/log','/ml','/platforms','/materials','/profile','/search','/settings','/veze','/calculator','/users','/how','/procedure'];
const b = await chromium.launch({ executablePath: CHROME });
const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 } });
await ctx.addCookies([{ name: 'js_session', value: 'qa-sess', url: BASE }]);
await ctx.addInitScript(() => { try { localStorage.setItem('js-private','1'); } catch(e){} });
const p = await ctx.newPage();
const out = {};
for (const u of pages) {
  try { await p.goto(BASE+u, { waitUntil: 'networkidle', timeout: 20000 }); } catch(e) { out[u]=['LOAD FAIL']; continue; }
  await p.waitForTimeout(500);
  // open collapsed details so hidden content counts too
  await p.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
  const leaks = await p.evaluate(() => {
    const rx = /zq[a-z]+|4[.,]?321|5[.,]?321/i;
    const res = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const blurred = (el) => { for (let e = el; e; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.filter.includes('blur') || cs.display === 'none' || cs.visibility === 'hidden') return true; } return false; };
    let n; while ((n = w.nextNode())) { const t = n.textContent; if (!rx.test(t)) continue; const el = n.parentElement; if (!el || el.closest('script,style,textarea,option')) continue; if (blurred(el)) continue; const r = el.getBoundingClientRect(); if (!r.width && !r.height) continue;
      res.push((el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\s+/).slice(0,2).join('.') : '') + ' ← ' + (el.parentElement?.className||'').toString().split(/\s+/).slice(0,2).join('.')) + ' | ' + t.trim().slice(0, 60)); }
    // inputs/textareas with values
    document.querySelectorAll('input,textarea').forEach(i => { if (rx.test(i.value) && !blurred(i) && i.type !== 'hidden') res.push('FIELD ' + (i.name||i.className) + ' | ' + i.value.slice(0,50)); });
    return [...new Set(res)].slice(0, 25);
  });
  out[u] = { title: await p.title(), leaks };
}
let total = 0;
for (const [u, v] of Object.entries(out)) { const l = Array.isArray(v) ? v : v.leaks; total += l.length; if (l.length) { console.log(u); l.forEach((x) => console.log("   ", x)); } }
console.log(total ? `\n${total} readable spots with the blur on.` : "No readable sensitive text with the blur on.");
process.exitCode = total ? 1 : 0;
await b.close();
