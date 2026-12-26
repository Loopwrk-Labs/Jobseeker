// Ja → Talk track (26.12.2026): izmena na licu mesta, cela priča u pop-upu, crveno dugme za snimanje i potvrda AI predloga.
// Posle svake izmene osvežava se samo sadržaj ([data-tt-live]), bez novog učitavanja strane.
(function () {
  'use strict';
  var root = document.querySelector('[data-tt]');
  if (!root) return;
  var html = document.documentElement;
  var q = function (s, r) { return (r || root).querySelector(s); }, all = function (s, r) { return [].slice.call((r || root).querySelectorAll(s)); };
  var pop = q('[data-dlg="prica"]'), rec = q('[data-dlg="snimi"]');
  var ed = null; // { box, was, dirty(), save(), cancel() }
  var toast = function (t, k) { if (window.jsToast) window.jsToast(t, k); };
  var tap = function (t) { if (window.jsTap) window.jsTap(t); };
  var krug = function (at, fn, back) { if (window.jsKrug) window.jsKrug(at, fn, back); else fn(); };
  var safe = function (t) { return String(t).replace(/[&<>]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]; }); };

  function post(url, data) {
    return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data || {}), credentials: 'same-origin', keepalive: true })
      .then(function (r) { return r.json().catch(function () { return { error: 'Nije sačuvano. Osveži stranu i probaj ponovo.' }; }); })
      .catch(function () { return { error: 'Nema veze. Ništa nije izgubljeno, probaj ponovo.' }; })
      .then(function (j) { if (!j.ok) { toast(safe(j.error || 'Nije uspelo, probaj ponovo.'), 'err'); throw new Error('talk'); } return j; });
  }
  /** Svež sadržaj strane; karusel ostaje na istoj priči (ili ide na onu čiji je id dat). */
  function refresh(id) {
    return fetch('/talk', { credentials: 'same-origin' }).then(function (r) { return r.text(); }).then(function (t) {
      var next = new DOMParser().parseFromString(t, 'text/html').querySelector('[data-tt-live]'), cur = q('[data-tt-live]');
      if (!next) { location.reload(); return; }
      var on = q('.cf-c.on'), cf = next.querySelector('[data-cf]'), keep = id || (on && on.getAttribute('data-prica'));
      if (cf && keep) cf.setAttribute('data-cf-at', keep);
      cur.replaceWith(document.importNode(next, true));
      document.dispatchEvent(new CustomEvent('js:swapped'));
    });
  }

  // ------------------------------------------------------------------ pop-up koji se otvara kao krug
  function open(dlg, at, fill, then) {
    dlg._at = at;
    if (window.jsTipHide) window.jsTipHide();
    krug(at, function () { if (fill) fill(); if (!dlg.open) dlg.showModal(); dlg.focus({ preventScroll: true }); if (then) then(); });
  }
  function close(dlg) {
    if (!dlg.open) return;
    var at = dlg._at && dlg._at.isConnected === false ? { x: innerWidth / 2, y: innerHeight / 2 } : dlg._at || { x: innerWidth / 2, y: innerHeight / 2 };
    krug(at, function () { dlg.close(); }, true);
  }
  function leave(dlg) {
    if (dlg === pop && ed && ed.box.closest('dialog') === pop) {
      if (ed.dirty()) { toast('Imaš nesačuvane izmene. Izaberi Sačuvaj ili Otkaži.', 'err'); return; }
      ed.cancel(); if (!pop.open) return;
    }
    if (dlg === rec && window.jsGovor) window.jsGovor.stop();
    close(dlg);
  }
  [pop, rec].forEach(function (d) {
    d.addEventListener('cancel', function (e) { e.preventDefault(); leave(d); });
    d.addEventListener('pointerdown', function (e) { d._out = e.target === d; });
    d.addEventListener('click', function (e) { if ((e.target === d && d._out) || (e.target.closest && e.target.closest('[data-close]'))) leave(d); });
  });

  function sheet(id) { var t = q('template[data-prica-tpl="' + id + '"]'); pop.innerHTML = ''; if (t) pop.appendChild(t.content.cloneNode(true)); pop.scrollTop = 0; return !!t; }
  function story(id, at) {
    if (!q('template[data-prica-tpl="' + id + '"]')) return;
    open(pop, at, function () { sheet(id); });
  }
  root.addEventListener('cf:open', function (e) {
    var c = e.target, d = e.detail || {};
    story(c.getAttribute('data-prica'), d.x ? { x: d.x, y: d.y } : c);
  });

  // ------------------------------------------------------------------ izmena na licu mesta
  var btn = function (cls, attr, inner, label) { return '<button type="button" class="' + cls + '" ' + attr + (label ? ' aria-label="' + label + '" title="' + label + '"' : '') + '>' + inner + '</button>'; };
  /** Otkaži i Sačuvaj, a uz njih meni za tekst (public/richtext.js) gde ima šta da se oblikuje. */
  function tools(rich) {
    var t = document.createElement('div');
    t.className = 'tt-tools';
    t.innerHTML = btn('btn btn-line btn-sm', 'data-ed-x', 'Otkaži') + btn('btn btn-go btn-sm', 'data-ed-ok', 'Sačuvaj');
    if (rich) t._menu = window.jsRich.menu();
    return t;
  }
  var paste = function (e) { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain')); };
  function plain(el) {
    try { el.contentEditable = 'plaintext-only'; } catch (x) { el.contentEditable = 'true'; }
    el.setAttribute('role', 'textbox'); el.setAttribute('aria-label', el.getAttribute('data-ph') || '');
    el.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter' || e.metaKey || e.ctrlKey) return;
      e.preventDefault();
      var f = all('[contenteditable]', ed && ed.box), n = f[f.indexOf(el) + 1]; if (n) caret(n);
    });
    el.addEventListener('paste', function (e) { e.preventDefault(); document.execCommand('insertText', false, (e.clipboardData || window.clipboardData).getData('text/plain').replace(/\s+/g, ' ')); });
  }
  function rich(el, list) {
    var fix = function () { if (list && !el.querySelector('li')) { el.innerHTML = '<ul class="tt-b"><li><br></li></ul>'; if (document.activeElement === el) caret(el.querySelector('li')); } };
    fix();
    el.contentEditable = 'true';
    el.setAttribute('role', 'textbox'); el.setAttribute('aria-multiline', 'true'); el.setAttribute('aria-label', el.getAttribute('data-ph') || '');
    el.addEventListener('input', fix);
    el.addEventListener('paste', paste);
  }
  function caret(el) {
    var host = el.closest('[contenteditable]') || el; host.focus();
    var r = document.createRange(); r.selectNodeContents(el); r.collapse(false);
    var s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  var md = function (el) { return window.jsRich.read(el); };
  /** Buleti iz polja: svaki red je jedan bulet. */
  var bullets = function (el, pre) {
    return md(el).split('\n').map(function (l) { return l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim(); }).filter(Boolean).map(function (l) { return '- ' + (pre || '') + l; });
  };
  var line = function (el) { return el ? el.textContent.replace(/\s+/g, ' ').replace(/\|/g, '/').trim() : ''; };

  /** Zajedničko za sve: traka sa dugmadima umesto olovčice, čuvanje i odustajanje. read() vraća šta se šalje. */
  function begin(box, slot, bar, read, send, undo) {
    if (ed) { if (ed.dirty()) { toast('Prvo sačuvaj ili otkaži izmenu koja je otvorena.', 'err'); ed.box.scrollIntoView({ block: 'center', behavior: 'smooth' }); return false; } ed.cancel(); }
    box.classList.add('ed');
    if (window.jsTipHide) window.jsTipHide(); // dugme nestaje, pa i njegov oblačić
    slot.hidden = true; slot.after(bar);
    if (bar._menu) (box.classList.contains('st') ? q('header', box) : q('.ch', box))[box.classList.contains('st') ? 'append' : 'after'](bar._menu);
    var was = null, busy = false;
    ed = {
      box: box,
      dirty: function () { return was !== null && read() !== was; },
      cancel: function () { ed = null; undo(); },
      save: function () {
        if (busy) return; busy = true;
        var ok = bar.querySelector('[data-ed-ok]'); ok.disabled = true;
        Promise.resolve().then(function () { return send(read()); }).then(function () { ed = null; tap('ok'); }).catch(function (e) { busy = false; ok.disabled = false; if (e && e.message !== 'talk') throw e; });
      },
    };
    bar.querySelector('[data-ed-x]').addEventListener('click', function () { ed && ed.cancel(); });
    bar.querySelector('[data-ed-ok]').addEventListener('click', function () { ed && ed.save(); });
    return function () { was = read(); };
  }

  function editPart(box) {
    var part = box.getAttribute('data-part'), e = q('[data-e]', box), kind = e.getAttribute('data-e'), before = box.innerHTML, bar = tools(kind !== 'numbers');
    var read = {
      text: function () { return md(e); },
      numbers: function () { return all('li', e).map(function (li) { var n = line(q('[data-n]', li)), l = line(q('[data-l]', li)); return n && l ? '- ' + n + ' | ' + l : ''; }).filter(Boolean).join('\n'); },
      roles: function () { return JSON.stringify(all('[data-r="wins"]', e).map(md)); },
    }[kind];
    var ready = begin(box, q('[data-edit]', box), bar, read, function (body) {
      return post('/talk/deo', kind === 'roles' ? { part: part, roles: JSON.parse(body) } : { part: part, body: body }).then(function () { return refresh(); });
    }, function () { box.innerHTML = before; box.classList.remove('ed'); });
    if (!ready) return;

    var X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg>';
    function row(li) {
      plain(q('[data-n]', li)); plain(q('[data-l]', li));
      var x = document.createElement('button'); x.type = 'button'; x.className = 'tt-pen tt-x'; x.innerHTML = X; x.setAttribute('aria-label', 'Ukloni');
      x.addEventListener('click', function () { li.remove(); });
      li.appendChild(x);
    }
    var add = null;
    if (kind === 'text') rich(e);
    else if (kind === 'roles') all('[data-r="wins"]', e).forEach(function (x) { rich(x); });
    else {
      all(':scope > li', e).forEach(row);
      add = document.createElement('button');
      add.type = 'button'; add.className = 'btn btn-line btn-sm tt-add'; add.textContent = 'Dodaj broj';
      add.addEventListener('click', function () {
        var li = document.createElement('li');
        li.innerHTML = '<b data-n data-ph="50%"></b><span data-l data-ph="Šta znači"></span>';
        e.appendChild(li); row(li); caret(q('[data-n]', li));
      });
      e.after(add);
    }
    ready();
    var first = kind === 'text' ? e : q('[contenteditable]', e) || add;
    caret(first.lastElementChild && kind !== 'numbers' ? first.lastElementChild : first);
  }

  function editStory(st) {
    var id = st.getAttribute('data-st'), fresh = id === 'nova', bar = tools(true);
    var fields = ['situation', 'task', 'action', 'result'], lists = all('[data-l]', st);
    var buls = function () { return lists.map(function (l) { return bullets(l, l.getAttribute('data-l').toUpperCase() + ': ').join('\n'); }).filter(Boolean).join('\n'); };
    var read = function () {
      var o = { title: line(q('[data-f="title"]', st)) };
      fields.forEach(function (k) { o[k] = md(q('[data-f="' + k + '"]', st)); });
      o.bullets = buls();
      return JSON.stringify(o);
    };
    var first = '';
    var ready = begin(st, q('.st-a', st), bar, read, function (now) {
      var o = JSON.parse(now);
      if (!o.title) { toast('Upiši naslov priče.', 'err'); caret(q('[data-f="title"]', st)); throw new Error('talk'); }
      if (o.bullets === first) delete o.bullets; // nedirani buleti ostaju kako jesu
      if (!fresh) o.id = Number(id);
      return post('/talk/prica', o).then(function (j) { return refresh(String(j.id)).then(function () { sheet(String(j.id)); }); });
    }, function () { if (fresh) close(pop); else sheet(id); });
    if (!ready) return;
    plain(q('[data-f="title"]', st));
    fields.forEach(function (k) { rich(q('[data-f="' + k + '"]', st)); });
    lists.forEach(function (l) { rich(l, true); });
    if (!fresh) {
      var del = document.createElement('button'); del.type = 'button'; del.className = 'btn btn-line btn-sm st-del'; del.textContent = 'Obriši priču'; del.setAttribute('data-confirm', 'Sigurno obriši?');
      del.addEventListener('click', function () { post('/talk/prica/' + id + '/obrisi').then(function () { ed = null; pop._at = null; close(pop); return refresh(); }).catch(function () {}); });
      st.appendChild(del);
    }
    first = buls();
    ready();
    caret(q(fresh ? '[data-f="title"]' : '[data-f="situation"]', st));
  }

  document.addEventListener('keydown', function (e) {
    if (!ed) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); ed.save(); }
    else if (e.key === 'Escape' && !ed.box.closest('dialog')) { if (ed.dirty()) toast('Imaš nesačuvane izmene. Izaberi Sačuvaj ili Otkaži.', 'err'); else ed.cancel(); }
  });
  window.addEventListener('beforeunload', function (e) { if (ed && ed.dirty()) { e.preventDefault(); e.returnValue = ''; } });

  // ------------------------------------------------------------------ klikovi
  root.addEventListener('click', function (e) {
    var t = function (s) { return e.target.closest && e.target.closest(s); }, b;
    if ((b = t('[data-edit]'))) { var st = b.closest('.st'); if (st) editStory(st); else editPart(b.closest('[data-part]')); return; }
    if ((b = t('[data-new-prica]'))) { open(pop, b, function () { sheet('nova'); }, function () { editStory(q('.st', pop)); }); return; }
    if ((b = t('[data-note-x]'))) { post('/talk/prica/' + b.getAttribute('data-note-x') + '/obrisi').then(function () { return refresh(); }).catch(function () {}); return; }
    if ((b = t('[data-pr-da],[data-pr-ne]'))) { answer([b.closest('[data-pr]')], b.hasAttribute('data-pr-da')); return; }
    if (t('[data-pr-all]')) { answer(all('[data-pr]'), true); return; }
    if ((b = t('[data-rec]'))) { openRec(b); }
  });

  /** Potvrda ili odbijanje predloga, jedan po jedan. */
  function answer(list, yes) {
    if (ed && ed.dirty()) { toast('Prvo sačuvaj ili otkaži izmenu koja je otvorena.', 'err'); return; }
    if (ed) ed.cancel();
    var go = null;
    all('.tt-pr button').forEach(function (b) { b.disabled = true; });
    list.reduce(function (p, a) {
      return p.then(function () { return post('/talk/predlog/' + a.getAttribute('data-pr'), { da: yes }); }).then(function (j) { if (j.story) go = String(j.story); });
    }, Promise.resolve()).then(function () { tap('ok'); if (yes) toast(list.length > 1 ? 'Sve je upisano.' : 'Upisano.'); }).catch(function () {}).then(function () { return refresh(go); });
  }

  // ------------------------------------------------------------------ crveno dugme
  var ta = q('[data-rec-t]'), KEY = 'jobseeker.snimak', tick = 0;
  var mem = function (v) { try { if (v === undefined) return localStorage.getItem(KEY) || ''; if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (x) { /* bez pamćenja */ } return ''; };
  var state = function (s, text) { rec.setAttribute('data-s', s); if (text) q('[data-rec-s]').textContent = text; };
  var url = (root.getAttribute('data-ai') === 'chatgpt' ? 'https://chatgpt.com/?q=' : 'https://claude.ai/new?q=') + encodeURIComponent(root.getAttribute('data-msg'));
  var works = function () { return window.jsGovor && window.jsGovor.works; };
  function openRec(b) {
    open(rec, b, function () {
      if (!ta.value) ta.value = mem();
      q('[data-rec-l]').textContent = works() ? window.jsGovor.lang().toUpperCase() : '';
      if (ta.value.trim()) state('text');
      else if (works()) state('idle', 'Pritisni i pričaj');
      else { state('text'); ta.placeholder = 'Ovaj browser ne prepoznaje govor. Izdiktiraj mikrofonom na tastaturi ili ukucaj.'; }
    });
  }
  q('[data-rec-go]').addEventListener('click', function () { if (rec.getAttribute('data-s') !== 'busy') window.jsGovor.start(ta); });
  q('[data-rec-more]').addEventListener('click', function () { if (works()) { state('idle', 'Pritisni i nastavi'); window.jsGovor.start(ta); } else ta.focus(); });
  q('[data-rec-l]').addEventListener('click', function () { this.textContent = window.jsGovor.lang(window.jsGovor.lang() === 'sr' ? 'en' : 'sr').toUpperCase(); });
  ta.addEventListener('input', function () { mem(ta.value.trim()); });
  ta.addEventListener('govor', function (e) {
    var s = e.detail.state, now = rec.getAttribute('data-s');
    clearInterval(tick);
    if (s === 'rec') {
      var t0 = Date.now(), show = function () { var n = Math.floor((Date.now() - t0) / 1000); state('rec', Math.floor(n / 60) + ':' + ('0' + (n % 60)).slice(-2)); };
      show(); tick = setInterval(show, 500); tap();
    } else if (s === 'busy') state('busy', 'Pišem…');
    else if (s === 'err') state(ta.value.trim() ? 'text' : 'idle', e.detail.text);
    else if (now === 'rec' || now === 'busy') { if (ta.value.trim()) state('text'); else state('idle', 'Nisam čuo govor. Probaj ponovo.'); }
  });
  q('[data-rec-again]').href = url;
  q('[data-rec-send]').addEventListener('click', function () {
    var text = ta.value.trim(), b = this;
    if (text.length < 3) { ta.focus(); return; }
    if (window.jsGovor) window.jsGovor.stop();
    // Tab mora da se otvori u samom kliku (Safari); snimak stiže u bazu pre nego što korisnik pritisne Enter.
    window.open(url, '_blank', 'noopener');
    b.disabled = true;
    post('/talk/snimak', { raw: text }).then(function () { ta.value = ''; mem(''); state('sent'); waiting = true; return refresh(); }).catch(function () {}).then(function () { b.disabled = false; });
  });

  // ------------------------------------------------------------------ čim AI nešto upiše, strana to pokaže sama
  var ids = function () { return all('[data-pr]').map(function (x) { return x.getAttribute('data-pr'); }).join(); }, waiting = !!q('.tt-wait'), n = 0, asking = false;
  function look() {
    if (document.hidden || asking || ed || (rec.open && rec.getAttribute('data-s') !== 'sent')) return;
    asking = true;
    fetch('/talk/predlozi', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
      var live = q('[data-tt-live]'), fresh = j.ids.join() !== ids();
      if (!fresh && (j.at || '') === (live.getAttribute('data-at') || '')) return;
      var got = j.ids.length > all('[data-pr]').length;
      return refresh().then(function () {
        waiting = !!q('.tt-wait');
        if (!got) return;
        toast('AI je poslao predloge.'); tap('ok');
        if (rec.open) close(rec);
        var p = q('.tt-pr'); if (p && !pop.open) p.scrollIntoView({ block: 'start', behavior: 'smooth' });
      });
    }).catch(function () {}).then(function () { asking = false; });
  }
  setInterval(function () { if (waiting && ++n < 400) look(); }, 4000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) { n = 0; look(); } });

  var hash = /^#prica-(\d+)$/.exec(location.hash);
  if (hash) story(hash[1], { x: innerWidth / 2, y: innerHeight / 2 });
})();
