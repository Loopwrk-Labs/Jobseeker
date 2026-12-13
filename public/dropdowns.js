(function () {
  'use strict';

  // Filter dropdowns (<details class="dd">): a click opens one, and moving the mouse away closes it,
  // so no second click is needed. A short delay lets the pointer cross the gap between the button and
  // the menu. Touch devices keep tap to open / tap to close.
  var DELAY = 250;

  function init() {
  document.querySelectorAll('details.dd:not([data-dd-init])').forEach(function (dd) {
    dd.setAttribute('data-dd-init', '');
    var timer = null;

    function cancel() {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    }

    dd.addEventListener('pointerenter', function (e) {
      if (e.pointerType === 'mouse') cancel();
    });

    dd.addEventListener('pointerleave', function (e) {
      if (e.pointerType !== 'mouse' || !dd.open) return;
      // Someone typing inside the menu (for example naming a saved view) must not lose it when the mouse drifts away.
      if (dd.contains(document.activeElement) && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
      cancel();
      timer = setTimeout(function () {
        dd.open = false;
        timer = null;
      }, DELAY);
    });

    // Opening one dropdown closes the others.
    dd.addEventListener('toggle', function () {
      if (!dd.open) return;
      document.querySelectorAll('details.dd[open]').forEach(function (other) {
        if (other !== dd) other.open = false;
      });
    });
  });
  }
  init();
  document.addEventListener('js:swapped', init);
})();

// Any open popover (filter dropdowns, the notification bell) closes on a click outside it or on Esc.
(function () {
  function closeAll(except) {
    document.querySelectorAll('details.dd[open], details.notif-pop[open]').forEach(function (d) { if (d !== except) d.open = false; });
  }
  document.addEventListener('click', function (e) { closeAll(e.target.closest && e.target.closest('details.dd, details.notif-pop')); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAll(null); });
})();

// Theme switch in the top bar: applies instantly, saves in the background, no page reload.
(function () {
  function mark() {
    var t = document.documentElement.getAttribute('data-theme') || 'auto';
    document.querySelectorAll('.theme-tg button').forEach(function (b) { b.classList.toggle('on', b.value === t); b.setAttribute('aria-pressed', b.value === t ? 'true' : 'false'); });
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.theme-tg button');
    if (!b) return;
    e.preventDefault();
    if (b.value === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', b.value);
    mark();
    var fd = new FormData(); fd.append('theme', b.value);
    fetch('/me/theme', { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'manual' }).catch(function () {});
  });
  mark();
  document.addEventListener('js:swapped', mark);
})();

// Sidebar: highlight the current page inside the active section (longest matching path wins).
(function () {
  function markSub() {
    var path = location.pathname, grp = new URLSearchParams(location.search).get('grp') || new URLSearchParams(location.search).get('level') || '';
    var best = null, len = -1;
    document.querySelectorAll('.subnav a[data-sub]').forEach(function (a) {
      a.classList.remove('on');
      var h = a.getAttribute('data-sub'), i = h.indexOf('?');
      var hp = i < 0 ? h : h.slice(0, i), hg = i < 0 ? '' : new URLSearchParams(h.slice(i)).get('grp') || '';
      if (!(path === hp || path.indexOf(hp + '/') === 0)) return;
      if (path === '/jobs' && hg !== grp) return; // nivo mora da se poklopi
      var score = hp.length + (hg ? 100 : 0);
      if (score > len) { best = a; len = score; }
    });
    if (best) best.classList.add('on');
  }
  markSub();
  document.addEventListener('js:swapped', markSub);
})();

// Glass tooltips: one floating element for every [data-tip], positioned in the viewport
// (never clipped by cards or columns), flips below when there is no room above.
(function () {
  var tip = null, cur = null;
  document.documentElement.classList.add('gtip-js');
  function el() {
    if (!tip) { tip = document.createElement('div'); tip.className = 'gtip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip); }
    return tip;
  }
  function show(t) {
    var text = t.getAttribute('data-tip');
    if (!text) return;
    cur = t;
    var g = el();
    g.textContent = text;
    g.classList.remove('on', 'below');
    g.style.left = '0px'; g.style.top = '0px';
    var r = t.getBoundingClientRect(), w = g.offsetWidth, h = g.offsetHeight, gap = 10;
    var below = r.top - h - gap < 8;
    var top = below ? r.bottom + gap : r.top - h - gap;
    var left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    g.style.left = left + 'px'; g.style.top = top + 'px';
    if (below) g.classList.add('below');
    requestAnimationFrame(function () { g.classList.add('on'); });
  }
  function hide() { cur = null; if (tip) tip.classList.remove('on'); }
  document.addEventListener('pointerover', function (e) {
    if (e.pointerType === 'touch') return;
    var t = e.target.closest && e.target.closest('[data-tip]');
    if (t === cur) return;
    if (t) show(t); else hide();
  });
  document.addEventListener('pointerleave', hide);
  document.addEventListener('focusin', function (e) { var t = e.target.closest && e.target.closest('[data-tip]'); if (t) show(t); });
  document.addEventListener('focusout', hide);
  window.addEventListener('scroll', hide, true);
  document.addEventListener('pointerdown', hide);
  document.addEventListener('js:swapped', hide);
})();

// Two-step destructive buttons: first click arms ("Sigurno? Klikni ponovo"), second click within 4s submits.
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('button[data-confirm]');
  if (!b) return;
  if (b.classList.contains('armed')) return;
  e.preventDefault(); e.stopPropagation();
  var orig = b.textContent;
  b.classList.add('armed'); b.textContent = b.getAttribute('data-confirm');
  setTimeout(function () { b.classList.remove('armed'); b.textContent = orig; }, 4000);
}, true);

