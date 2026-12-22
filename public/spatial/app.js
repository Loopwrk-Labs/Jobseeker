// Spatial Architecture (14.12.2026; slojevi 22.12.2026): graf agenata Jobseeker-a kao arhitektonski dijagram.
// Raspored dolazi gotov iz graph-data.json: kolone po tipu (orkestratori → agenti → alati → pravila → podaci →
// radnici → spoljno), krive veze s leva na desno, trake sa naslovima slojeva, pogled 2D ili 3D (nagnut).
// Vizuelni jezik i ponašanje po uzoru na atharv1205/synapse (MIT, © 2026 Atharva Dudhe):
// sve sfere u jednom InstancedMesh-u (jedan draw call), mat materijal sa ambijentalnim i dva usmerena
// svetla, linije sa prelazom boje od izvora (tamno) ka cilju (svetlo), HTML labele sa sakrivanjem
// preklapanja, glatko (eksponencijalno) fokusiranje kamere i pomeranje slike pored bočnog panela.
// Dodato za Jobseeker: animirani tok čestica samo na vezama izabranog čvora i blagi sjaj izabranog.
// Podaci: /spatial/graph-data.json (npm run graph). Brojevi uživo: GET /how/spatial/live.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const FIELD = '#070708'; // Loopwrk: skoro crna, neutralna
const TYPES = {
  orchestrator: { label: 'Orkestrator', color: '#ff0800' }, // crvena tačka iz Loopwrk logotipa
  agent: { label: 'Agent', color: '#54b948' },             // Loopwrk „go“ zelena
  tool: { label: 'Alat (MCP)', color: '#5b9dff' },
  worker: { label: 'Radnik (cron)', color: '#ffb020' },
  config: { label: 'Pravila i config', color: '#b98bff' },
  data: { label: 'Podaci (D1)', color: '#8d8c92' },
  external: { label: 'Spoljno', color: '#c9c6bf' },
};
const REL = {
  delegates_to: 'pokreće', uses_tool: 'koristi alat', reads_from: 'čita', writes_to: 'upisuje',
  triggers: 'traži', calls_external: 'spolja', variant_of: 'verzija od', template_for: 'šablon za',
};
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

function webglOk() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }

