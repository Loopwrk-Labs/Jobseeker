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