/* Page header icon: same tile icon as on "Sve stranice", so every page reads like its tile. */
(function () {
  function run() {
    var map = window.PAGE_ICONS; if (!map) return;
    var head = document.querySelector('.content > .page-head'); if (!head || head.querySelector('.ph-ic')) return;
    var path = location.pathname, best = null;
    Object.keys(map).forEach(function (k) {
      if ((path === k || (k !== '/' && path.indexOf(k + '/') === 0 && k !== '/jobs/new')) && (!best || k.length > best.length)) best = k;
    });
    if (path === '/settings') { head.classList.add('ph-has'); var s = document.createElement('span'); s.className = 'set-ic ph-ic'; s.style.setProperty('--ic', '#64748b'); s.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>'; head.prepend(s); return; }
    if (!best) { head.classList.add('ph-none'); return; }
    var span = document.createElement('span');
    span.className = 'set-ic ph-ic';
    span.style.setProperty('--ic', map[best][0]);
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + map[best][1] + '</svg>';
    head.classList.add('ph-has');
    head.prepend(span);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  document.addEventListener('js:swapped', run);
})();

/* "Nazad" on a job page goes back to where you came from (Danas, Kalendar, the same Kanban column…). */
(function () {
  var LABELS = { '/': 'Danas', '/calendar': 'Kalendar', '/jobs': 'Svi oglasi', '/excluded': 'Izbačeni', '/tests': 'Testovi', '/stats': 'Statistika', '/agent/log': 'Dnevnik', '/agent': 'Agent', '/ml': 'Model ukusa', '/contacts': 'Kontakti', '/materials': 'Materijali', '/platforms': 'Platforme' };
  var GRP = { head: 'Head/Senior', mid: 'Mid', junior: 'Junior ops' };
  function label(u) {
    var l = LABELS[u.pathname];
    if (!l) { var t = (document.title || '').split('·')[0].trim(); l = t || 'Nazad'; }
    if (u.pathname === '/jobs') {
      var g = u.searchParams.get('grp'), col = u.searchParams.get('col');
      if (g) { var s = document.querySelector('[data-sub="/jobs?grp=' + g + '"]'); var gn = s ? s.textContent.trim() : GRP[g]; if (gn) l += ' · ' + gn; }
      if (col) { var h = document.querySelector('.board-focus .col-head .t'); l = (h ? h.textContent.trim() : 'Oglasi') + (g ? l.replace(/^Svi oglasi/, '') : ''); }
      else if (!g) l = 'Kanban';
    }
    return l;
  }
  function run() {
    var isJob = /^\/jobs\/\d+\/?$/.test(location.pathname);
    if (!isJob) {
      if (/^\/(login|logout|onboarding|invite|cv\/)/.test(location.pathname)) return;
      // new URL(): window.location has no searchParams, which silently broke this for the Kanban (/jobs) page.
      try { sessionStorage.setItem('js_back', JSON.stringify({ href: location.pathname + location.search, label: label(new URL(location.href)) })); } catch (e) {}
      return;
    }
    var crumb = document.querySelector('.crumb'); if (!crumb || crumb.querySelector('.crumb-back')) return;
    var b = null; try { b = JSON.parse(sessionStorage.getItem('js_back') || 'null'); } catch (e) {}
    var a = document.createElement('a');
    a.className = 'crumb-back';
    a.href = b && b.href ? b.href : '/jobs';
    var lab = b && b.label ? b.label : 'Svi oglasi';
    a.textContent = '← ';
    a.setAttribute('aria-label', 'Nazad: ' + lab);
    var sp = document.createElement('span'); sp.className = 'cb-l'; sp.textContent = lab; a.appendChild(sp);
    crumb.prepend(a);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
  document.addEventListener('js:swapped', run);
})();
