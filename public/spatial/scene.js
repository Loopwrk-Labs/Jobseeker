// 3D scene: obsidian/titanium monolith, glass agent nodes with GLSL cores, fiber-optic edges,
// camera focus, picking and the post-processing chain. Pure rendering: state lives in store.js.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { coreShader, edgeShader, opticShader } from './shaders.js';

export const GROUP_COLOR = { agent: '#7cc4ff', tool: '#9df5c8', rules: '#c7a6ff', data: '#ffd27a', external: '#ff8fa8' };
const STATUS_COLOR = { idle: '#3d4a55', queued: '#ffd27a', running: '#7cc4ff', done: '#7cf3c4', error: '#ff6b8a' };

/** Hand-placed layout on the monolith (x, z): left = sourcing, centre = tracker, right = output. */
const LAYOUT = {
  groups: [-10.5, -3.2], scraper: [-6.4, -3.6], filter: [-2.2, -3.9], scorer: [2.0, -3.4], tracker: [3.6, 1.2],
  tailor: [8.4, -1.6], checks: [7.2, 4.2], outreach: [1.6, 5.6], gmail: [-8.6, 3.8], mail: [-3.6, 1.8],
};

export function createScene(canvas, store, hooks) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#05070a');
  scene.fog = new THREE.FogExp2('#05070a', 0.03);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 200);
  const HOME = { pos: new THREE.Vector3(0, 15.5, 20.5), target: new THREE.Vector3(0, 0.4, 0.6) };
  camera.position.copy(HOME.pos);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true; controls.dampingFactor = 0.07;
  controls.minDistance = 5; controls.maxDistance = 42; controls.maxPolarAngle = Math.PI * 0.47;
  controls.target.copy(HOME.target);

  // Key light + cool rim so the titanium reads as brushed metal, not plastic.
  const key = new THREE.DirectionalLight('#dfe9ff', 1.4); key.position.set(-8, 14, 6); scene.add(key);
  const rim = new THREE.DirectionalLight('#6fb6ff', 0.8); rim.position.set(10, 5, -10); scene.add(rim);
  scene.add(new THREE.AmbientLight('#0e141b', 0.6));

  // ---------------- monolith ----------------
  const mono = new THREE.Group(); scene.add(mono);
  const slab = new THREE.Mesh(
    new THREE.CylinderGeometry(1, 1, 0.55, 160, 1),
    new THREE.MeshPhysicalMaterial({ color: '#0a0c0f', metalness: 0.88, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.5, envMapIntensity: 0.55 }),
  );
  slab.scale.set(14.2, 1, 9.6); slab.position.y = -0.3; mono.add(slab);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 200), new THREE.MeshPhysicalMaterial({ color: '#9aa3ab', metalness: 1, roughness: 0.3 }));
  lip.rotation.x = -Math.PI / 2; lip.scale.set(14.2, 9.6, 1); lip.position.y = -0.02; mono.add(lip);
  // Etched circular conduits: thin emissive rings sunk into the obsidian.
  [0.92, 0.74, 0.55, 0.34].forEach((r, i) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.0025, r, 200), new THREE.MeshBasicMaterial({ color: '#4fa6ff', transparent: true, opacity: 0.09 + i * 0.015, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.scale.set(14.2, 9.6, 1); ring.position.y = 0.0; mono.add(ring);
  });

  // ---------------- nodes ----------------
  const nodeObjs = new Map();
  const pickables = [];
  for (const n of store.state.graph.nodes) {
    const [x, z] = LAYOUT[n.id] ?? [(Math.random() - 0.5) * 16, (Math.random() - 0.5) * 10];
    const g = new THREE.Group(); g.position.set(x, 1.25, z); scene.add(g);
    const color = new THREE.Color(GROUP_COLOR[n.group] ?? '#7cc4ff');
    const big = n.group === 'agent' ? 1 : 0.82;

    const coreMat = new THREE.ShaderMaterial({
      vertexShader: coreShader.vertex, fragmentShader: coreShader.fragment,
      uniforms: { uTime: { value: 0 }, uColor: { value: color }, uDeep: { value: color.clone().multiplyScalar(0.12) }, uDim: { value: 1 }, uEnergy: { value: 0 } },
    });
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.5 * big, 24), coreMat); g.add(core);

    const glassMat = new THREE.MeshPhysicalMaterial({
      color: '#d6e9f6', metalness: 0, roughness: 0.04, transmission: 1, thickness: 0.32, ior: 1.42,
      attenuationColor: new THREE.Color('#2a4152'), attenuationDistance: 5, clearcoat: 1, clearcoatRoughness: 0.04,
      specularIntensity: 0.6, envMapIntensity: 0.55, transparent: true, opacity: 1,
    });
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.72 * big, 64, 48), glassMat); g.add(shell);

    const tiMat = new THREE.MeshPhysicalMaterial({ color: '#5f666c', metalness: 1, roughness: 0.46, anisotropy: 0.8, envMapIntensity: 0.38, transparent: true, opacity: 1 });
    const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(0.86 * big, 0.045, 24, 128), tiMat);
    ringMesh.rotation.x = Math.PI / 2; g.add(ringMesh);
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.34 * big, 0.5 * big, 0.08, 64), tiMat);
    pedestal.position.y = -1.2; g.add(pedestal);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.1, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25 }));
    stem.position.y = -0.62; g.add(stem);

    const ledMat = new THREE.MeshBasicMaterial({ color: STATUS_COLOR[n.runtimeState.status] ?? STATUS_COLOR.idle, toneMapped: false });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), ledMat);
    led.position.set(0.86 * big, 0, 0); g.add(led);

    // Orbital telemetry arcs: partial rings on tilted planes, slowly precessing.
    const arcs = new THREE.Group(); g.add(arcs);
    const arcMat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, toneMapped: false, depthWrite: false });
    [[1.05, 1.9, 0.6], [1.18, 1.2, -0.9], [1.3, 0.7, 2.2]].forEach(([r, arc, tilt]) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r * big, 0.006, 6, 120, arc), arcMat);
      m.rotation.set(Math.PI / 2 + tilt * 0.25, tilt, 0); arcs.add(m);
    });

    const hit = new THREE.Mesh(new THREE.SphereGeometry(1.05 * big, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.id = n.id; g.add(hit); pickables.push(hit);

    nodeObjs.set(n.id, { group: g, core, coreMat, glassMat, tiMat, arcMat, ledMat, arcs, energy: 0, dim: 1, targetDim: 1, phase: Math.random() * 6 });
  }

  // ---------------- edges ----------------
  const edgeObjs = new Map();
  for (const e of store.state.graph.edges) {
    const a = nodeObjs.get(e.source)?.group.position, b = nodeObjs.get(e.target)?.group.position;
    if (!a || !b) continue;
    const mid = a.clone().lerp(b, 0.5); mid.y += 0.6 + a.distanceTo(b) * 0.12;
    const curve = new THREE.QuadraticBezierCurve3(a.clone(), mid, b.clone());
    const color = new THREE.Color(GROUP_COLOR[store.node(e.source)?.group] ?? '#7cc4ff').lerp(new THREE.Color('#9df5c8'), 0.35);
    const mat = new THREE.ShaderMaterial({
      vertexShader: edgeShader.vertex, fragmentShader: edgeShader.fragment,
      uniforms: { uTime: { value: 0 }, uColor: { value: color }, uDim: { value: 1 }, uActive: { value: e.active ? 1 : 0 }, uBurst: { value: -1 }, uSpeed: { value: 0.18 + Math.random() * 0.08 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 96, 0.035, 10, false), mat);
    scene.add(tube);
    edgeObjs.set(e.id, { mesh: tube, mat, curve, dim: 1, targetDim: 1, burstStart: -1, burstDur: 1 });
  }

  // ---------------- post-processing ----------------
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.5, 0.5, 0.86);
  composer.addPass(bloom);
  const optic = new ShaderPass(opticShader);
  composer.addPass(optic);
  composer.addPass(new OutputPass());

  // ---------------- camera focus (smooth tween) ----------------
  let tween = null;
  function flyTo(pos, target, ms = 950) {
    tween = { t0: performance.now(), ms, fromPos: camera.position.clone(), fromTarget: controls.target.clone(), pos, target };
  }
  function focus(id) {
    const o = nodeObjs.get(id);
    if (!o) { flyTo(HOME.pos.clone(), HOME.target.clone()); return; }
    const p = o.group.position;
    const dir = camera.position.clone().sub(controls.target).setY(0).normalize();
    // Keep the node left of centre: the Inspector panel covers the right side.
    const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize().multiplyScalar(-(canvas.clientWidth > 760 ? 2.4 : 0));
    const target = p.clone().add(right).add(new THREE.Vector3(0, canvas.clientWidth > 760 ? 0 : -1.4, 0));
    flyTo(target.clone().add(dir.multiplyScalar(8.6)).add(new THREE.Vector3(0, 4.6, 0)), target);
  }
  const ease = (t) => 1 - Math.pow(1 - t, 3);

  // ---------------- picking ----------------
  const ray = new THREE.Raycaster(); const ndc = new THREE.Vector2();
  let downAt = null;
  function pick(ev) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObjects(pickables.filter((m) => m.parent.visible), false)[0];
    return hit ? hit.object.userData.id : null;
  }
  canvas.addEventListener('pointerdown', (ev) => { downAt = [ev.clientX, ev.clientY]; });
  canvas.addEventListener('pointerup', (ev) => {
    if (!downAt || Math.hypot(ev.clientX - downAt[0], ev.clientY - downAt[1]) > 6) return; // drag, not click
    hooks.onPick(pick(ev));
  });
  canvas.addEventListener('pointermove', (ev) => {
    const id = pick(ev); canvas.classList.toggle('hover', !!id); store.hover(id);
  });

  // ---------------- dimming / visibility from state ----------------
  function applyState() {
    const st = store.state;
    const focusSet = st.selectedId ? store.neighbours(st.selectedId) : null;
    for (const n of st.graph.nodes) {
      const o = nodeObjs.get(n.id); if (!o) continue;
      o.group.visible = store.visible(n);
      const lit = (!focusSet || focusSet.has(n.id)) && store.matches(n);
      o.targetDim = lit ? 1 : 0.16;
      o.ledMat.color.set(STATUS_COLOR[n.runtimeState.status] ?? STATUS_COLOR.idle);
    }
    for (const e of st.graph.edges) {
      const o = edgeObjs.get(e.id); if (!o) continue;
      const vis = store.visible(store.node(e.source)) && store.visible(store.node(e.target));
      o.mesh.visible = vis;
      const lit = !st.selectedId || e.source === st.selectedId || e.target === st.selectedId;
      o.targetDim = lit ? 1 : 0.1;
      o.mat.uniforms.uActive.value = e.active ? 1 : 0;
    }
  }

  // ---------------- simulation hooks ----------------
  function pulseNode(id, energy = 1) { const o = nodeObjs.get(id); if (o) o.energy = Math.max(o.energy, energy); }
  function burstEdge(id, ms) { const o = edgeObjs.get(id); if (o) { o.burstStart = performance.now(); o.burstDur = ms; } }

  // ---------------- resize & loop ----------------
  function resize() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); composer.setSize(w, h); bloom.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas); resize();

  const clock = new THREE.Clock();
  const tmp = new THREE.Vector3();
  let running = true;
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) loop(); });
  function loop() {
    if (!running) return;
    requestAnimationFrame(loop);
    const t = clock.getElapsedTime(), now = performance.now();
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.ms), e = ease(k);
      camera.position.lerpVectors(tween.fromPos, tween.pos, e);
      controls.target.lerpVectors(tween.fromTarget, tween.target, e);
      if (k >= 1) tween = null;
    }
    controls.update();
    for (const [id, o] of nodeObjs) {
      o.dim += (o.targetDim - o.dim) * 0.12;
      o.energy *= 0.965;
      const hov = store.state.hoverId === id ? 0.35 : 0;
      o.coreMat.uniforms.uTime.value = t + o.phase;
      o.coreMat.uniforms.uDim.value = o.dim;
      o.coreMat.uniforms.uEnergy.value = o.energy + hov;
      o.glassMat.opacity = 0.35 + 0.65 * o.dim; o.tiMat.opacity = 0.3 + 0.7 * o.dim; o.arcMat.opacity = 0.35 * o.dim;
      o.arcs.rotation.y = t * 0.25 + o.phase; o.arcs.rotation.z = Math.sin(t * 0.3 + o.phase) * 0.15;
      o.core.rotation.y = t * 0.2;
      o.group.position.y = 1.25 + Math.sin(t * 0.8 + o.phase) * 0.06;
    }
    for (const [, o] of edgeObjs) {
      o.dim += (o.targetDim - o.dim) * 0.12;
      o.mat.uniforms.uTime.value = t; o.mat.uniforms.uDim.value = o.dim;
      o.mat.uniforms.uBurst.value = o.burstStart > 0 ? (now - o.burstStart) / o.burstDur : -1;
      if (o.burstStart > 0 && now - o.burstStart > o.burstDur * 1.25) o.burstStart = -1;
    }
    optic.uniforms.uTime.value = t;
    composer.render();
    hooks.onFrame?.();
  }
  requestAnimationFrame(loop); // first frame after createScene returns (app.js uses the returned API in onFrame)

  /** Screen position of a node (for the HTML labels). */
  function screenOf(id, out) {
    const o = nodeObjs.get(id); if (!o) return null;
    tmp.copy(o.group.position); tmp.y -= 1.55; tmp.project(camera);
    out.x = (tmp.x * 0.5 + 0.5) * canvas.clientWidth; out.y = (-tmp.y * 0.5 + 0.5) * canvas.clientHeight; out.behind = tmp.z > 1;
    return out;
  }
  function screenOfEdge(id, out) {
    const o = edgeObjs.get(id); if (!o) return null;
    o.curve.getPoint(0.5, tmp); tmp.project(camera);
    out.x = (tmp.x * 0.5 + 0.5) * canvas.clientWidth; out.y = (-tmp.y * 0.5 + 0.5) * canvas.clientHeight; out.behind = tmp.z > 1;
    return out;
  }

  return { applyState, focus, home: () => { store.select(null); flyTo(HOME.pos.clone(), HOME.target.clone()); }, pulseNode, burstEdge, screenOf, screenOfEdge, edgeDim: (id) => edgeObjs.get(id)?.dim ?? 1, nodeDim: (id) => nodeObjs.get(id)?.dim ?? 1 };
}
