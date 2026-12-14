(function () {
  'use strict';

  // ---- Feedback messages: tell assistive tech about them, let the user dismiss them, fade the success ones.
  function setupFlashes() {
    document.querySelectorAll('.flash').forEach(function (f) {
      if (!f.getAttribute('role')) f.setAttribute('role', f.classList.contains('err') ? 'alert' : 'status');
    });
    document.querySelectorAll('.flash[data-autodismiss]').forEach(function (f) {
      function close() {
        f.classList.add('leaving');
        setTimeout(function () { if (f.parentNode) f.parentNode.removeChild(f); }, 320);
      }
      var x = f.querySelector('.flash-x');
      if (x) x.addEventListener('click', close);
      setTimeout(close, 6000);
    });
    // Drop the one-shot ?ok= / ?view_saved= from the address bar so a refresh does not repeat the message.
    try {
      var u = new URL(location.href);
      var changed = false;
      ['ok', 'view_saved'].forEach(function (k) {
        if (u.searchParams.has(k)) { u.searchParams.delete(k); changed = true; }
      });
      if (changed) history.replaceState(null, '', u.pathname + (u.search || '') + u.hash);
    } catch (e) { /* older browsers: harmless */ }
  }

  // ---- Privacy blur for screen sharing: toggles html[data-private], remembered per device.
  // The browser tab title can also hold a company name, so it is masked while the blur is on.
  var realTitle = null;
  function syncPrivacy() {
    var on = document.documentElement.hasAttribute('data-private');
    document.querySelectorAll('[data-priv-toggle]').forEach(function (b) {
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.setAttribute('aria-label', on ? 'Prikaži osetljive podatke' : 'Sakrij osetljive podatke');
    });
    if (on) {
      if (document.title !== 'Jobseeker') { realTitle = document.title; document.title = 'Jobseeker'; }
    } else if (realTitle !== null) {
      document.title = realTitle; realTitle = null;
    }
  }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest && e.target.closest('[data-priv-toggle]');
    if (!b) return;
    var on = !document.documentElement.hasAttribute('data-private');
    if (on) document.documentElement.setAttribute('data-private', '');
    else document.documentElement.removeAttribute('data-private');
    try { localStorage.setItem('js-private', on ? '1' : '0'); } catch (err) { /* private mode: works for this page only */ }
    syncPrivacy();
  });
  // Pages swapped in without a full reload bring a new title and a new top bar: keep both in sync.
  var titleEl = document.querySelector('title');
  if (titleEl && window.MutationObserver) {
    new MutationObserver(function () {
      if (document.documentElement.hasAttribute('data-private') && document.title !== 'Jobseeker') { realTitle = document.title; document.title = 'Jobseeker'; }
    }).observe(titleEl, { childList: true, characterData: true, subtree: true });
  }
  document.addEventListener('DOMContentLoaded', syncPrivacy);
  document.addEventListener('js:swapped', syncPrivacy);
  if (document.readyState !== 'loading') syncPrivacy();

  // ---- Selects that save on change (e.g. platform session status), and forms that ask before submitting.
  document.addEventListener('change', function (e) {
    var el = e.target;
    if (el && el.matches && el.matches('select[data-autosubmit]') && el.form) {
      if (el.form.requestSubmit) el.form.requestSubmit(); else el.form.submit();
    }
  });
  document.addEventListener('submit', function (e) {
    var form = e.target;
    var msg = form && form.getAttribute && form.getAttribute('data-confirm');
    if (msg && !window.confirm(msg)) e.preventDefault();
  });

  // ---- Saved views: save what is on screen right now (live search changes the URL without a reload).
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form.classList || !form.classList.contains('view-save')) return;
    var hidden = form.querySelector('input[name="query"]');
    if (!hidden) return;
    var u = new URL(location.href);
    u.searchParams.delete('view_saved');
    u.searchParams.delete('ok');
    var qs = u.searchParams.toString();
    if (qs && u.pathname === '/jobs') hidden.value = qs;
  });

  // ---- Keyboard shortcuts
  var NAV = {
    d: ['/', 'Pregled'],
    j: ['/jobs', 'Poslovi'],
    b: ['/jobs?view=board', 'Tabla'],
    x: ['/excluded', 'Izbačeni'],
    a: ['/agent', 'Agent'],
    p: ['/profile', 'Profil i kriterijumi']
  };

  function typing(t) {
    if (!t || !t.tagName) return false;
    var tag = t.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
  }

  function focusSearch() {
    var el = document.querySelector('input[name="q"]');
    if (!el) return false;
    el.focus();
    if (el.select) el.select();
    return true;
  }

  var dialog = null;
  function helpDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.className = 'kbd-help';
    dialog.setAttribute('aria-label', 'Prečice');
    var rows = [
      ['<kbd>/</kbd>', 'Pretraga'],
      ['<kbd>n</kbd>', 'Novi posao'],
      ['<kbd>?</kbd>', 'Prikaži ili sakrij ovu listu'],
      ['<kbd>Esc</kbd>', 'Zatvori listu ili izađi iz pretrage']
    ];
    Object.keys(NAV).forEach(function (k) {
      rows.push(['<kbd>g</kbd> then <kbd>' + k + '</kbd>', 'Idi na ' + NAV[k][1]]);
    });
    dialog.innerHTML =
      '<h2>Prečice</h2><dl>' +
      rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('') +
      '</dl><button type="button" class="btn btn-line btn-sm" data-close>Zatvori</button>';
    dialog.addEventListener('click', function (e) {
      if (e.target === dialog || (e.target.closest && e.target.closest('[data-close]'))) closeHelp();
    });
    document.body.appendChild(dialog);
    return dialog;
  }
  function openHelp() {
    var d = helpDialog();
    if (d.open) return;
    if (d.showModal) d.showModal();
    else d.setAttribute('open', '');
  }
  function closeHelp() {
    if (!dialog || !dialog.open) return;
    if (dialog.close) dialog.close();
    else dialog.removeAttribute('open');
  }

  var pendingG = false;
  var gTimer = null;
  function clearG() {
    pendingG = false;
    clearTimeout(gTimer);
  }

  document.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (dialog && dialog.open) return; // the dialog closes itself
      if (typing(e.target) && e.target.blur) e.target.blur();
      clearG();
      return;
    }
    if (typing(e.target)) return;
    var k = e.key;

    if (pendingG) {
      clearG();
      var hit = NAV[k.toLowerCase()];
      if (hit) {
        e.preventDefault();
        location.href = hit[0];
      }
      return;
    }
    if (k === '/') {
      e.preventDefault();
      if (!focusSearch()) location.href = '/jobs#search';
    } else if (k === '?') {
      e.preventDefault();
      toggleLegend();
    } else if (k === 'g') {
      pendingG = true;
      gTimer = setTimeout(clearG, 1200);
    } else if (k === 'n') {
      e.preventDefault();
      location.href = '/jobs/new';
    }
  });

  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-kbd-help]')) openHelp();
    if (e.target.closest && e.target.closest('[data-legend-open]')) { e.preventDefault(); toggleLegend(true); }
  });

  // Levi meni na telefonu (#3): sekcija sa podstavkama se otvara u meniju (harmonika); meni se zatvara
  // tek kad izabereš stranu, i nikad se ne vraća otvoren posle „Nazad“ (bfcache).
  var mq = window.matchMedia ? window.matchMedia('(max-width: 900px)') : null;
  document.addEventListener('click', function (e) {
    if (!mq || !mq.matches || !document.body.classList.contains('nav-open')) return;
    var a = e.target.closest && e.target.closest('.sidebar .nav a');
    if (!a) return;
    if (a.hasAttribute('data-has-sub')) {
      e.preventDefault();
      var sub = a.nextElementSibling;
      if (!sub || !sub.classList.contains('subnav')) return;
      var open = sub.classList.contains('sub-on') ? !sub.classList.contains('sub-closed') : sub.classList.contains('sub-open');
      document.querySelectorAll('.sidebar .subnav').forEach(function (x) { if (x !== sub) { x.classList.remove('sub-open'); if (x.classList.contains('sub-on')) x.classList.add('sub-closed'); } });
      document.querySelectorAll('.sidebar .nav a.open').forEach(function (x) { if (x !== a) x.classList.remove('open'); });
      if (open) { sub.classList.remove('sub-open'); if (sub.classList.contains('sub-on')) sub.classList.add('sub-closed'); a.classList.remove('open'); }
      else { sub.classList.add('sub-open'); sub.classList.remove('sub-closed'); a.classList.add('open'); }
      return;
    }
    document.body.classList.remove('nav-open');
  });
  window.addEventListener('pageshow', function () { document.body.classList.remove('nav-open'); });
  window.addEventListener('pagehide', function () { document.body.classList.remove('nav-open'); });

  // Legenda (#9): <dialog id="legend"> iz layout-a.
  function toggleLegend(forceOpen) {
    var d = document.getElementById('legend');
    if (!d) { openHelp(); return; }
    if (d.open && !forceOpen) { d.close(); return; }
    if (!d.open) { document.body.classList.remove('nav-open'); d.showModal ? d.showModal() : d.setAttribute('open', ''); }
    if (!d.dataset.wired) {
      d.dataset.wired = '1';
      d.addEventListener('click', function (e) {
        if (e.target === d || (e.target.closest && e.target.closest('[data-close]'))) d.close();
      });
    }
  }

  // The lead card's action bar shows the lead's name only once it is stuck to the top (the heading is out of view then).
  function setupActionBar() {
    var bar = document.querySelector('.action-bar');
    if (!bar) return;
    function check() {
      bar.classList.toggle('stuck', bar.getBoundingClientRect().top <= 62);
    }
    window.addEventListener('scroll', check, { passive: true });
    check();
  }

  function init() {
    setupFlashes();
    setupActionBar();
    if (location.hash === '#search') {
      focusSearch();
      history.replaceState(null, '', location.pathname + location.search);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

// Sortable tables (th[data-k]) and clickable rows (tr[data-href]).
document.addEventListener('click', function (e) {
  var th = e.target.closest && e.target.closest('table[data-sortable] th[data-k]');
  if (th) {
    var table = th.closest('table'), tb = table.tBodies[0], k = +th.dataset.k, num = th.hasAttribute('data-num');
    var dir = th.dataset.dir === 'asc' ? 'desc' : 'asc';
    table.querySelectorAll('th[data-k]').forEach(function (x) { delete x.dataset.dir; });
    th.dataset.dir = dir;
    var rows = Array.prototype.slice.call(tb.rows);
    rows.sort(function (a, b) {
      var x = a.cells[k].dataset.v || a.cells[k].textContent, y = b.cells[k].dataset.v || b.cells[k].textContent;
      var r = num ? (parseFloat(x) || 0) - (parseFloat(y) || 0) : x.localeCompare(y, 'sr');
      return dir === 'asc' ? r : -r;
    });
    rows.forEach(function (r) { tb.appendChild(r); });
    return;
  }
  var tr = e.target.closest && e.target.closest('tr[data-href]');
  if (tr && !e.target.closest('a,button,input,select,form')) window.location.href = tr.dataset.href;
});
