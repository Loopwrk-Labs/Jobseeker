// Mini Dock (25.12.2026): slot na kartici se na prelaz mišem ili dodir otvori u traku sa svim oznakama oglasa.
// Oznake stižu sa servera u sakrivenom .dk unutar slota (src/modules/jobs/card.tsx), a ikonice iz IconSprite na strani.
// Traka lebdi iznad table (ništa se ne pomera). Klik na ikonicu otvara oglas, kao i klik na karticu.
(function () {
  'use strict';
  var dock = null, label = null, slot = null, items = [], cur = -1, wait = 0, byTouch = false;
  var still = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var NS = 'http://www.w3.org/2000/svg';

  function icon(n) {
    var s = document.createElementNS(NS, 'svg'), u = document.createElementNS(NS, 'use');
    u.setAttribute('href', '#i-' + n); s.appendChild(u); s.setAttribute('aria-hidden', 'true');
    return s;
  }
  function close() {
    clearTimeout(wait);
    if (dock) dock.remove();
    if (label) label.remove();
    if (slot) { slot.classList.remove('on'); slot.setAttribute('aria-expanded', 'false'); }
    dock = label = slot = null; items = []; cur = -1;
  }
  function later() { clearTimeout(wait); wait = setTimeout(close, 140); }

  function open(s, touch) {
    clearTimeout(wait);
    if (slot === s) return;
    close();
    var src = s.querySelectorAll('.dk>span');
    if (!src.length) return;
    slot = s; byTouch = !!touch;
    s.classList.add('on'); s.setAttribute('aria-expanded', 'true');
    dock = document.createElement('div'); dock.className = 'dock'; dock.setAttribute('role', 'group'); dock.setAttribute('aria-label', 'Oznake oglasa');
    label = document.createElement('div'); label.className = 'dock-l'; label.setAttribute('role', 'status');
    src.forEach(function (x) {
      var i = document.createElement('i'); i.className = 'di';
      i.appendChild(icon(x.getAttribute('data-i')));
      if (x.getAttribute('data-t')) { var d = document.createElement('b'); d.className = x.getAttribute('data-t'); i.appendChild(d); }
      i._n = x.textContent; i._x = x.getAttribute('data-x') || ''; i._p = x.hasAttribute('data-pii');
      dock.appendChild(i); items.push(i);
    });
    document.body.appendChild(dock); document.body.appendChild(label);
    var r = s.getBoundingClientRect(), w = dock.offsetWidth, h = dock.offsetHeight;
    var below = r.top - h - 52 < 8;
    // Najvažnija oznaka stoji iznad slota, ostale idu u stranu gde ima mesta.
    var left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    dock.style.left = left + 'px';
    dock.style.top = (below ? r.bottom + 4 : r.top - h - 4) + 'px';
    dock.style.setProperty('--ox', (r.left + r.width / 2 - left) + 'px');
    dock.classList.toggle('dn', below);
    dock._below = below;
    pick(0);
    void dock.offsetWidth;
    dock.classList.add('on');
  }
  function pick(n) {
    if (n === cur || !items[n]) return;
    if (cur >= 0 && window.jsTap) window.jsTap('tick');
    cur = n;
    items.forEach(function (x, i) { x.classList.toggle('on', i === n); });
    var it = items[n];
    label.textContent = it._n;
    label.toggleAttribute('data-pii', it._p);
    if (it._x) { var t = document.createElement('span'); t.textContent = it._x; label.appendChild(t); }
    var d = dock.getBoundingClientRect(), x = dock.offsetLeft + it.offsetLeft + it.offsetWidth / 2, w = label.offsetWidth;
    label.style.left = Math.min(Math.max(8, x - w / 2), window.innerWidth - w - 8) + 'px';
    label.style.top = (dock._below ? dock.offsetTop + d.height + 20 : dock.offsetTop - label.offsetHeight - 20) + 'px';
  }
  /** Ikonice oko prsta ili miša se uvećaju, kao Dock na Macu. */
  function wave(x) {
    var best = 0, bd = 1e9;
    items.forEach(function (it, i) {
      var c = dock.offsetLeft + it.offsetLeft + it.offsetWidth / 2, d = Math.abs(x - c);
      if (d < bd) { bd = d; best = i; }
      if (!still.matches) it.style.setProperty('--s', (1 + 0.42 * Math.exp(-(d * d) / 1500)).toFixed(3));
    });
    pick(best);
  }
  var near = function (e, sel) { return e.target.closest ? e.target.closest(sel) : null; };

  document.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'touch' || document.documentElement.classList.contains('dragging')) return;
    var s = near(e, '.slot');
    if (s) open(s);
    else if (near(e, '.dock')) clearTimeout(wait);
    else if (dock && !byTouch) later();
  });
  document.addEventListener('pointermove', function (e) { if (dock && near(e, '.dock')) wave(e.clientX); });
  document.addEventListener('pointerdown', function (e) {
    if (near(e, '.slot')) { e.stopPropagation(); return; } // bez prevlačenja kartice
    if (near(e, '.dock')) { wave(e.clientX); return; }
    if (dock) close();
  }, true);
  document.addEventListener('click', function (e) {
    if (e.target.classList && e.target.classList.contains('hx')) return; // sistemski prekidač na iPhone-u: radnja ide iz jsHx
    var s = near(e, '.slot'), d = near(e, '.dock');
    if (s) {
      e.preventDefault(); e.stopPropagation();
      if (slot === s && byTouch) close(); else { if (slot === s) byTouch = true; else open(s, true); }
      return;
    }
    if (d) { var card = slot && slot.closest('a'); close(); if (card) card.click(); }
  }, true);
  document.addEventListener('keydown', function (e) {
    var s = near(e, '.slot');
    if (e.key === 'Escape' && dock) { e.stopPropagation(); close(); }
    else if (s && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); if (slot === s) close(); else open(s, true); }
    else if (dock && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { e.preventDefault(); pick((cur + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length); }
  }, true);
  window.addEventListener('scroll', function (e) { if (dock && e.target !== dock) close(); }, true);
  window.addEventListener('resize', close);
  document.addEventListener('js:swapped', close);

  // iPhone: dodir na slot ide preko sistemskog prekidača, da se oseti otkucaj.
  function hx() { if (window.jsHx) document.querySelectorAll('.board .slot').forEach(function (s) { window.jsHx(s, function () { if (slot === s) close(); else open(s, true); }); }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hx); else hx();
  document.addEventListener('js:swapped', hx);
})();
