// Spatial Architecture (24.12.2026): funkcije gore, ispod njih slojevi koji ih pokreću.
// Čvorovi i veze: graph-data.json (`npm run graph`, iz koda). Funkcije i kratki nazivi: features.json.
// Brojevi uživo: GET /how/spatial/live. Crta se na 2D canvasu, bez biblioteka; boje prate temu aplikacije.
const $ = (id) => document.getElementById(id);
const json = (url) => fetch(url, { credentials: 'same-origin' }).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });

const root = $('arch'), cv = $('arch-c'), ctx = cv.getContext('2d'), stage = $('arch-stage');
const rail = $('arch-rail'), playBtn = $('arch-play');
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const TOUR_MS = 6000;
const ICON = {
  pause: '<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2 1h3v10H2zM7 1h3v10H7z"/></svg>',
  play: '<svg width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><path d="M2.5 1l8 5-8 5z"/></svg>',
};

/* ---------- theme ---------- */
let P = {};
function readTheme() {
  const cs = getComputedStyle(root);
  const v = (name) => cs.getPropertyValue(name).trim();
  P = {
    light: v('--sp-light') === '1',
    ink: v('--ink'), faint: v('--ink-faint'), focus: v('--focus'),
    chip: v('--sp-chip'), line: v('--sp-line'), plateTop: v('--sp-plate-top'), plateBot: v('--sp-plate-bot'),
    edge: v('--sp-edge'), front: v('--sp-front'), side: v('--sp-side'), grid: v('--sp-grid'), journey: v('--sp-journey'),
  };
}
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`; };

/* ---------- data ---------- */
let LAYERS = [], S = [], N = {}, EDGES = new Set(), generated = '';
const linked = (a, b) => EDGES.has(a + '>' + b) || EDGES.has(b + '>' + a);
// Jedna boja za sve korake (izgled od 25.12.2026): izabrani korak je pun, ostalo je sivo.
const colorOf = () => P.ink;

function build(graph, F) {
  const merge = (id) => { for (const [prefix, to] of Object.entries(F.merge)) if (id.startsWith(prefix)) return to; return id; };
  const hidden = new Set(F.hide);
  const byId = new Map();
  for (const n of graph.nodes) { const id = merge(n.id); if (!hidden.has(id) && !byId.has(id)) byId.set(id, n); }
  EDGES = new Set();
  for (const e of graph.edges) {
    const a = merge(e.source), b = merge(e.target);
    if (a !== b && byId.has(a) && byId.has(b)) EDGES.add(a + '>' + b);
  }
  // A node that is new in the code and has no label yet still shows, with its own name.
  const short = (t) => { const s = String(t || '').replace(/\s+/g, ' ').split(/(?<=\.)\s/)[0]; return s.length > 90 ? s.slice(0, 89) + '…' : s; };
  const labelled = Object.keys(F.labels).filter((id) => byId.has(id));
  const rest = [...byId.keys()].filter((id) => !F.labels[id]);
  LAYERS = F.layers.map((L, li) => {
    const items = [...labelled, ...rest].filter((id) => L.types.includes(byId.get(id).type));
    items.forEach((id) => {
      const [name, desc] = F.labels[id] ?? [byId.get(id).name, short(byId.get(id).description)];
      N[id] = { id, n: name, d: desc, li, layer: L, g: 0, count: null, live: [] };
    });
    return { ...L, items };
  });
  S = F.steps.map((s, i) => ({
    ...s, i, g: 0,
    subs: s.subs.map((u, j) => ({ n: u.name, d: u.desc, use: u.use.filter((id) => N[id]), i, j, g: 0 })),
  }));
  generated = String(graph.generatedAt || '').slice(0, 10);
}

/* ---------- selection ---------- */
let sel = { type: 'step', i: 1 }, playing = !reduce, since = performance.now(), t0 = -1e9;
let beams = [], chain = new Set();
const stepOf = () => (sel.type === 'step' || sel.type === 'sub' ? sel.i : null);
const colorNow = () => (stepOf() != null ? colorOf(S[sel.i]) : sel.type === 'node' ? P.focus : P.ink);

function select(next, instant) {
  sel = next; t0 = instant || reduce ? -1e9 : performance.now(); since = performance.now();
  buildChain(); layout(); story(); railState();
}

function buildChain() {
  beams = []; chain = new Set();
  if (sel.type === 'all') return;
  if (sel.type === 'node') {
    const me = N[sel.id]; chain.add(sel.id);
    S.forEach((s) => s.subs.forEach((u) => { if (u.use.includes(sel.id)) beams.push({ a: u, b: me, d: 0 }); }));
    Object.keys(N).forEach((id) => {
      if (id !== sel.id && linked(id, sel.id)) {
        chain.add(id);
        beams.push(N[id].li < me.li ? { a: N[id], b: me, d: 0 } : { a: me, b: N[id], d: 1 });
      }
    });
    return;
  }
  const st = S[sel.i];
  const src = sel.type === 'sub' ? st.subs[sel.j] : st;
  const ids = sel.type === 'sub' ? src.use : [...new Set(st.subs.flatMap((u) => u.use))];
  ids.forEach((id) => chain.add(id));
  const byLayer = LAYERS.map((L, li) => ids.filter((id) => N[id].li === li));
  const first = Math.max(0, byLayer.findIndex((l) => l.length));
  byLayer.forEach((list, li) => list.forEach((id) => {
    // Only links that exist in the code; anything else comes straight from the feature.
    let parents = [];
    for (let p = li - 1; p >= 0 && !parents.length; p--) parents = byLayer[p].filter((q) => linked(q, id));
    // d = hops from the feature, so the light travels down one layer at a time.
    beams.push({ a: parents.length ? N[parents[0]] : src, b: N[id], d: li - first, cands: parents.length ? parents.map((q) => N[q]) : null });
  }));
}

/* ---------- layout (world units, y up, z towards the viewer) ---------- */
let VW = 0, VH = 0, mode = 'wide', HW = 600, GUT = 0, K = 1, OX = 0, OY = 0, P0 = 0.4, CY = 0, plates = [], floorY = 0;
let yawUser = 0, pitchUser = 0, yaw = 0, pitch = 0.4, mx = 0, hover = null, hits = [];

function project(x, y, z) {
  const yy = y - CY, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = x * cy + z * sy, z1 = -x * sy + z * cy;
  const y2 = yy * cp - z1 * sp, z2 = yy * sp + z1 * cp;
  const s = 2400 / (2400 - z2);
  return { X: OX + x1 * s * K, Y: OY - y2 * s * K, s: s * K, depth: z2 };
}

function layout() {
  VW = stage.clientWidth; VH = stage.clientHeight;
  if (!VW || !VH) return;
  mode = VW < 700 ? 'phone' : VW < 960 ? 'mid' : 'wide';
  const flat = mode === 'phone';
  P0 = flat ? 0.06 : 0.4;
  HW = flat ? (VW - 14) / 2 : Math.min(Math.max(VW - 30, 720), 1440) / 2;
  GUT = flat ? 0 : 104; // left column for the layer names
  const tan = Math.tan(P0), dz = 31 / Math.sin(0.4);
  const act = stepOf() ?? (sel.type === 'node' ? null : 1);
  plates = [];
  S.forEach((s) => s.subs.forEach((u) => { u.shown = false; }));
  if (mode === 'wide') {
    const colW = (2 * HW) / S.length;
    S.forEach((s, i) => {
      s.x = -HW + colW * (i + 0.5); s.y = 12; s.z = 16; s.mw = colW - 4;
      s.subs.forEach((u, j) => { u.x = s.x; u.y = 46 + j * 27; u.z = -16; u.mw = colW - 4; u.shown = true; });
    });
    plates.push({ name: '', y: 0, d: 80 });
  } else {
    // Narrower screens: steps in rows, and only the chosen step shows its features.
    const per = flat ? 2 : 5, rows = Math.ceil(S.length / per), colW = (2 * HW) / (flat ? per : per + 0.5);
    S.forEach((s, i) => {
      const r = Math.floor(i / per), c = i % per;
      s.x = -HW + colW * (c + 0.5) + (!flat && r % 2 ? colW * 0.5 : 0); s.mw = colW - 8;
      s.y = flat ? -r * 30 : 12 + (rows - 1 - r) * 36; s.z = 0;
    });
    if (act != null) {
      const subs = S[act].subs, n = subs.length, sp = flat ? 2 : n, sw = (2 * HW) / (flat ? 2 : Math.max(n, 4));
      subs.forEach((u, j) => {
        const r = Math.floor(j / sp), c = j % sp;
        u.x = flat ? -HW + sw * (c + 0.5) : (c - (n - 1) / 2) * sw;
        u.y = flat ? 66 - r * 30 : 92; u.z = 0; u.mw = sw - 8; u.shown = true;
      });
    }
    plates.push({ name: '', y: 0, d: flat ? 0 : 84, yTop: flat ? 84 : 0, yBot: flat ? -(rows - 1) * 30 - 18 : 0 });
  }
  let prevY = flat ? plates[0].yBot : 0, prevD = plates[0].d;
  LAYERS.forEach((L) => {
    const w = flat ? (2 * HW) / (2 * HW > 370 ? 3 : 2) : L.width;
    const room = 2 * HW - GUT;
    const per = Math.max(1, Math.floor(room / w)), rows = Math.max(1, Math.ceil(L.items.length / per));
    const each = Math.ceil(L.items.length / rows), d = flat ? 0 : rows * dz + 24;
    const y = flat ? prevY - 46 : prevY - ((prevD / 2 + d / 2) * tan) - 42;
    L.items.forEach((id, k) => {
      const r = Math.floor(k / each), inRow = Math.min(each, L.items.length - r * each), c = k - r * each;
      const n = N[id], step = Math.min(w * (flat ? 1 : 1.18), room / inRow);
      n.x = GUT / 2 + (c - (inRow - 1) / 2) * step + (!flat && rows > 1 ? (r % 2 ? 1 : -1) * step * 0.2 : 0);
      n.y = flat ? y - r * 30 : y + 11; n.z = flat ? 0 : (r - (rows - 1) / 2) * dz; n.mw = step - 6;
    });
    const yBot = flat ? y - (rows - 1) * 30 : y;
    plates.push({ name: L.name, y, d, yTop: y + 30, yBot: yBot - 18, items: L.items });
    prevY = flat ? yBot : y; prevD = d;
  });
  floorY = prevY - 64;
  const top = mode === 'wide' ? 46 + 3 * 27 + 14 : flat ? 90 : 108;
  const bottom = flat ? plates[plates.length - 1].yBot : plates[plates.length - 1].y - 10;
  CY = (top + bottom) / 2;

  // Fit the whole stack into the stage at the resting camera angle.
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  K = 1; OX = 0; OY = 0;
  const keptYaw = yaw, keptPitch = pitch;
  yaw = 0; pitch = P0;
  const see = (x, y, z) => { const p = project(x, y, z); x0 = Math.min(x0, p.X); x1 = Math.max(x1, p.X); y0 = Math.min(y0, p.Y); y1 = Math.max(y1, p.Y); };
  plates.forEach((pl) => {
    if (flat) { see(-HW, pl.yTop, 0); see(HW, pl.yBot, 0); } else [-1, 1].forEach((a) => [-1, 1].forEach((b) => see(a * HW, pl.y, (b * pl.d) / 2)));
  });
  S.forEach((s) => s.subs.forEach((u) => { if (u.shown) see(u.x, u.y + 14, u.z); }));
  see(0, top, 0);
  yaw = keptYaw; pitch = keptPitch;
  const bw = x1 - x0, bh = y1 - y0;
  if (flat) { K = Math.min(1, (VW - 8) / bw); VH = Math.ceil(bh * K + 28); }
  else K = Math.min(1.2, (VW - 12) / bw, (VH - 36) / bh); // room for plate thickness and the slight camera turn
  OX = VW / 2 - ((x0 + x1) / 2) * K; OY = VH / 2 - ((y0 + y1) / 2) * K;
  const r = Math.min(2, devicePixelRatio || 1);
  cv.style.height = VH + 'px';
  if (cv.width !== Math.round(VW * r) || cv.height !== Math.round(VH * r)) { cv.width = Math.round(VW * r); cv.height = Math.round(VH * r); }
  ctx.setTransform(r, 0, 0, r, 0, 0);
  // With more than one real parent, draw from the closest one.
  beams.forEach((b) => { if (b.cands) b.a = b.cands.reduce((best, n) => (Math.abs(n.x - b.b.x) < Math.abs(best.x - b.b.x) ? n : best)); });
}

/* ---------- drawing ---------- */
const sprites = {};
function glow(hex, x, y, r, a) {
  let s = sprites[hex];
  if (!s) {
    s = sprites[hex] = document.createElement('canvas'); s.width = s.height = 64;
    const g = s.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, rgba(hex, 1)); gr.addColorStop(0.35, rgba(hex, 0.35)); gr.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  ctx.globalAlpha = a * (P.light ? 0.55 : 1); ctx.drawImage(s, x - r, y - r, r * 2, r * 2); ctx.globalAlpha = 1;
}
const path = (pts) => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.X, p.Y) : ctx.moveTo(p.X, p.Y))); };

function floor() {
  if (mode === 'phone') return;
  ctx.lineWidth = 1; ctx.strokeStyle = P.grid;
  const x = HW + 160;
  for (let z = -240; z <= 240; z += 60) { path([project(-x, floorY, z), project(x, floorY, z)]); ctx.stroke(); }
  for (let gx = -x; gx <= x; gx += 80) { path([project(gx, floorY, -240), project(gx, floorY, 240)]); ctx.stroke(); }
}

function plate(pl, lit, col) {
  const flat = mode === 'phone';
  const q = flat
    ? [project(-HW, pl.yTop, 0), project(HW, pl.yTop, 0), project(HW, pl.yBot, 0), project(-HW, pl.yBot, 0)]
    : [project(-HW, pl.y, -pl.d / 2), project(HW, pl.y, -pl.d / 2), project(HW, pl.y, pl.d / 2), project(-HW, pl.y, pl.d / 2)];
  const g = ctx.createLinearGradient(0, q[0].Y, 0, q[2].Y);
  g.addColorStop(0, P.plateTop); g.addColorStop(1, P.plateBot);
  path(q); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  if (lit) { ctx.fillStyle = rgba(col, 0.035); ctx.fill(); }
  ctx.strokeStyle = P.edge; ctx.lineWidth = 1; ctx.stroke();
  if (!flat) {
    const t = 8 * K;
    path([q[3], q[2], { X: q[2].X, Y: q[2].Y + t }, { X: q[3].X, Y: q[3].Y + t }]); ctx.closePath(); ctx.fillStyle = P.side; ctx.fill();
    path([q[3], q[2]]); ctx.strokeStyle = lit ? rgba(col, 0.75) : P.front; ctx.lineWidth = 1.2; ctx.stroke();
  }
  if (!pl.name) return;
  ctx.font = `600 ${Math.max(11, 13 * K)}px Outfit, sans-serif`; ctx.textAlign = 'left';
  ctx.fillStyle = lit ? col : P.faint;
  if (flat) { ctx.textBaseline = 'bottom'; ctx.fillText(pl.name, q[0].X + 8, q[0].Y + 18); }
  else { const m = project(-HW + 10, pl.y + 8, 0); ctx.textBaseline = 'middle'; ctx.fillText(pl.name, m.X, m.Y); }
}

const bez = (a, b, c, d, t) => { const m = 1 - t; return { X: m * m * m * a.X + 3 * m * m * t * b.X + 3 * m * t * t * c.X + t * t * t * d.X, Y: m * m * m * a.Y + 3 * m * m * t * b.Y + 3 * m * t * t * c.Y + t * t * t * d.Y }; };
const prog = (b, now) => { const p = Math.min(1, Math.max(0, (now - t0 - b.d * 230) / 420)); return p * p * (3 - 2 * p); };

function drawBeam(b, i, now, col) {
  const p = prog(b, now);
  if (p <= 0 || b.a.shown === false) return;
  const A = project(b.a.x, b.a.y, b.a.z), B = project(b.b.x, b.b.y, b.b.z);
  const s = { X: A.X, Y: A.Y + 11 * A.s }, e = { X: B.X, Y: B.Y - 11 * B.s }, dy = e.Y - s.Y;
  const c1 = { X: s.X, Y: s.Y + dy * 0.55 }, c2 = { X: e.X, Y: e.Y - dy * 0.45 };
  const pts = []; for (let k = 0; k <= 28; k++) pts.push(bez(s, c1, c2, e, (k / 28) * p));
  const soft = (beams.length > 18 ? 0.65 : 1) * (mode === 'phone' ? 0.65 : 1);
  path(pts); ctx.lineCap = 'round';
  ctx.strokeStyle = rgba(col, 0.08 * soft); ctx.lineWidth = 7; ctx.stroke();
  ctx.strokeStyle = rgba(col, (P.light ? 0.75 : 0.5) * soft); ctx.lineWidth = 1.3; ctx.stroke();
  let q = null;
  if (!reduce && p > 0.99) q = bez(s, c1, c2, e, (now / 1900 + i * 0.137) % 1);
  else if (p < 1) q = pts[pts.length - 1];
  if (!q) return;
  glow(col, q.X, q.Y, p < 1 ? 14 : 9, 1);
  if (P.light) { ctx.beginPath(); ctx.arc(q.X, q.Y, 2.2, 0, 7); ctx.fillStyle = col; ctx.fill(); }
}

function fit(text, font, size, max) {
  let s = size; ctx.font = font(s);
  while (ctx.measureText(text).width > max && s > 8.5) { s -= 0.5; ctx.font = font(s); }
  return s;
}

function chip(item, kind, col, bright) {
  const p = project(item.x, item.y, item.z), s = Math.max(0.82, p.s), g = item.g;
  const isStep = kind === 'step', mono = kind === 'node' && item.layer.mono;
  const h = (isStep ? 27 : 22) * s, pad = 9 * s;
  const font = (z) => (isStep ? `600 ${z}px Outfit, sans-serif` : mono ? `500 ${z}px Figtree, sans-serif` : `500 ${z}px Figtree, sans-serif`);
  const label = isStep ? item.short : item.n;
  const extra = isStep ? 21 * s : 0;
  const count = kind === 'node' && item.count != null ? String(item.count) : '';
  ctx.font = `400 ${10 * s}px Figtree, sans-serif`;
  const cw = count ? ctx.measureText(count).width + 7 * s : 0;
  const size = fit(label, font, (isStep ? 12.5 : mono ? 11 : 11.8) * s, Math.max(40, item.mw * p.s - pad * 2 - extra - cw));
  ctx.font = font(size);
  const w = ctx.measureText(label).width + pad * 2 + extra + cw, x = p.X - w / 2, y = p.Y - h / 2;
  if (g > 0.05) glow(col, p.X, p.Y, Math.min(w * 0.62, 70 * s), 0.34 * g);
  ctx.beginPath(); ctx.roundRect(x, y, w, h, isStep ? h / 2 : 4 * s);
  ctx.fillStyle = P.chip; ctx.fill();
  if (g > 0.05) { ctx.fillStyle = rgba(col, (P.light ? 0.13 : 0.2) * g); ctx.fill(); }
  const hv = hover && hover.item === item;
  ctx.strokeStyle = hv ? P.ink : g > 0.5 ? rgba(col, 0.95) : isStep ? rgba(colorOf(item), 0.55) : P.line;
  ctx.lineWidth = hv || g > 0.5 ? 1.4 : 1; ctx.stroke();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  if (isStep) {
    ctx.beginPath(); ctx.arc(x + 13.5 * s, p.Y, 9 * s, 0, 7); ctx.fillStyle = rgba(colorOf(item), P.light ? 1 : 0.35 + 0.65 * Math.max(g, 0.5)); ctx.fill();
    ctx.fillStyle = P.light ? '#ffffff' : '#070708'; ctx.textAlign = 'center'; ctx.font = `600 ${10 * s}px Outfit, sans-serif`;
    ctx.fillText(item.i < 9 ? String(item.i + 1) : '∞', x + 13.5 * s, p.Y + 0.5);
    ctx.textAlign = 'left'; ctx.font = font(size);
  }
  ctx.globalAlpha = Math.max(bright + (1 - bright) * g, isStep ? 0.85 : 0);
  ctx.fillStyle = P.ink;
  ctx.fillText(label, x + pad + extra - (isStep ? 3 * s : 0), p.Y + 0.5);
  if (count) {
    ctx.font = `400 ${10 * s}px Figtree, sans-serif`; ctx.textAlign = 'right';
    ctx.globalAlpha = 1; ctx.fillStyle = g > 0.5 ? col : P.faint; ctx.fillText(count, x + w - pad + 2 * s, p.Y + 0.5);
  }
  ctx.globalAlpha = 1;
  hits.push({ x, y, w, h, item, kind });
}

function draw(now) {
  requestAnimationFrame(draw);
  if (!VW || !VH) return;
  if (playing && now - since > TOUR_MS) select({ type: 'step', i: ((stepOf() ?? 0) + 1) % S.length });
  const act = stepOf(), col = colorNow();
  const wantYaw = mode === 'phone' ? 0 : yawUser + (reduce ? 0 : mx * 0.07 + (act != null ? (act - 4.5) * -0.008 : 0) + Math.sin(now / 5200) * 0.012);
  const wantPitch = mode === 'phone' ? P0 : Math.min(0.85, Math.max(0.12, P0 + pitchUser));
  yaw += (wantYaw - yaw) * (reduce ? 1 : 0.07); pitch += (wantPitch - pitch) * (reduce ? 1 : 0.1);

  ctx.clearRect(0, 0, VW, VH);
  const bg = ctx.createRadialGradient(VW / 2, VH * 0.18, 0, VW / 2, VH * 0.18, Math.max(VW, 700) * 0.72);
  bg.addColorStop(0, rgba(col, P.light ? 0.06 : 0.09)); bg.addColorStop(0.6, rgba(col, 0.015)); bg.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = bg; ctx.fillRect(0, 0, VW, VH);
  floor();

  // The source lights at once, everything else when its beam arrives.
  const arrived = new Set();
  beams.forEach((b) => { if (prog(b, now) > 0.9) { arrived.add(b.b); arrived.add(b.a); } });
  if (sel.type === 'node') arrived.add(N[sel.id]);
  const ease = reduce || t0 < 0 ? 1 : 0.16;
  S.forEach((s, i) => {
    const on = act === i || (sel.type === 'node' && s.subs.some((u) => arrived.has(u)));
    s.g += ((on ? 1 : 0) - s.g) * ease;
    s.subs.forEach((u, j) => {
      const lit = sel.type === 'sub' ? act === i && sel.j === j : sel.type === 'node' ? arrived.has(u) : act === i;
      u.g += ((lit ? 1 : 0) - u.g) * ease;
    });
  });
  Object.values(N).forEach((n) => { n.g += ((chain.has(n.id) && (arrived.has(n) || t0 < 0) ? 1 : 0) - n.g) * ease; });

  for (let i = plates.length - 1; i >= 0; i--) {
    const lit = i === 0 ? act != null || sel.type === 'node' : plates[i].items.some((id) => chain.has(id) && N[id].g > 0.5);
    plate(plates[i], lit, col);
  }
  if (mode === 'wide') {
    // Light behind the chosen step, then the journey: one line through the steps in order.
    S.forEach((s) => {
      if (s.g < 0.02) return;
      const c = colorOf(s), a = project(s.x, s.y - 6, s.z), b = project(s.x, s.y + 132, -16), w = s.mw * a.s;
      const gr = ctx.createLinearGradient(0, a.Y, 0, b.Y);
      gr.addColorStop(0, rgba(c, (P.light ? 0.16 : 0.26) * s.g)); gr.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = gr; ctx.beginPath(); ctx.moveTo(a.X - w / 2, a.Y); ctx.lineTo(a.X + w / 2, a.Y); ctx.lineTo(b.X + w * 0.62, b.Y); ctx.lineTo(b.X - w * 0.62, b.Y); ctx.fill();
    });
    const pts = S.slice(0, 9).map((s) => project(s.x, s.y, s.z));
    path(pts); ctx.strokeStyle = P.journey; ctx.lineWidth = 2; ctx.stroke();
    if (!reduce) {
      const u = ((now / 6000) % 1) * (pts.length - 1), k = Math.floor(u), f = u - k;
      glow(col, pts[k].X + (pts[k + 1].X - pts[k].X) * f, pts[k].Y + (pts[k + 1].Y - pts[k].Y) * f, 16, 0.9);
    }
    S.forEach((s) => {
      const last = s.subs[s.subs.length - 1];
      path([project(s.x, s.y, s.z), project(last.x, last.y, last.z)]); ctx.strokeStyle = rgba(colorOf(s), 0.12 + 0.55 * s.g); ctx.lineWidth = 1.5; ctx.stroke();
    });
  }
  ctx.globalCompositeOperation = P.light ? 'source-over' : 'lighter';
  beams.forEach((b, i) => drawBeam(b, i, now, col));
  ctx.globalCompositeOperation = 'source-over';

  hits = [];
  const all = Object.values(N).map((n) => [n, 'node']);
  S.forEach((s) => { all.push([s, 'step']); s.subs.forEach((u) => { if (u.shown) all.push([u, 'sub']); }); });
  all.map(([o, k]) => [o, k, project(o.x, o.y, o.z).depth]).sort((a, b) => a[2] - b[2]).forEach(([o, k]) => {
    const c = k === 'step' ? colorOf(o) : k === 'sub' || sel.type === 'node' && k !== 'node' ? colorOf(S[o.i]) : col;
    chip(o, k, c, sel.type === 'all' ? 0.9 : k === 'sub' ? 0.66 : P.light ? 0.6 : 0.48);
  });
  const bar = rail.querySelector('.arch-step[aria-current="true"] u');
  if (bar) bar.style.width = playing ? Math.min(100, ((now - since) / TOUR_MS) * 100) + '%' : '100%';
}

/* ---------- story, rail, input ---------- */
function facts(pairs) {
  const box = $('arch-w'); box.textContent = '';
  pairs.forEach(([k, v]) => { const s = document.createElement('span'), b = document.createElement('b'); b.textContent = k; s.append(b, v); box.append(s); });
}
function tell(kicker, title, desc, pairs) {
  $('arch-k').textContent = kicker; $('arch-t').textContent = title; $('arch-d').textContent = desc; facts(pairs);
}
const list = (names, max) => names.slice(0, max).join(', ') + (names.length > max ? ` i još ${names.length - max}` : '');
const stepNo = (i) => (i < 9 ? `Korak ${i + 1} od 9` : 'Kroz ceo tok');

function story() {
  root.style.setProperty('--step', colorNow());
  if (sel.type === 'step') {
    const s = S[sel.i];
    tell(stepNo(sel.i), s.title, s.desc, [['Radi', s.who], ['Ti', s.you]]);
  } else if (sel.type === 'sub') {
    const s = S[sel.i], u = s.subs[sel.j];
    tell(`${stepNo(sel.i)}: ${s.title}`, u.n, u.d, [['Iza nje', u.use.length ? list(u.use.map((id) => N[id].n), 5) : 'ništa, radi sama u aplikaciji']]);
  } else if (sel.type === 'node') {
    const n = N[sel.id], used = [];
    S.forEach((s) => s.subs.forEach((u) => { if (u.use.includes(n.id)) used.push(u.n); }));
    tell(n.layer.name, n.n, n.d, [['Koriste ga', used.length ? list(used, 4) : 'nijedna funkcija direktno'], ...n.live]);
  } else {
    tell('Pregled', 'Ceo sistem', 'Funkcije aplikacije, a ispod njih ko radi, kojim alatima, po kojim pravilima i gde se upisuje.',
      [['Mapa', `iz koda, ${generated}`], ['Brojevi', 'uživo iz baze'], ['Probaj', 'klik na funkciju, alat ili tabelu']]);
  }
  $('arch-all').setAttribute('aria-pressed', String(sel.type === 'all'));
}

function setPlaying(v) {
  playing = v; since = performance.now();
  playBtn.innerHTML = v ? ICON.pause : ICON.play;
  playBtn.setAttribute('aria-label', v ? 'Pauziraj obilazak' : 'Pusti obilazak');
}
function railState() {
  rail.querySelectorAll('.arch-step').forEach((b, i) => {
    const on = stepOf() === i;
    b.setAttribute('aria-current', String(on));
    if (!on) b.querySelector('u').style.width = '0';
    else b.style.setProperty('--c', colorOf(S[i]));
  });
}
const go = (i) => { setPlaying(false); select({ type: 'step', i }); };

const at = (e) => {
  const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
  for (let i = hits.length - 1; i >= 0; i--) { const h = hits[i]; if (x >= h.x - 3 && x <= h.x + h.w + 3 && y >= h.y - 3 && y <= h.y + h.h + 3) return h; }
  return null;
};

function wire() {
  S.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-line btn-sm arch-step'; b.title = s.title; b.setAttribute('aria-label', s.title);
    const name = document.createElement('span'); name.textContent = s.short;
    b.append(i < 9 ? String(i + 1) : '∞', name, document.createElement('u'));
    b.onclick = () => go(i);
    rail.append(b);
  });
  playBtn.onclick = () => { setPlaying(!playing); if (playing && stepOf() == null) select({ type: 'step', i: 0 }); };
  $('arch-all').onclick = () => { setPlaying(false); select(sel.type === 'all' ? { type: 'step', i: 1 } : { type: 'all' }); };
  $('arch-reset').onclick = () => { yawUser = 0; pitchUser = 0; };

  let down = null;
  cv.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, yw: yawUser, pt: pitchUser, moved: false }; });
  cv.addEventListener('pointermove', (e) => {
    const r = cv.getBoundingClientRect(); mx = (e.clientX - r.left) / r.width - 0.5;
    if (!down) { hover = at(e); cv.style.cursor = hover ? 'pointer' : 'grab'; return; }
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.abs(dx) + Math.abs(dy) > 6) down.moved = true;
    if (down.moved && mode !== 'phone') {
      yawUser = Math.max(-0.6, Math.min(0.6, down.yw + dx * 0.0035));
      pitchUser = Math.max(-0.28, Math.min(0.45, down.pt + dy * 0.0025));
      cv.style.cursor = 'grabbing';
    }
  });
  cv.addEventListener('pointerup', (e) => {
    const d = down; down = null; cv.style.cursor = 'grab';
    if (!d || d.moved) return;
    const h = at(e);
    if (!h) return;
    setPlaying(false);
    if (h.kind === 'step') select({ type: 'step', i: h.item.i });
    else if (h.kind === 'sub') select({ type: 'sub', i: h.item.i, j: h.item.j });
    else select({ type: 'node', id: h.item.id });
  });
  cv.addEventListener('pointercancel', () => { down = null; });
  cv.addEventListener('pointerleave', () => { hover = null; mx = 0; down = null; });
  // Arrows and Esc work only while the diagram or the step bar has focus, so they never steal keys from the rest of the app.
  root.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); go(((stepOf() ?? 0) + (e.key === 'ArrowRight' ? 1 : S.length - 1)) % S.length); }
    else if (e.key === 'Escape') { setPlaying(false); select({ type: 'all' }); }
  });
  const retheme = () => { readTheme(); story(); railState(); };
  matchMedia('(prefers-color-scheme: light)').addEventListener('change', retheme);
  new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  new ResizeObserver(() => layout()).observe(stage);
  document.fonts?.ready.then(() => layout());
}

try {
  const [graph, features] = await Promise.all([json('/spatial/graph-data.json'), json('/spatial/features.json')]);
  readTheme();
  build(graph, features);
  wire();
  setPlaying(playing);
  select(sel, true);
  requestAnimationFrame(draw);
  // Live numbers arrive after the first frame; the map does not wait for them.
  json('/how/spatial/live').then((live) => {
    for (const [id, pairs] of Object.entries(live)) {
      const n = N[id];
      if (!n) continue;
      n.live = pairs;
      if (id.startsWith('data:')) n.count = pairs.find(([k]) => k === 'Redova')?.[1] ?? null;
    }
    if (sel.type === 'node') story();
  }).catch(() => {});
} catch (err) {
  console.error(err);
  $('arch-fail').hidden = false;
}
