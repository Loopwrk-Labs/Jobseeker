// Seamless actions: POST forms are sent in the background and only the page
// content is swapped (no white flash, no jump to the top). Plus Kanban drag & drop.
(function () {
  'use strict';

  function toast(html, kind) {
    var t = document.createElement('div');
    t.className = 'toast ' + (kind || 'ok');
    t.innerHTML = html;
    document.body.appendChild(t);
    requestAnimationFrame(function () { t.classList.add('in'); });
    setTimeout(function () { t.classList.remove('in'); setTimeout(function () { t.remove(); }, 300); }, kind === 'err' ? 6000 : 2800);
  }
  window.jsToast = toast;

  function swap(html, url, keepScroll) {
    var doc = new DOMParser().parseFromString(html, 'text/html');
    var next = doc.getElementById('main');
    var cur = document.getElementById('main');
    // Pages with their own scripts (calculator, uploads, calendar) get a normal load.
    if (!next || !cur || next.querySelector('script')) { location.href = url; return; }
    // Flash messages become toasts.
    next.querySelectorAll('.flash').forEach(function (f) {
      var span = f.querySelector('span');
      toast(span ? span.innerHTML : f.innerHTML, f.classList.contains('err') ? 'err' : 'ok');
      f.remove();
    });
    var y = window.scrollY;
    cur.replaceWith(next);
    document.title = doc.title;
    var u = new URL(url, location.href);
    var target = u.pathname + u.search.replace(/([?&])(ok|err|n|sug)=[^&]*/g, '$1').replace(/[?&]+$/, '').replace(/\?&/, '?') + u.hash;
    if (u.pathname + u.search !== location.pathname + location.search) history.pushState({}, '', target);
    if (keepScroll) window.scrollTo(0, y);
    else if (u.hash && document.getElementById(u.hash.slice(1))) document.getElementById(u.hash.slice(1)).scrollIntoView({ block: 'start' });
    else window.scrollTo(0, 0);
    document.dispatchEvent(new CustomEvent('js:swapped'));
  }

  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (e.defaultPrevented || !form || form.method.toLowerCase() !== 'post' || form.hasAttribute('data-full') || form.target === '_blank') return;
    var action = form.getAttribute('action') || location.pathname;
    var a = new URL(action, location.href);
    if (a.origin !== location.origin || /^\/(logout|login|setup)/.test(a.pathname)) return;
    e.preventDefault();
    var fd = new FormData(form);
    if (e.submitter && e.submitter.name) fd.append(e.submitter.name, e.submitter.value);
    var btn = e.submitter || form.querySelector('[type=submit]');
    if (btn) { btn.disabled = true; btn.dataset.label = btn.innerHTML; if (btn.dataset.busy) btn.textContent = btn.dataset.busy; }
    document.documentElement.classList.add('js-busy');
    document.dispatchEvent(new CustomEvent('js:busy'));
    var sentAt = Date.now();
    fetch(a.href, { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'follow' })
      .then(function (r) {
        var ct = r.headers.get('content-type') || '';
        if (!ct.includes('text/html')) { location.href = r.url; return; }
        return r.text().then(function (html) {
          var dest = new URL(r.url);
          if (/^\/login/.test(dest.pathname)) { location.href = r.url; return; }
          var samePage = dest.pathname === location.pathname;
          // Kvačica na Danas stigne da se iscrta pre nego što se lista zameni.
          var hold = window.jsHold ? window.jsHold(form, btn, sentAt) : 0;
          if (hold) return new Promise(function (go) { setTimeout(function () { swap(html, r.url, samePage); go(); }, hold); });
          swap(html, r.url, samePage);
        });
      })
      .catch(function () {
        toast('Nije sačuvano: veza je prekinuta. Pokušaj ponovo.', 'err');
        if (btn) { btn.disabled = false; btn.classList.remove('done'); btn.innerHTML = btn.dataset.label; }
      })
      .finally(function () { document.documentElement.classList.remove('js-busy'); document.dispatchEvent(new CustomEvent('js:idle')); });
  });

  window.addEventListener('popstate', function () { location.reload(); });

  // ---------------- Kanban drag & drop (mouse and touch) ----------------
  var drag = null;
  document.addEventListener('pointerdown', function (e) {
    var card = e.target.closest && e.target.closest('.board .card-mini[data-id]');
    if (!card || e.button > 0) return;
    drag = { card: card, x: e.clientX, y: e.clientY, started: false, pid: e.pointerId, timer: null };
    if (e.pointerType !== 'mouse') {
      // Touch: long-press to pick up, so normal scrolling still works.
      drag.timer = setTimeout(function () { if (drag) start(e); }, 280);
    }
  });

  function start(e) {
    var r = drag.card.getBoundingClientRect();
    var ghost = drag.card.cloneNode(true);
    ghost.classList.add('drag-ghost');
    ghost.style.width = r.width + 'px';
    document.body.appendChild(ghost);
    drag.ghost = ghost;
    drag.dx = drag.x - r.left;
    drag.dy = drag.y - r.top;
    drag.started = true;
    drag.card.classList.add('drag-src');
    document.documentElement.classList.add('dragging');
    move(e);
  }

  function colAt(x, y) {
    var g = drag && drag.ghost;
    if (g) g.style.display = 'none';
    var el = document.elementFromPoint(x, y);
    if (g) g.style.display = '';
    return el && el.closest ? el.closest('.board .col[data-status]') : null;
  }

  function move(e) {
    if (!drag || !drag.ghost) return;
    drag.ghost.style.transform = 'translate(' + (e.clientX - drag.dx) + 'px,' + (e.clientY - drag.dy) + 'px) rotate(1.5deg)';
    document.querySelectorAll('.board .col.drop').forEach(function (c) { c.classList.remove('drop'); });
    var col = colAt(e.clientX, e.clientY);
    if (col) col.classList.add('drop');
  }

  document.addEventListener('pointermove', function (e) {
    if (!drag) return;
    if (!drag.started) {
      if (e.pointerType === 'mouse' && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 6) start(e);
      else if (e.pointerType !== 'mouse' && Math.abs(e.clientY - drag.y) > 10) { clearTimeout(drag.timer); drag = null; }
      return;
    }
    e.preventDefault();
    move(e);
  }, { passive: false });

  function end(e) {
    if (!drag) return;
    clearTimeout(drag.timer);
    var d = drag;
    drag = null;
    if (!d.started) return;
    document.documentElement.classList.remove('dragging');
    document.querySelectorAll('.board .col.drop').forEach(function (c) { c.classList.remove('drop'); });
    d.ghost.remove();
    d.card.classList.remove('drag-src');
    // Swallow the click that follows the drag.
    var stop = function (ev) { ev.preventDefault(); ev.stopPropagation(); window.removeEventListener('click', stop, true); };
    window.addEventListener('click', stop, true);
    setTimeout(function () { window.removeEventListener('click', stop, true); }, 50);
    var col = colAt(e.clientX, e.clientY);
    var from = d.card.closest('.col');
    if (!col || col === from) return;
    var body = col.querySelector('.col-body');
    var empty = body.querySelector('.col-empty');
    if (empty) empty.remove();
    body.prepend(d.card);
    var bump = function (c, by) { var n = c.querySelector('.col-head .n'); if (n) n.textContent = Math.max(0, (parseInt(n.textContent, 10) || 0) + by); };
    bump(col, 1); bump(from, -1);
    var fd = new FormData();
    fd.append('status', col.dataset.status);
    fetch('/jobs/' + d.card.dataset.id + '/status', { method: 'POST', body: fd, credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw 0; document.dispatchEvent(new CustomEvent('js:dropped', { detail: { col: col, status: col.dataset.status } })); toast('Status: <b>' + col.querySelector('.col-head .t').textContent + '</b>'); })
      .catch(function () { from.querySelector('.col-body').prepend(d.card); bump(col, -1); bump(from, 1); toast('Status nije sačuvan.', 'err'); });
  }
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', function () { if (drag) { clearTimeout(drag.timer); if (drag.ghost) drag.ghost.remove(); drag.card.classList.remove('drag-src'); document.documentElement.classList.remove('dragging'); drag = null; } });
})();

