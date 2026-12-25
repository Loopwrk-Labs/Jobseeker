// Male animacije (25.12.2026). Pokret postoji samo kad se nešto dešava (učitavanje, agent radi, snimanje)
// ili kad korisnik nešto dodirne: tada ikonica odradi jedan krug i vrati se u miran položaj.
// Miran crtež stiže sa servera (Mi u src/views/icon.tsx); ovde su pokretne verzije istih crteža.
// Kadrovi (@keyframes mi-…) su u style.css. Provera svih: test/mikro.test.ts.
(function () {
  'use strict';
  var still = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
  var quiet = function () { return !!(still && still.matches); };

  function a(k, o, l, x) { return 'class="mi-a' + (x ? ' ' + x : '') + '" style="animation-name:mi-' + k + (o ? ';transform-origin:' + o : '') + (l ? ';--ml:' + l + 's' : '') + '"'; }
  var F = 'mi-f';
  var ROBOT = '<rect x="6" y="9" width="12" height="9.6" rx="2.6"/><path d="M12 9V6M3.5 12.6v2.6M20.5 12.6v2.6"/>';
  var OCI = 'd="M9.7 13v1.4M14.3 13v1.4"';
  // naziv: [trajanje u sekundama, crtež, kašnjenje poslednjeg dela]
  var A = {
    kapsula: [1.8, '<rect x="3" y="8.4" width="18" height="7.2" rx="3.6"/><rect x="5.5" y="10.7" width="4.4" height="2.6" rx="1.3" ' + a('setaj', '7.7px 12px', 0, F) + '/>'],
    pisese: [2.6, '<path d="M7 4h7l4 4v12H7zM14 4v4.2h4"/>' + [['M9.7 11.2h5.6', 0], ['M9.7 14h5.6', 0.22], ['M9.7 16.8h3.4', 0.44]].map(function (p) { return '<path d="' + p[0] + '" pathLength="1" stroke-dasharray="1" ' + a('pisi', '', p[1]) + '/>'; }).join(''), 0.5],
    agent: [3, ROBOT + '<path ' + OCI + ' ' + a('trep', '12px 13.7px') + '/>'],
    gotov: [2.8, '<g ' + a('hop') + '>' + ROBOT + '<path ' + OCI + ' ' + a('nestani') + '/><path d="M9.2 13.8l2 2 3.8-4" pathLength="1" stroke-dasharray="1" opacity="0" ' + a('pojavi') + '/></g>'],
    slusa: [1.3, '<path d="M12 14.5a2.8 2.8 0 0 0 2.8-2.8V7.6a2.8 2.8 0 0 0-5.6 0v4.1a2.8 2.8 0 0 0 2.8 2.8zM12 17.5V20M9.5 20h5"/>' + [['M6 10.4v2.4', '6px', 0], ['M18 10.4v2.4', '18px', 0.12], ['M3 11v1.2', '3px', 0.24], ['M21 11v1.2', '21px', 0.3]].map(function (p) { return '<path d="' + p[0] + '" ' + a('glas', p[1] + ' 11.6px', p[2]) + '/>'; }).join(''), 0.3],
    zvono: [2.4, '<path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 5.5 2 6.5 2 6.5h-15s2-1 2-6.5" ' + a('zvoni', '12px 4px') + '/><path d="M10.2 19a2 2 0 0 0 3.6 0" ' + a('klatno') + '/>'],
    ok: [0.45, '<path d="M5.5 12.5l4.2 4.2L18.5 8" pathLength="1" stroke-dasharray="1" ' + a('crtaj') + '/>'],
    posalji: [1.6, '<path d="M4.5 12 19.5 5l-4.5 14.5-3.5-6zM11.5 13.5l8-8.5" ' + a('leti') + '/>'],
    download: [1.3, '<path d="M12 5v11M7.5 11.5 12 16l4.5-4.5" ' + a('dole') + '/><path d="M5 19h14" ' + a('tacna') + '/>'],
    izmeni: [1.7, '<path d="M4.5 17l.9-3.6L13 5.8l2.7 2.7L8.1 16.1z" ' + a('olovka', '6px 17px') + '/><path d="M5 20.3h13" pathLength="1" stroke-dasharray="1" ' + a('linija') + '/>'],
    kopiraj: [1.2, '<path d="M5 15V5h10" ' + a('odvoji') + '/><path d="M11 9h6.5a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z"/>'],
    obrisi: [1.3, '<path d="M7 9l.9 10.5h8.2L17 9M10.3 12v4.5M13.7 12v4.5"/><path d="M5 7h14M10 7V5h4v2" ' + a('poklopac', '19px 7px') + '/>'],
    otvori: [1.3, '<path d="M9 6.5H6V18h11.5v-3"/><path d="M13 5h6v6M19 5l-8.5 8.5" ' + a('napolje') + '/>'],
    izlaz: [1.3, '<path d="M14 5H6v14h8"/><path d="M11 12h9M17 8.5l3.5 3.5-3.5 3.5" ' + a('izadji') + '/>'],
  };
  function svg(n, once) {
    return '<svg class="mi-s" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="--md:' + A[n][0] + 's' + (once ? ';--mn:1' : '') + '">' + A[n][1] + '</svg>';
  }
  /** Jedan krug, pa nazad na miran crtež. */
  function play(el, name, after) {
    name = name || el.getAttribute('data-mi');
    if (!A[name] || el._mi || quiet()) { if (after && !el._mi) after(); return; }
    var rest = el.innerHTML;
    el.innerHTML = svg(name, true);
    el._mi = setTimeout(function () { el._mi = 0; if (el.querySelector('.mi-s')) el.innerHTML = rest; if (after) after(); }, (A[name][0] + (A[name][2] || 0)) * 1000);
  }
  window.jsMi = { svg: svg, play: play };

  /** Menja samo tekst dugmeta (ikonica ostaje) i vraća funkciju koja vraća stari tekst. */
  window.jsLabel = function (b, text) {
    var n = null;
    b.childNodes.forEach(function (x) { if (x.nodeType === 3 && x.nodeValue.trim()) n = x; });
    if (!n) { var o = b.textContent; b.textContent = text; return function () { b.textContent = o; }; }
    if (b._was == null) b._was = n.nodeValue;
    n.nodeValue = text;
    return function () { if (b._was != null) { n.nodeValue = b._was; b._was = null; } };
  };

  // ---- Dugmad: ikonica se pomeri jednom na prelaz (na telefonu na dodir).
  document.addEventListener('pointerover', function (e) {
    var h = e.target.closest && e.target.closest('a,button,summary');
    if (!h || h.disabled || (e.relatedTarget && h.contains(e.relatedTarget))) return;
    var m = h.querySelector('.mi[data-mi]');
    if (m && !m.hasAttribute('data-mi-live')) play(m);
  });

  // ---- Status: krug se dopuni kad se faza promeni.
  var PART = { ready: 0.25, applied: 0.5, interview: 0.75, offer: 1 };
  function fill(mark, status) {
    if (!mark || quiet()) return;
    var ring = '<svg class="mi-s" viewBox="0 0 16 16" aria-hidden="true" style="--md:.7s;--mn:1"><circle cx="8" cy="8" r="6.7" fill="none" stroke="currentColor" stroke-width="1.6"/>', c = 13.823, rest = mark.innerHTML;
    if (PART[status]) ring += '<circle cx="8" cy="8" r="2.2" fill="none" stroke="currentColor" stroke-width="4.4" transform="rotate(-90 8 8)" stroke-dasharray="' + c * PART[status] + ' ' + c + '" ' + a('dopuni') + '/>';
    else if (status === 'rejected') ring += '<path d="M4 12l8-8" stroke="currentColor" stroke-width="1.6" fill="none" pathLength="1" stroke-dasharray="1" ' + a('crtaj') + '/>';
    else return;
    mark.innerHTML = ring + '</svg>';
    setTimeout(function () { mark.innerHTML = rest; }, 720);
  }
  var stage = null;
  document.addEventListener('submit', function (e) {
    var f = e.target, b = e.submitter;
    if (f.classList && f.classList.contains('stg') && b && b.getAttribute('aria-pressed') !== 'true') stage = b.value;
  }, true);
  document.addEventListener('js:dropped', function (e) { fill(e.detail.col.querySelector('.col-head .smk'), e.detail.status); });

  // ---- Danas: kvačica se iscrta, red se utiša, pa tek onda stigne nova lista.
  window.jsHold = function (form, btn, sentAt) {
    return btn && btn.classList.contains('okb') && !quiet() ? Math.max(0, 520 - (Date.now() - sentAt)) : 0;
  };
  document.addEventListener('submit', function (e) {
    var b = e.submitter;
    if (e.defaultPrevented || !b || !b.classList.contains('okb')) return;
    b.classList.add('done');
    b.innerHTML = svg('ok', true);
  }, true);

  // ---- Otvaranje strane: brojke se iscrtaju jednom (klasu js-draw prvo stavlja skripta u <head>).
  var root = document.documentElement, path = location.pathname;
  function draw(el) { if (quiet()) return; el.classList.add('js-draw'); clearTimeout(el._d); el._d = setTimeout(function () { el.classList.remove('js-draw'); }, 1900); }
  if (root.classList.contains('js-draw')) draw(root);
  document.addEventListener('js:panel', function () { var b = document.querySelector('.sp-wrap .sp-body'); if (b) draw(b); });

  // ---- Kapsula: vidi se samo ako strana ne stigne odmah.
  var kap = null, wait = 0;
  function busy() {
    clearTimeout(wait);
    wait = setTimeout(function () {
      if (!kap) { kap = document.createElement('div'); kap.className = 'mi-kap'; kap.setAttribute('role', 'status'); kap.innerHTML = svg('kapsula') + '<span class="vh">Učitavam</span>'; document.body.appendChild(kap); }
      requestAnimationFrame(function () { if (kap) kap.classList.add('in'); });
      wait = setTimeout(idle, 9000);
    }, 350);
  }
  function idle() { clearTimeout(wait); if (kap) { kap.remove(); kap = null; } }
  document.addEventListener('click', function (e) {
    var l = e.target.closest && e.target.closest('a[href]');
    if (e.defaultPrevented || !l || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || l.target === '_blank' || l.hasAttribute('download') || l.hasAttribute('data-panel')) return;
    var u = new URL(l.href, location.href);
    if (u.origin !== location.origin || /\/file$|\.\w{2,4}$/.test(u.pathname) || (u.hash && u.pathname + u.search === location.pathname + location.search)) return;
    setTimeout(function () { if (!e.defaultPrevented) busy(); }, 0);
  });
  window.addEventListener('pageshow', idle);
  document.addEventListener('js:busy', busy);
  document.addEventListener('js:idle', idle);

  // ---- Agent: robot trepće dok agent stvarno radi (server gleda poslednju proveru platforme).
  var live = 0;
  function chip() { return document.querySelector('[data-agent-live]'); }
  function show(c, on, text) {
    var m = c.querySelector('.mi'), t = c.querySelector('[data-agent-text]'), was = c.getAttribute('data-agent-live') === '1';
    c.setAttribute('data-agent-live', on ? '1' : '0');
    if (t && text) t.textContent = text;
    if (!m) return;
    if (on) { m.setAttribute('data-mi-live', ''); if (!quiet() && !m.querySelector('.mi-s')) { m._rest = m._rest || m.innerHTML; m.innerHTML = svg('agent'); } }
    else { if (was) c.classList.add('zavrsio'); m.removeAttribute('data-mi-live'); if (m._rest) { m.innerHTML = m._rest; m._rest = null; } if (was) play(m, 'gotov'); }
  }
  function ask() {
    clearTimeout(live);
    var c = chip();
    if (!c || document.hidden) return;
    fetch('/agent/live', { credentials: 'same-origin', headers: { accept: 'application/json' } }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var now = chip();
      if (!j || !now) return;
      if (j.on || now.getAttribute('data-agent-live') === '1') show(now, j.on, j.text);
      if (j.on) live = setTimeout(ask, 25000);
    }).catch(function () {});
  }
  function wake() { var c = chip(); clearTimeout(live); if (c && c.getAttribute('data-agent-live') === '1') { show(c, true); live = setTimeout(ask, 25000); } }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) ask(); });

  // ---- Zvono: zazvoni jednom kad na Danas stigne nešto što pre nije bilo tu.
  function ring() {
    var d = document.querySelector('[data-novo]'), z = document.querySelector('.notif-pop summary .mi');
    if (!d) return;
    var keys = d.getAttribute('data-novo').split(' ').filter(Boolean), seen = null;
    try { seen = JSON.parse(localStorage.getItem('js-novo') || 'null'); localStorage.setItem('js-novo', JSON.stringify(keys)); } catch (e) { return; }
    if (z && Array.isArray(seen) && keys.some(function (k) { return seen.indexOf(k) < 0; })) setTimeout(function () { play(z); }, 700);
  }

  document.addEventListener('js:swapped', function () {
    idle();
    if (location.pathname !== path) { path = location.pathname; draw(root); }
    if (stage) { fill(document.querySelector('.stg [aria-pressed="true"] .smk'), stage); stage = null; }
    wake(); ring();
  });
  wake(); ring();
})();
