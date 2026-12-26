// STAR priče kao Cover Flow (25.12.2026): jedna priča u sredini, susedne vire sa strane.
// Idu ukrug (od tri priče naviše), pa su obe strane uvek pune. Prevlačenje mišem ili prstom, točkić, strelice, klik na susednu ili broj ispod. Bez JavaScript-a priče stoje jedna do druge i skroluju se.
(function () {
  'use strict';
  function init(root) {
    if (root._cf) return; root._cf = 1;
    var stage = root.querySelector('.cf-s'), cards = [].slice.call(root.querySelectorAll('[data-cf-c]')), dots = [].slice.call(root.querySelectorAll('[data-cf-i]'));
    if (!cards.length) return;
    var N = cards.length, ring = N > 2;
    var mod = function (n) { return ((n % N) + N) % N; };
    var at = 0, pos = 0, w = 0, drag = null, raf = 0, entered = 0, pageScroll = 0, acc = 0, lock = 0;
    var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    root.classList.add('js');

    function size() {
      w = cards[0].offsetWidth;
      var h = 0; cards.forEach(function (c) { h = Math.max(h, c.offsetHeight); });
      stage.style.height = h + 'px';
      draw(pos);
    }
    function draw(p) {
      pos = p;
      cards.forEach(function (c, i) {
        var d = i - p;
        if (ring) { d = ((d % N) + N) % N; if (d > N / 2) d -= N; }
        var edge = ring ? N / 2 : 9, a = Math.min(Math.abs(d), 3), s = d < 0 ? -1 : 1, near = Math.min(a, 1);
        var x = s * (near * w * 0.72 + Math.max(0, a - 1) * w * 0.2);
        c.style.transform = 'translateX(calc(-50% + ' + x.toFixed(1) + 'px)) translateZ(' + (-near * 170).toFixed(0) + 'px) rotateY(' + (-s * near * 42).toFixed(1) + 'deg)';
        c.style.zIndex = String(100 - Math.round(a * 10));
        c.style.opacity = a > 2.6 || a > edge - 0.12 ? '0' : '1';
        c.style.setProperty('--sh', (near * 0.62).toFixed(2));
        c.style.visibility = a > 2.8 ? 'hidden' : 'visible';
      });
    }
    function glide(to) {
      cancelAnimationFrame(raf);
      if (still) { draw(to); return; }
      var from = pos, t0 = performance.now(), ms = 260 + Math.min(240, Math.abs(to - from) * 90);
      (function step(t) {
        var k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
        draw(from + (to - from) * e);
        if (k < 1) raf = requestAnimationFrame(step);
      })(t0);
    }
    function mark(n) {
      if (n === at) return;
      at = n;
      if (window.jsTap) window.jsTap('tick');
      cards.forEach(function (c, i) { c.classList.toggle('on', i === n); });
      dots.forEach(function (d, i) { d.classList.toggle('on', i === n); if (i === n) { var b = d.parentNode; b.scrollLeft = d.offsetLeft - b.clientWidth / 2 + d.offsetWidth / 2; } });
    }
    /** Na priču n, kraćim putem. */
    function go(n) {
      if (!ring) { n = Math.max(0, Math.min(N - 1, n)); mark(n); glide(n); return; }
      var k = mod(n), d = k - mod(Math.round(pos)); if (d > N / 2) d -= N; else if (d < -N / 2) d += N;
      mark(k); glide(Math.round(pos) + d);
    }

    stage.addEventListener('pointerdown', function (e) {
      if (e.button > 0 || (e.target.closest && e.target.closest('footer button'))) return;
      drag = { x: e.clientX, y: e.clientY, p: pos, moved: false, id: e.pointerId, t: Date.now() };
      cancelAnimationFrame(raf);
    });
    window.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      var dx = e.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) < 7) return;
        if (Math.abs(e.clientY - drag.y) > Math.abs(dx)) { drag = null; return; }
        drag.moved = true; root.classList.add('grab');
        try { stage.setPointerCapture(e.pointerId); } catch (x) { /* bez hvatanja */ }
      }
      var p = drag.p - dx / (w * 0.62), max = N - 1;
      if (!ring) { if (p < 0) p = p / 3; else if (p > max) p = max + (p - max) / 3; }
      draw(p);
      mark(ring ? mod(Math.round(p)) : Math.max(0, Math.min(max, Math.round(p))));
    });
    function up(e) {
      if (!drag || e.pointerId !== drag.id) return;
      var d = drag, dx = e.clientX - d.x; drag = null; root.classList.remove('grab');
      if (d.moved) {
        root._skip = Date.now();
        var start = ring ? mod(Math.round(d.p)) : Math.round(d.p), fast = Date.now() - d.t < 320 && Math.abs(dx) > 28;
        go(fast && at === start ? start + (dx < 0 ? 1 : -1) : at);
      } else go(at);
    }
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);

    root.addEventListener('click', function (e) {
      var c = e.target.closest && e.target.closest('[data-cf-c]'), b = e.target.closest && e.target.closest('[data-cf-go]'), i = e.target.closest && e.target.closest('[data-cf-i]');
      if (b) { go(at + Number(b.getAttribute('data-cf-go'))); return; }
      if (i) { go(Number(i.getAttribute('data-cf-i'))); return; }
      if (Date.now() - (root._skip || 0) < 250) { e.preventDefault(); return; }
      if (c && cards.indexOf(c) !== at) { e.preventDefault(); go(cards.indexOf(c)); return; }
      if (c) c.dispatchEvent(new CustomEvent('cf:open', { bubbles: true, detail: { x: e.clientX, y: e.clientY } }));
    });
    root.addEventListener('keydown', function (e) {
      if (e.target.closest && e.target.closest('input,textarea')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); go(at + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(at - 1); }
      else if (e.key === 'Enter' && e.target === root) { e.preventDefault(); cards[at].dispatchEvent(new CustomEvent('cf:open', { bubbles: true, detail: {} })); }
      else if (e.key === 'Home') { e.preventDefault(); go(0); }
      else if (e.key === 'End') { e.preventDefault(); go(N - 1); }
    });
    // Točkić dok je miš iznad priča. Ako strana već klizi ispod miša, ne otima joj skrol; na kraju spiska strana nastavlja.
    stage.addEventListener('pointerenter', function () { entered = Date.now(); });
    window.addEventListener('scroll', function () { pageScroll = Date.now(); }, { passive: true });
    stage.addEventListener('wheel', function (e) {
      var side = Math.abs(e.deltaX) > Math.abs(e.deltaY), d = side ? e.deltaX : e.deltaY, now = Date.now();
      if (!side && (now - entered < 250 || now - pageScroll < 350)) return;
      if (!(side && ring) && ((d > 0 && at === N - 1) || (d < 0 && at === 0))) { acc = 0; return; }
      e.preventDefault();
      if (now < lock) return;
      acc += d;
      if (Math.abs(acc) > 36) { go(at + (acc > 0 ? 1 : -1)); acc = 0; lock = now + 260; }
    }, { passive: false });

    if (window.jsHx) root.querySelectorAll('[data-cf-go]').forEach(function (b) { window.jsHx(b, function () { go(at + Number(b.getAttribute('data-cf-go'))); }); });
    window.addEventListener('resize', size);
    var first = cards.findIndex(function (c) { return c.getAttribute('data-prica') === root.getAttribute('data-cf-at'); });
    if (first > 0) { pos = first; mark(first); }
    size();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(size);
  }
  function all() { document.querySelectorAll('[data-cf]').forEach(init); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
  document.addEventListener('js:swapped', all);
})();
