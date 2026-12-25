// Vibracija na dodir (25.12.2026). Android: kratak otkucaj na dodir i kad vodoravno prevlačenje pređe na sledeću stavku.
// iPhone: Safari ne dozvoljava vibraciju iz koda. Od iOS-a 26.5 otkucaj postoji samo kad prst stvarno dodirne sistemski
// prekidač, pa jsHx(el, radnja) preko dugmeta stavlja providan prekidač. Zato na iPhone-u nema otkucaja za skrol i prevlačenje.
// Isključuje se u Podešavanjima, po uređaju (localStorage js-haptika).
(function () {
  'use strict';
  var KEY = 'js-haptika';
  var off = function () { try { return localStorage.getItem(KEY) === '0'; } catch (e) { return false; } };
  var touch = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches);
  var can = touch && typeof navigator.vibrate === 'function';
  var hasSwitch = 'switch' in document.createElement('input');
  var last = 0;

  /** Otkucaj. t: 'tick' (prelaz na sledeće), 'tap' (dodir), 'ok' (gotovo). */
  window.jsTap = function (t) {
    if (!can || off()) return;
    var now = Date.now();
    if (t === 'tick' && now - last < 45) return;
    last = now;
    try { navigator.vibrate(t === 'ok' ? [10, 40, 14] : t === 'tick' ? 6 : 10); } catch (e) { /* bez vibracije */ }
  };

  /** Na iPhone-u dugme dobija providan sistemski prekidač, pa dodir ima otkucaj. Radnja je ista kao za klik. */
  window.jsHx = function (el, run) {
    if (!touch || can || !hasSwitch || off() || el.querySelector('.hx')) return;
    var i = document.createElement('input');
    i.type = 'checkbox'; i.setAttribute('switch', ''); i.className = 'hx'; i.tabIndex = -1; i.setAttribute('aria-hidden', 'true');
    i.addEventListener('click', function (e) { e.stopPropagation(); run(e); });
    if (getComputedStyle(el).position === 'static') el.style.position = 'relative';
    el.appendChild(i);
  };

  if (can) {
    document.addEventListener('click', function (e) { if (e.isTrusted && e.target.closest && e.target.closest('a,button,summary,label,select,[role="button"]')) window.jsTap('tap'); }, true);
    // Vodoravni skrol: otkucaj kad sredina pređe na sledeću stavku.
    document.addEventListener('scroll', function (e) {
      var b = e.target;
      if (!b || b.nodeType !== 1 || b.scrollWidth <= b.clientWidth + 4 || b.scrollLeft === b._hl) return;
      b._hl = b.scrollLeft;
      var mid = b.getBoundingClientRect().left + b.clientWidth / 2, k = b.children, n = -1;
      for (var i = 0; i < k.length; i++) { var r = k[i].getBoundingClientRect(); if (r.left <= mid) n = i; }
      if (b._hn != null && b._hn !== n) window.jsTap('tick');
      b._hn = n;
    }, { capture: true, passive: true });
    // Kraj i početak strane.
    var edge = 0;
    window.addEventListener('scroll', function () {
      var h = document.documentElement, at = window.scrollY <= 0 ? -1 : window.scrollY + window.innerHeight >= h.scrollHeight - 2 ? 1 : 0;
      if (at !== edge) { edge = at; if (at) window.jsTap('tick'); }
    }, { passive: true });
  }

  // Podešavanja: prekidač po uređaju. Na iPhone-u je sistemski, pa je i sam proba.
  function setup() {
    document.querySelectorAll('[data-haptika]').forEach(function (i) {
      i.setAttribute('switch', '');
      i.checked = !off();
      if (i._h) return; i._h = 1;
      i.addEventListener('change', function () { try { localStorage.setItem(KEY, i.checked ? '1' : '0'); } catch (e) { /* bez pamćenja */ } window.jsTap('ok'); });
    });
    document.querySelectorAll('[data-haptika-info]').forEach(function (p) {
      p.textContent = can ? 'Radi na dodir i kad prevlačiš u stranu.' : touch && hasSwitch ? 'iPhone dozvoljava otkucaj samo na dodir prekidača, ne i na skrol. Prebaci ovaj prekidač: ako osetiš otkucaj, radi.' : 'Ovaj uređaj nema vibraciju u browseru.';
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
  document.addEventListener('js:swapped', setup);
})();
