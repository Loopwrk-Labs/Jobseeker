// Ponuda: jednokratna animacija preko celog ekrana. Krug se puni kroz faze, pukne u oblike iz aplikacije,
// a crvena tačka padne iza imena firme (kao u logotipu; crveno = čeka tvoj odgovor). Vidi src/lib/offer.tsx.
(function () {
  'use strict';
  var open = null;
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');

  function seenHere(id) { try { return JSON.parse(localStorage.getItem('js-ponuda') || '[]').indexOf(id) >= 0; } catch (e) { return false; } }
  function remember(id) {
    try { var a = JSON.parse(localStorage.getItem('js-ponuda') || '[]'); a.push(id); localStorage.setItem('js-ponuda', JSON.stringify(a.slice(-50))); } catch (e) { /* privatni režim */ }
    fetch('/jobs/' + id + '/ponuda', { method: 'POST', credentials: 'same-origin', keepalive: true }).catch(function () {});
  }

  function close() {
    if (!open) return;
    var o = open; open = null;
    cancelAnimationFrame(o.raf); clearTimeout(o.t);
    o.el.classList.add('out');
    document.documentElement.classList.remove('pon-on');
    setTimeout(function () { o.el.remove(); }, 320);
    if (o.back && o.back.focus) o.back.focus({ preventScroll: true });
  }

  // Oblici: krugovi faza (četvrt, pola, tri četvrti, pun), prsten, kapsula, šrafirana kapsula, tačka.
  function draw(g, p, ink) {
    var r = p.r;
    g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.globalAlpha = p.o; g.fillStyle = g.strokeStyle = ink; g.lineWidth = Math.max(1.5, r * 0.2);
    if (p.k < 4) {
      g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.stroke();
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, r * 0.62, -1.5708, -1.5708 + 1.5708 * (p.k + 1)); g.closePath(); g.fill();
    } else if (p.k === 4) { g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.stroke(); }
    else if (p.k === 7) { g.beginPath(); g.arc(0, 0, r * 0.45, 0, 6.2832); g.fill(); }
    else {
      var w = r * 3, h = r * 1.15; g.beginPath(); g.roundRect(-w / 2, -h / 2, w, h, h / 2);
      if (p.k === 5) g.fill();
      else { g.stroke(); g.clip(); g.lineWidth = 1.4; g.beginPath(); for (var i = -w; i < w; i += 5) { g.moveTo(i, h); g.lineTo(i + h * 1.4, -h); } g.stroke(); }
    }
    g.restore();
  }
  function burst(o) {
    var c = o.el.querySelector('canvas'), g = c.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1), W = innerWidth, H = innerHeight;
    if (!g || !g.roundRect) return;
    c.width = W * dpr; c.height = H * dpr; g.scale(dpr, dpr);
    var m = o.el.querySelector('.pon-m svg').getBoundingClientRect(), cx = m.left + m.width / 2, cy = m.top + m.height / 2;
    var ink = getComputedStyle(o.el).color, small = W < 700, n = small ? 64 : 120, ps = [], last = 0, born = 0, force = Math.min(1250, Math.max(720, Math.hypot(W, H) * 0.72));
    for (var i = 0; i < n; i++) {
      var a = (i / n) * 6.2832 + Math.random() * 0.4, v = force * (0.35 + Math.random() * 0.75);
      ps.push({ x: cx, y: cy, vx: Math.cos(a) * v, vy: Math.sin(a) * v - force * 0.22, a: Math.random() * 6.28, s: (Math.random() - 0.5) * 9, r: (small ? 5 : 6) + Math.random() * (small ? 7 : 11), k: i % 8, o: 1, f: 0.45 + Math.random() * 0.55 });
    }
    (function frame(t) {
      if (!last) last = born = t;
      var dt = Math.min(0.034, (t - last) / 1000), age = (t - born) / 1000, alive = false; last = t;
      g.clearRect(0, 0, W, H);
      ps.forEach(function (p) {
        var drag = Math.pow(0.18, dt);
        p.vx *= drag; p.vy = p.vy * drag + 520 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.s * dt; p.s *= Math.pow(0.6, dt);
        p.o = p.f * Math.max(0, Math.min(1, (4.2 - age) / 1.4));
        if (p.o > 0.01 && p.y < H + 60) { alive = true; draw(g, p, ink); }
      });
      if (alive && open === o) o.raf = requestAnimationFrame(frame); else g.clearRect(0, 0, W, H);
    })(performance.now());
  }

  function play(el) {
    var id = el.getAttribute('data-ponuda'), trial = id === 'proba';
    if (open || (!trial && seenHere(id))) { el.remove(); return; }
    if (!trial) remember(id);
    var link = el.querySelector('a.btn');
    if (link && link.pathname === location.pathname) link.remove();
    document.body.appendChild(el);
    var o = open = { el: el, raf: 0, t: 0, back: document.activeElement };
    el.hidden = false;
    document.documentElement.classList.add('pon-on');
    var x = el.querySelector('[data-pon-x]');
    x.onclick = close;
    x.focus({ preventScroll: true });
    if (still && still.matches) { el.classList.add('mir'); return; }
    el.classList.add('go');
    o.t = setTimeout(function () { if (open === o) burst(o); }, 2350);
  }
  document.addEventListener('keydown', function (e) {
    if (!open) return;
    if (e.key === 'Escape') { e.stopImmediatePropagation(); close(); }
    else if (e.key === 'Tab') { // fokus ostaje u prozoru
      var f = open.el.querySelectorAll('a.btn,button'), i = [].indexOf.call(f, document.activeElement);
      e.preventDefault(); f[(i + (e.shiftKey ? f.length - 1 : 1)) % f.length].focus();
    }
  }, true);

  function look() {
    var all = document.querySelectorAll('#main [data-ponuda]');
    if (!all.length) return;
    var el = all[0];
    // U pozadini se ne pušta: čeka da korisnik stvarno gleda.
    if (document.hidden) { document.addEventListener('visibilitychange', function once() { if (!document.hidden) { document.removeEventListener('visibilitychange', once); look(); } }); return; }
    setTimeout(function () { play(el); }, 450);
  }
  document.addEventListener('js:swapped', look);
  look();
})();
