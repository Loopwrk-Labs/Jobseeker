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
    fetch(a.href, { method: 'POST', body: fd, credentials: 'same-origin', redirect: 'follow' })
      .then(function (r) {
        var ct = r.headers.get('content-type') || '';
        if (!ct.includes('text/html')) { location.href = r.url; return; }
        return r.text().then(function (html) {
          var dest = new URL(r.url);
          if (/^\/login/.test(dest.pathname)) { location.href = r.url; return; }
          var samePage = dest.pathname === location.pathname;
          swap(html, r.url, samePage);
        });
      })
      .catch(function () {
        toast('Nije sačuvano: veza je prekinuta. Pokušaj ponovo.', 'err');
        if (btn) { btn.disabled = false; btn.innerHTML = btn.dataset.label; }
      })
      .finally(function () { document.documentElement.classList.remove('js-busy'); });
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
    var count = function (c) { var n = c.querySelector('.col-head .n'); if (n) n.textContent = c.querySelectorAll('.card-mini').length; };
    count(col); count(from);
    var fd = new FormData();
    fd.append('status', col.dataset.status);
    fetch('/jobs/' + d.card.dataset.id + '/status', { method: 'POST', body: fd, credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw 0; toast('Status: <b>' + col.querySelector('.col-head .t').textContent + '</b>'); })
      .catch(function () { from.querySelector('.col-body').prepend(d.card); count(col); count(from); toast('Status nije sačuvan.', 'err'); });
  }
  document.addEventListener('pointerup', end);
  document.addEventListener('pointercancel', function () { if (drag) { clearTimeout(drag.timer); if (drag.ghost) drag.ghost.remove(); drag.card.classList.remove('drag-src'); document.documentElement.classList.remove('dragging'); drag = null; } });
})();