async function main() {
  if (!webglOk()) { $('ag-fallback').hidden = false; return; }
  const graph = await fetch('/spatial/graph-data.json', { credentials: 'same-origin' }).then((r) => r.json());
  const live = fetch('/how/spatial/live', { credentials: 'same-origin' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  const N = graph.nodes;
  const idx = new Map(N.map((n, i) => [n.id, i]));
  const E = graph.edges.filter((e) => idx.has(e.source) && idx.has(e.target)).map((e) => ({ ...e, s: idx.get(e.source), t: idx.get(e.target) }));
  const inOf = N.map(() => []), outOf = N.map(() => []);
  E.forEach((e, i) => { outOf[e.s].push(i); inOf[e.t].push(i); });

  // ---------------------------------------------------------------- scena
  const canvas = $('ag-canvas');
  const root = $('ag-root');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(FIELD);

  // Okvir dijagrama: pravougaonik oko svih kolona (sa mestom za naslove slojeva i labele desno).
  const LANES = graph.lanes ?? [];
  const xs = N.map((n) => n.x), ys = N.map((n) => n.y);
  const minX = Math.min(...xs) - 70, maxX = Math.max(...xs) + 200, minY = Math.min(...ys) - 150, maxY = Math.max(...ys) + 110; // dole mesto za legendu
  const BW = maxX - minX, BH = maxY - minY;
  const center = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, 0);
  const R = Math.max(BW, BH) / 2;
  const FOV = 40;

  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, R * 40);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(center);
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.minDistance = 60;
  controls.screenSpacePanning = true;
  // Razdaljina na kojoj ceo dijagram staje u prozor (zavisi od odnosa strana).
  const aspectNow = () => Math.max(0.3, root.clientWidth / Math.max(1, root.clientHeight));
  const TAN = Math.tan((FOV * Math.PI) / 360);
  // Uzan ekran (telefon): dijagram staje po visini, počinje od leve kolone, ostalo se vidi pomeranjem.
  const narrowView = () => aspectNow() < 0.9;
  const fitDist = () => (narrowView() ? (BH / 2 / TAN) * 1.02 : Math.max(BH / 2 / TAN, BW / 2 / aspectNow() / TAN) * (mode === '3d' ? 1.15 : 1.04));
  const fitTarget = () => {
    if (!narrowView()) return center.clone();
    const halfW = fitDist() * TAN * aspectNow();
    return new THREE.Vector3(Math.min(center.x, minX + halfW), center.y, 0);
  };
  let mode = 'flat';
  try { mode = localStorage.getItem('ag-view') === '3d' ? '3d' : 'flat'; } catch { /* storage nedostupan */ }
  // Smer pogleda: 2D spreda; 3D nagnuto odozdo-levo, da se vide i slojevi i tok s leva na desno.
  const viewDir = () => (mode === '3d' ? new THREE.Vector3(0.28, -0.4, 1).normalize() : new THREE.Vector3(0, 0, 1));

  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const d1 = new THREE.DirectionalLight(0xffffff, 1.1); d1.position.set(1, 1, 1); scene.add(d1);
  const d2 = new THREE.DirectionalLight(0xffffff, 0.35); d2.position.set(-1, -0.5, -1); scene.add(d2);

  // Trake slojeva: tamna podloga iza svake kolone (naslov je HTML labela, vidi placeLabels).
  const laneMesh = LANES.map((l) => {
    const h = l.top - l.bottom + 70;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(176, h), new THREE.MeshBasicMaterial({ color: 0x141417, transparent: true, opacity: 0.9, depthWrite: false }));
    m.position.set(l.x + 60, (l.top + l.bottom) / 2 + 6, -12);
    scene.add(m);
    return m;
  });

  // ---------------------------------------------------------------- čvorovi (jedan InstancedMesh)
  const radius = (n) => 5 + 9 * Math.sqrt(n.importance ?? 0.2);
  const nodeMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 28, 18), new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.1 }), N.length);
  nodeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(nodeMesh);
  const baseCol = N.map((n) => new THREE.Color(TYPES[n.type]?.color ?? '#8590ae'));
  const pos = N.map((n) => new THREE.Vector3(n.x, n.y, n.z));
  // Animirana stanja (0..1) po čvoru: vidljivost (filter/pretraga) i istaknutost (izbor).
  const vis = new Float32Array(N.length).fill(1), visT = new Float32Array(N.length).fill(1);
  const lit = new Float32Array(N.length).fill(1), litT = new Float32Array(N.length).fill(1);
  const selAmt = new Float32Array(N.length), selT = new Float32Array(N.length);
  const M = new THREE.Matrix4(), C = new THREE.Color(), C2 = new THREE.Color(), C3 = new THREE.Color(), WHITE = new THREE.Color('#ffffff'), DIMC = new THREE.Color(FIELD);

  // Blagi sjaj izabranog čvora (sprite sa mekim radijalnim prelazom, aditivno).
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,.55)'); gr.addColorStop(0.35, 'rgba(255,255,255,.14)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xf4f3f1, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  scene.add(glow);

  // ---------------------------------------------------------------- veze (jedan LineSegments)
  // Veze su blage krive (kubni Bezier sa vodoravnim tangentama, kao u dijagramu toka); svaka je SEG segmenata.
  const SEG = 18;
  const ctrl = E.map((e) => {
    const a = pos[e.s], b = pos[e.t];
    const dx = b.x - a.x;
    const k = Math.abs(dx) < 1 ? 70 : Math.max(50, Math.abs(dx) * 0.45) * Math.sign(dx);
    return [a, new THREE.Vector3(a.x + k, a.y, 0), new THREE.Vector3(b.x - (Math.abs(dx) < 1 ? -k : k), b.y, 0), b];
  });
  const bez = (k, u, out) => {
    const [p0, p1, p2, p3] = ctrl[k], v = 1 - u;
    const a0 = v * v * v, a1 = 3 * v * v * u, a2 = 3 * v * u * u, a3 = u * u * u;
    return out.set(a0 * p0.x + a1 * p1.x + a2 * p2.x + a3 * p3.x, a0 * p0.y + a1 * p1.y + a2 * p2.y + a3 * p3.y, -4);
  };
  const ePos = new Float32Array(E.length * SEG * 6), eCol = new Float32Array(E.length * SEG * 6);
  {
    const q0 = new THREE.Vector3(), q1 = new THREE.Vector3();
    E.forEach((e, i) => {
      for (let j = 0; j < SEG; j++) {
        bez(i, j / SEG, q0); bez(i, (j + 1) / SEG, q1);
        ePos.set([q0.x, q0.y, q0.z, q1.x, q1.y, q1.z], (i * SEG + j) * 6);
      }
    });
  }
  const eGeo = new THREE.BufferGeometry();
  eGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
  eGeo.setAttribute('color', new THREE.BufferAttribute(eCol, 3).setUsage(THREE.DynamicDrawUsage));
  const eMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.6, depthWrite: false });
  scene.add(new THREE.LineSegments(eGeo, eMat));
  const TAIL = new THREE.Color('#26262a'), HEAD = new THREE.Color('#8f8d88'), IN_HEAD = new THREE.Color('#ff2a1a'), OUT_HEAD = new THREE.Color('#54b948'); // ulaz crveno, izlaz zeleno
  const eAmt = new Float32Array(E.length).fill(1), eAmtT = new Float32Array(E.length).fill(1); // 1 = normalno, 0 = ugašeno, 2 = istaknuto

  // ---------------------------------------------------------------- čestice toka (samo veze izabranog)
  const PER_EDGE = 7, MAXP = 64 * PER_EDGE;
  const pPos = new Float32Array(MAXP * 3), pCol = new Float32Array(MAXP * 3);
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3).setUsage(THREE.DynamicDrawUsage));
  pGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3).setUsage(THREE.DynamicDrawUsage));
  const dotTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.4, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  })();
  const pMat = new THREE.PointsMaterial({ size: 9, map: dotTex, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const particles = new THREE.Points(pGeo, pMat);
  particles.frustumCulled = false;
  scene.add(particles);
  let flow = []; // [{edge, dirIn}]
  const v3p = new THREE.Vector3();

  // ---------------------------------------------------------------- stanje
  let selected = -1;
  const hiddenTypes = new Set();
  let query = '';
  const neighbors = (i) => new Set([...inOf[i].map((k) => E[k].s), ...outOf[i].map((k) => E[k].t)]);

  function recompute() {
    const nb = selected >= 0 ? neighbors(selected) : null;
    const q = query.trim().toLowerCase();
    N.forEach((n, i) => {
      const typeOk = !hiddenTypes.has(n.type) || i === selected;
      const qOk = !q || n.name.toLowerCase().includes(q) || n.id.toLowerCase().includes(q) || i === selected || (nb && nb.has(i));
      visT[i] = typeOk ? 1 : 0;
      litT[i] = nb ? (i === selected || nb.has(i) ? 1 : 0.16) : q ? (qOk ? 1 : 0.2) : 1;
      selT[i] = i === selected ? 1 : 0;
    });
    E.forEach((e, k) => {
      const shown = visT[e.s] > 0 && visT[e.t] > 0;
      eAmtT[k] = !shown ? 0 : selected >= 0 ? (e.s === selected || e.t === selected ? 2 : 0.08) : q ? (litT[e.s] > 0.5 && litT[e.t] > 0.5 ? 1 : 0.15) : 1;
    });
    flow = selected >= 0 ? [...outOf[selected].map((k) => ({ k, dirIn: false })), ...inOf[selected].map((k) => ({ k, dirIn: true }))].filter((f) => visT[E[f.k].s] > 0 && visT[E[f.k].t] > 0).slice(0, 64) : [];
    labelsDirty = true;
  }

  // ---------------------------------------------------------------- kamera: glatko fokusiranje (kao synapse)
  const goal = new THREE.Vector3().copy(center);
  let goalDist = camera.position.distanceTo(center);
  let flying = false;
  function flyTo(p, dist) { goal.copy(p); goalDist = dist; flying = true; }
  function frameAll() { flyTo(fitTarget(), fitDist()); }
  controls.addEventListener('start', () => { flying = false; });
  let turning = 0; // 0..1 prelaz pravca pogleda pri promeni 2D/3D
  function setMode(m) {
    mode = m;
    try { localStorage.setItem('ag-view', m); } catch { /* storage nedostupan */ }
    controls.enableRotate = m === '3d';
    const b = $('ag-view'); if (b) { b.textContent = m === '3d' ? '2D' : '3D'; b.title = m === '3d' ? 'Ravan pogled (2D)' : 'Nagnut pogled (3D)'; }
    turning = 1; flyTo(selected >= 0 ? pos[selected] : fitTarget(), selected >= 0 ? goalDist : fitDist());
  }

  // Pomeri sliku ulevo kad je panel otvoren, da čvor ne bude ispod panela (synapse ViewOffset).
  function viewOffset() {
    const w = root.clientWidth, h = root.clientHeight;
    const panel = $('ag-panel');
    const open = !panel.hidden;
    const occX = open && w > 760 ? panel.offsetWidth + 14 : 0;
    const occY = open && w <= 760 ? panel.offsetHeight + 10 : 0; // telefon: panel je dole
    if (occX || occY) camera.setViewOffset(w, h, occX / 2, occY / 2, w, h); else camera.clearViewOffset();
  }

  // ---------------------------------------------------------------- HTML labele + sakrivanje preklapanja
  const labelBox = $('ag-labels');
  const v3 = new THREE.Vector3();
  const labels = N.map((n) => { const el = document.createElement('div'); el.className = 'ag-label'; el.textContent = n.name; el.style.display = 'none'; labelBox.appendChild(el); return el; });
  // Bez izbora: sve labele, važniji čvorovi pobeđuju kad se preklapaju.
  const TOP = [...N.keys()].sort((a, b) => (N[b].importance ?? 0) - (N[a].importance ?? 0));
  // Naslovi slojeva i podgrupa (npr. „MCP alati · 19“, „Gmail“) prate kameru kao i labele čvorova.
  const laneTitles = LANES.map((l) => {
    const el = document.createElement('div'); el.className = 'ag-lane';
    el.innerHTML = `<span class="ag-dot" style="--c:${TYPES[l.type]?.color ?? '#888'}"></span>${esc(l.label)}<small>${l.count}</small>`;
    labelBox.appendChild(el);
    const groups = (l.groups ?? []).map((g) => { const ge = document.createElement('div'); ge.className = 'ag-group'; ge.textContent = g.label; labelBox.appendChild(ge); return { el: ge, y: g.y }; });
    return { l, el, groups };
  });
  const screen = (x, y, z, w, h) => { v3.set(x, y, z).project(camera); return [(v3.x * 0.5 + 0.5) * w, (-v3.y * 0.5 + 0.5) * h, v3.z]; };
  let labelsDirty = true, labelSet = [];
  function placeLabels(frame) {
    if (labelsDirty) {
      labels.forEach((el) => { el.style.display = 'none'; el.className = 'ag-label'; });
      const nb = selected >= 0 ? neighbors(selected) : null;
      const q = query.trim().toLowerCase();
      let set = selected >= 0 ? [selected, ...nb] : q ? [...N.keys()].filter((i) => N[i].name.toLowerCase().includes(q)).slice(0, 24) : TOP;
      labelSet = set.filter((i) => visT[i] > 0);
      labelSet.forEach((i) => { labels[i].style.display = ''; labels[i].className = 'ag-label' + (i === selected ? ' sel' : nb ? ' nb' : ''); });
      labelsDirty = false;
    }
    const w = root.clientWidth, h = root.clientHeight;
    for (const { l, el, groups } of laneTitles) {
      const on = !hiddenTypes.has(l.type);
      const [x, y] = screen(l.x - 12, l.top + 48, 0, w, h);
      el.style.display = on ? '' : 'none';
      el.style.transform = `translate(${x}px, ${y}px) translate(0,-50%)`;
      for (const g of groups) {
        const [gx, gy] = screen(l.x - 12, g.y + 26, 0, w, h);
        g.el.style.display = on ? '' : 'none';
        g.el.style.transform = `translate(${gx}px, ${gy}px) translate(0,-50%)`;
      }
    }
    for (const i of labelSet) {
      const el = labels[i];
      const r = radius(N[i]);
      const [x, y, z] = screen(pos[i].x + r * 1.15 + 3, pos[i].y, pos[i].z, w, h);
      el.style.transform = `translate(${x}px, ${y}px) translate(0,-50%)`;
      if (z > 1) el.style.visibility = 'hidden';
    }
    if (frame % 6 !== 0) return;
    const placed = [];
    for (const i of labelSet) { // izabrani prvi: uvek pobeđuje
      const el = labels[i];
      v3.copy(pos[i]).project(camera);
      if (v3.z > 1) { el.style.visibility = 'hidden'; continue; }
      const r = el.getBoundingClientRect();
      const clash = placed.some((b) => r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top);
      const show = i === selected || !clash;
      el.style.visibility = show ? 'visible' : 'hidden';
      if (show) placed.push(r);
    }
  }

  // ---------------------------------------------------------------- HUD: pretraga, filter, legenda
  const counts = {};
  N.forEach((n) => (counts[n.type] = (counts[n.type] ?? 0) + 1));
  const types = graph.types.filter((t) => counts[t]);
  $('ag-types').innerHTML =
    '<div class="ag-all"><button type="button" data-all="1">Sve</button><button type="button" data-all="0">Ništa</button></div>' +
    types.map((t) => `<label><input type="checkbox" value="${t}" checked><span class="ag-dot" style="--c:${TYPES[t].color}"></span>${TYPES[t].label}<small>${counts[t]}</small></label>`).join('');
  const syncFilter = () => { $('ag-filter').classList.toggle('partial', hiddenTypes.size > 0); recompute(); };
  $('ag-types').addEventListener('change', (e) => { const t = e.target.value; if (e.target.checked) hiddenTypes.delete(t); else hiddenTypes.add(t); syncFilter(); });
  $('ag-types').addEventListener('click', (e) => {
    const b = e.target.closest('[data-all]'); if (!b) return;
    const on = b.dataset.all === '1';
    $('ag-types').querySelectorAll('input').forEach((i) => { i.checked = on; if (on) hiddenTypes.delete(i.value); else hiddenTypes.add(i.value); });
    syncFilter();
  });
  document.addEventListener('click', (e) => { if (!e.target.closest('#ag-filter')) $('ag-filter').open = false; });

  $('ag-legend').innerHTML =
    `<div class="row">${types.map((t) => `<span><span class="ag-dot" style="--c:${TYPES[t].color}"></span>${TYPES[t].label}</span>`).join('')}</div>` +
    `<div class="row"><span><i class="grad"></i>smer veze: od izvora ka cilju</span><span><b class="flow-in">●</b> ulaz <b class="flow-out">●</b> izlaz</span><span>veličina = broj veza</span><span>klik na čvor = fokus</span><span>2D/3D = pogled</span></div>` +
    `<div class="meta">${N.length} čvorova · ${E.length} veza · generisano ${esc(graph.generatedAt.slice(0, 16).replace('T', ' '))}${graph.repo?.commit ? ` · ${esc(graph.repo.commit)}` : ''} · osvežavanje: npm run graph</div>`;

  const qEl = $('ag-q'), res = $('ag-res');
  let hits = [], hi = 0;
  function renderHits() {
    if (!query.trim()) { res.hidden = true; return; }
    const q = query.trim().toLowerCase();
    hits = [...N.keys()].filter((i) => N[i].name.toLowerCase().includes(q) || (N[i].filePath ?? '').toLowerCase().includes(q)).slice(0, 12);
    hi = 0;
    res.innerHTML = hits.map((i, k) => `<li data-i="${i}" class="${k === 0 ? 'on' : ''}"><span class="ag-dot" style="--c:${TYPES[N[i].type].color}"></span>${esc(N[i].name)}<small>${TYPES[N[i].type].label}</small></li>`).join('') || '<li style="cursor:default;color:var(--text-faint)">Nema rezultata</li>';
    res.hidden = false;
  }
  qEl.addEventListener('input', () => { query = qEl.value; renderHits(); recompute(); });
  qEl.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length); res.querySelectorAll('li').forEach((li, k) => li.classList.toggle('on', k === hi)); }
    if (e.key === 'Enter' && hits.length) { select(hits[hi]); res.hidden = true; qEl.blur(); }
    if (e.key === 'Escape') { qEl.value = ''; query = ''; renderHits(); recompute(); qEl.blur(); }
  });
  res.addEventListener('mousedown', (e) => { const li = e.target.closest('[data-i]'); if (li) { e.preventDefault(); select(+li.dataset.i); res.hidden = true; } });
  qEl.addEventListener('blur', () => setTimeout(() => (res.hidden = true), 120));
  document.addEventListener('keydown', (e) => {
    if (e.key === '/' && document.activeElement !== qEl && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName ?? '')) { e.preventDefault(); e.stopPropagation(); qEl.focus(); qEl.select(); }
    if (e.key === 'Escape' && document.activeElement !== qEl && selected >= 0) select(-1);
  }, true);
  $('ag-reset').onclick = () => { select(-1); frameAll(); };
  if ($('ag-view')) $('ag-view').onclick = () => setMode(mode === '3d' ? 'flat' : '3d');

  // ---------------------------------------------------------------- panel
  let liveData = {};
  live.then((d) => { liveData = d || {}; if (selected >= 0) renderPanel(); });
  function linkRow(k, dirIn) {
    const e = E[k];
    const other = dirIn ? e.s : e.t;
    const n = N[other];
    return `<li class="${dirIn ? 'in' : 'out'}" data-i="${other}" title="${esc(e.label)}"><span class="dir">${dirIn ? '←' : '→'}</span><span class="ag-dot" style="--c:${TYPES[n.type].color}"></span>${esc(n.name)}<em>${esc(REL[e.relationType] ?? e.relationType)}</em></li>`;
  }
  function renderPanel() {
    const p = $('ag-panel');
    if (selected < 0) { p.hidden = true; viewOffset(); return; }
    const n = N[selected];
    const m = n.metadata ?? {};
    const meta = [['Model', m.model], ['Pokretanje', (m.triggers ?? []).join(', ')], ['Gde radi', m.where], ['Zakazani zadatak', m.scheduledTask], ['Funkcija', m.handler], ['Transport', m.transport]].filter(([, v]) => v);
    const lv = liveData[n.id] ?? [];
    p.innerHTML = `
      <header><div>
        <div class="ag-kicker"><span class="ag-dot" style="--c:${TYPES[n.type].color}"></span>${TYPES[n.type].label}</div>
        <h2>${esc(n.name)}</h2><p>${esc(n.description)}</p>
      </div><button type="button" class="ag-x" id="ag-close" aria-label="Zatvori">×</button></header>
      ${n.filePath ? `<div class="ag-sec"><h3>Fajl u repou</h3><code class="ag-path">${esc(n.filePath)}</code></div>` : ''}
      ${meta.length ? `<div class="ag-sec"><h3>Podešavanja</h3><dl class="ag-kv">${meta.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : ''}
      ${lv.length ? `<div class="ag-sec"><h3>Uživo iz baze</h3><dl class="ag-kv ag-live">${lv.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></div>` : ''}
      <div class="ag-sec"><h3>Ulazne veze · ${inOf[selected].length}</h3>${inOf[selected].length ? `<ul class="ag-links">${inOf[selected].map((k) => linkRow(k, true)).join('')}</ul>` : '<p>Nema.</p>'}</div>
      <div class="ag-sec"><h3>Izlazne veze · ${outOf[selected].length}</h3>${outOf[selected].length ? `<ul class="ag-links">${outOf[selected].map((k) => linkRow(k, false)).join('')}</ul>` : '<p>Nema.</p>'}</div>
      ${n.instructions ? `<div class="ag-sec"><h3>Instrukcije (sažetak)</h3><pre class="ag-instr">${esc(n.instructions)}</pre></div>` : ''}`;
    p.hidden = false;
    p.scrollTop = 0;
    $('ag-close').onclick = () => select(-1);
    p.querySelectorAll('.ag-links [data-i]').forEach((li) => (li.onclick = () => select(+li.dataset.i)));
    viewOffset();
  }

  function select(i) {
    selected = i;
    recompute();
    renderPanel();
    if (i >= 0) {
      const narrow = root.clientWidth <= 760 ? 1.35 : 1;
      flyTo(pos[i], fitDist() * 0.55 * narrow);
    }
  }

  // ---------------------------------------------------------------- klik (raycast na InstancedMesh)
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
  canvas.addEventListener('pointerup', (e) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObject(nodeMesh).find((h) => vis[h.instanceId] > 0.5);
    select(hit ? hit.instanceId : -1);
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, camera);
    canvas.style.cursor = ray.intersectObject(nodeMesh).some((h) => vis[h.instanceId] > 0.5) ? 'pointer' : '';
  });

  // ---------------------------------------------------------------- veličina
  function resize() {
    const w = root.clientWidth, h = root.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    controls.maxDistance = fitDist() * 3;
    viewOffset();
  }
  new ResizeObserver(resize).observe(root);
  resize();

  // ---------------------------------------------------------------- petlja
  const clock = new THREE.Clock();
  let frame = 0, t = 0;
  function tick() {
    const dt = Math.min(0.05, clock.getDelta());
    t += dt;
    const k = 1 - Math.exp(-7 * dt); // glatki prelazi stanja

    // kamera
    if (flying) {
      const s = 1 - Math.exp(-4.5 * dt);
      controls.target.lerp(goal, s);
      const dir = camera.position.clone().sub(controls.target).normalize();
      if (turning > 0) { dir.lerp(viewDir(), s * 1.4).normalize(); turning = dir.angleTo(viewDir()) > 0.002 ? 1 : 0; }
      else if (mode !== '3d') dir.copy(viewDir()); // 2D: uvek tačno spreda, i dok se kamera pomera ka čvoru
      camera.position.lerp(controls.target.clone().add(dir.setLength(goalDist)), s);
      if (!turning && controls.target.distanceTo(goal) < 0.5 && Math.abs(camera.position.distanceTo(controls.target) - goalDist) < 1) flying = false;
    }
    controls.update();

    // čvorovi
    for (let i = 0; i < N.length; i++) {
      vis[i] += (visT[i] - vis[i]) * k;
      lit[i] += (litT[i] - lit[i]) * k;
      selAmt[i] += (selT[i] - selAmt[i]) * k;
      const s = radius(N[i]) * vis[i] * (0.82 + 0.18 * lit[i]) * (1 + 0.45 * selAmt[i]);
      M.makeScale(s, s, s).setPosition(pos[i]);
      nodeMesh.setMatrixAt(i, M);
      C.copy(baseCol[i]).lerp(DIMC, (1 - lit[i]) * 0.78).lerp(WHITE, selAmt[i] * 0.55);
      nodeMesh.setColorAt(i, C);
    }
    LANES.forEach((l, li) => (laneMesh[li].visible = !hiddenTypes.has(l.type)));
    nodeMesh.instanceMatrix.needsUpdate = true;
    nodeMesh.instanceColor.needsUpdate = true;

    // sjaj izabranog
    const gTarget = selected >= 0 ? 0.9 : 0;
    glow.material.opacity += (gTarget - glow.material.opacity) * k;
    if (selected >= 0) {
      glow.position.copy(pos[selected]);
      const gs = radius(N[selected]) * (7 + 0.6 * Math.sin(t * 1.6) * (reduced ? 0 : 1));
      glow.scale.set(gs, gs, 1);
      glow.material.color.set(TYPES[N[selected].type].color);
    }

    // veze: prelaz boje izvor → cilj; istaknute ulazne (ćilibar) i izlazne (cijan)
    for (let e = 0; e < E.length; e++) {
      eAmt[e] += (eAmtT[e] - eAmt[e]) * k;
      const a = eAmt[e];
      const ed = E[e];
      const head = a > 1 ? (ed.t === selected ? IN_HEAD : OUT_HEAD) : HEAD;
      const f = Math.min(1, a);
      const boost = Math.max(0, a - 1);
      C.copy(TAIL).lerp(DIMC, 1 - f).lerp(head, boost * 0.35);
      C2.copy(HEAD).lerp(head, boost).lerp(DIMC, 1 - f).lerp(WHITE, boost * 0.12);
      for (let j = 0; j < SEG; j++) {
        C3.copy(C).lerp(C2, j / SEG); eCol.set([C3.r, C3.g, C3.b], (e * SEG + j) * 6);
        C3.copy(C).lerp(C2, (j + 1) / SEG); eCol.set([C3.r, C3.g, C3.b], (e * SEG + j) * 6 + 3);
      }
    }
    eGeo.attributes.color.needsUpdate = true;

    // čestice: teku od izvora ka cilju po vezama izabranog čvora
    const pTarget = flow.length ? 1 : 0;
    pMat.opacity += (pTarget - pMat.opacity) * k;
    let p = 0;
    const speed = reduced ? 0.08 : 0.32;
    for (const fl of flow) {
      const col = fl.dirIn ? IN_HEAD : OUT_HEAD;
      for (let j = 0; j < PER_EDGE && p < MAXP; j++, p++) {
        const u = (t * speed + j / PER_EDGE + (fl.k % 13) * 0.071) % 1;
        bez(fl.k, u, v3p);
        pPos.set([v3p.x, v3p.y, v3p.z + 1], p * 3);
        const fade = Math.sin(Math.PI * u); // tiho se pojavi i nestane
        pCol.set([col.r * fade, col.g * fade, col.b * fade], p * 3);
      }
    }
    pGeo.setDrawRange(0, p);
    pGeo.attributes.position.needsUpdate = true;
    pGeo.attributes.color.needsUpdate = true;

    renderer.render(scene, camera);
    placeLabels(frame++);
    requestAnimationFrame(tick);
  }
  controls.enableRotate = mode === '3d';
  if ($('ag-view')) { $('ag-view').textContent = mode === '3d' ? '2D' : '3D'; $('ag-view').title = mode === '3d' ? 'Ravan pogled (2D)' : 'Nagnut pogled (3D)'; }
  controls.target.copy(fitTarget()); goal.copy(controls.target);
  camera.position.copy(controls.target).add(viewDir().multiplyScalar(fitDist()));
  goalDist = fitDist();
  recompute();
  requestAnimationFrame(tick);
  // Direktan link na čvor: /how/spatial#tool:add_job
  const fromHash = decodeURIComponent(location.hash.slice(1));
  if (idx.has(fromHash)) setTimeout(() => select(idx.get(fromHash)), 400);
  window.addEventListener('hashchange', () => { const h = decodeURIComponent(location.hash.slice(1)); if (idx.has(h)) select(idx.get(h)); });
}

main();