// ---------------- Side panel: details open in a slide-over, not a new page ----------------
(function () {
  'use strict';
  var panel = null;
  function close() {
    if (!panel) return;
    panel.classList.remove('in');
    var p = panel; panel = null;
    setTimeout(function () { p.remove(); }, 220);
    document.documentElement.classList.remove('panel-open');
  }
  function open(a) {
    close();
    var sel = a.getAttribute('data-panel');
    var url = new URL(a.href, location.href);
    var hash = url.hash;
    var el = document.createElement('div');
    el.className = 'sp-wrap';
    el.innerHTML = '<div class="sp-backdrop"></div><aside class="sp' + (a.hasAttribute('data-panel-wide') || sel === 'cv' ? ' wide' : '') + '" role="dialog" aria-modal="true">' +
      '<header class="sp-head"><b></b><span class="sp-actions"></span><button type="button" class="sp-x" aria-label="Zatvori"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="sp-body"><div class="sp-load"><span class="mi-load"></span>Učitavam</div></div></aside>';
    if (window.jsMi) el.querySelector('.mi-load').innerHTML = window.jsMi.svg('pisese');
    el.querySelector('.sp-head b').textContent = a.getAttribute('data-panel-title') || (sel === 'cv' ? 'CV za ovaj oglas' : a.textContent.trim());
    document.body.appendChild(el);
    panel = el;
    document.documentElement.classList.add('panel-open');
    requestAnimationFrame(function () { el.classList.add('in'); });
    el.querySelector('.sp-backdrop').onclick = close;
    el.querySelector('.sp-x').onclick = close;
    var body = el.querySelector('.sp-body');
    if (sel === 'cv') {
      el.querySelector('.sp-actions').innerHTML = '<a class="btn btn-go btn-sm" target="_blank" rel="noopener" href="' + url.pathname + '.pdf"><span class="mi" data-mi="download"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v11M7.5 11.5 12 16l4.5-4.5M5 19h14"/></svg></span>Preuzmi PDF</a>';
    } else {
      el.querySelector('.sp-actions').innerHTML = '<a class="btn btn-line btn-sm" href="' + url.pathname + url.search + hash + '">Otvori celo</a>';
    }
    // Same-page targets (e.g. #legitimnost) are cloned, others fetched.
    if (sel.charAt(0) === '#' && url.pathname === location.pathname && document.querySelector(sel)) {
      body.innerHTML = '';
      var clone = document.querySelector(sel).cloneNode(true);
      clone.removeAttribute('id');
      body.appendChild(clone);
      return;
    }
    fetch(url.pathname + url.search, { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (html) {
      if (panel !== el) return;
      var doc = new DOMParser().parseFromString(html, 'text/html');
      body.innerHTML = '';
      if (sel === 'cv') {
        var host = document.createElement('div');
        host.className = 'sp-cv';
        var root = host.attachShadow({ mode: 'open' });
        var st = doc.querySelector('style');
        var sheet = doc.querySelector('.sheet') || doc.body;
        root.innerHTML = (st ? '<style>' + st.textContent + ' .bar{display:none!important} :host{color:#1a1a1a;background:transparent} .sheet{color:#1a1a1a;margin:0 auto;min-height:0}</style>' : '') + sheet.outerHTML;
        body.appendChild(host);
        return;
      }
      var part = doc.querySelector(sel) || doc.getElementById('main');
      part.querySelectorAll('script').forEach(function (s) { s.remove(); });
      body.appendChild(document.importNode(part, true));
      document.dispatchEvent(new CustomEvent('js:panel'));
      if (hash) { var t = body.querySelector(hash); if (t) setTimeout(function () { t.scrollIntoView({ block: 'start' }); t.classList.add('sp-hit'); }, 60); }
    }).catch(function () { body.innerHTML = '<div class="sp-load">Nije učitano. <a href="' + a.href + '">Otvori stranicu</a></div>'; });
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-panel]');
    if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    open(a);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });
  document.addEventListener('submit', function (e) { if (panel && panel.contains(e.target)) setTimeout(close, 50); }, true);
  document.addEventListener('js:swapped', function () { /* keep panel; content behind refreshed */ });
})();

// Tabla: „Prikaži još“ otvara celu kolonu.
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-col-more]');
  if (!b) return;
  b.closest('.col').classList.add('all');
  b.remove();
});

// Trake koje ne staju u ekran (status, tabovi, podstrane): izabrano se vidi čim se strana otvori.
(function () {
  function show() {
    document.querySelectorAll('.stg,.tabs,.subs').forEach(function (bar) {
      var on = bar.querySelector('[aria-pressed="true"],[aria-current],.active,.on');
      if (!on || bar.scrollWidth <= bar.clientWidth + 1) return;
      var a = on.getBoundingClientRect(), b = bar.getBoundingClientRect();
      if (a.left >= b.left && a.right <= b.right) return;
      bar.scrollLeft += a.left - b.left - (b.width - a.width) / 2;
    });
  }
  show();
  document.addEventListener('js:swapped', show);
  document.addEventListener('js:panel', show);
})();
