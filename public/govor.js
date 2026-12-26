// Mikrofon uz svako veće polje (25.12.2026): pritisni, pričaj, pritisni ponovo, a tekst stoji u polju.
// Vlasnik: snimak ide na /voice/text (Whisper), u delovima od 2 minuta. Tester: govor prepoznaje njegov browser, ništa ne izlazi iz njega.
// Preskaču se polja sa data-no-mic i veliki urednici Markdown-a. Drugi skriptovi: window.jsGovor.start(polje).
(function () {
  'use strict';
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var srv = document.body && document.body.getAttribute('data-govor') === 'srv' && navigator.mediaDevices && window.MediaRecorder;
  var MIC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 14.5a3 3 0 0 0 3-3v-4a3 3 0 0 0-6 0v4a3 3 0 0 0 3 3zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3"/></svg>';
  var SEG = 120000, MAX = 20 * 60000, KEY = 'jobseeker.voice.lang';
  var on = null; // { ta, btn, stop }
  var lang = function () { try { return localStorage.getItem(KEY) === 'en' ? 'en' : 'sr'; } catch (e) { return 'sr'; } };
  var time = function (ms) { var s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); };

  function put(ta, text) {
    ta.value = (ta.value.trim() ? ta.value.replace(/\s*$/, ' ') : '') + text;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function look(btn, state, text) {
    if (btn._ta) btn._ta.dispatchEvent(new CustomEvent('govor', { detail: { state: state || '', text: text || '' } }));
    btn.classList.toggle('rec', state === 'rec');
    btn.classList.toggle('busy', state === 'busy');
    btn.innerHTML = (state === 'rec' && window.jsMi ? window.jsMi.svg('slusa') : MIC) + (text ? '<span>' + text + '</span>' : btn._big && !state ? '<span>Pričaj</span>' : '');
    btn.setAttribute('aria-label', state === 'rec' ? 'Završi snimanje' : 'Pričaj umesto kucanja');
    btn.setAttribute('aria-pressed', state === 'rec' ? 'true' : 'false');
    var l = btn.parentNode.querySelector('.gv-l');
    if (state === 'rec' && !l) {
      l = document.createElement('button'); l.type = 'button'; l.className = 'gv-l'; l.textContent = lang().toUpperCase();
      l.title = 'Jezik na kom pričaš';
      l.addEventListener('click', function () { var n = lang() === 'sr' ? 'en' : 'sr'; try { localStorage.setItem(KEY, n); } catch (e) { /* bez pamćenja */ } l.textContent = n.toUpperCase(); if (on && on.lang) on.lang(n); });
      btn.parentNode.insertBefore(l, btn);
    } else if (state !== 'rec' && l) l.remove();
  }
  function say(btn, text) { look(btn, 'err', text); setTimeout(function () { if (!on || on.btn !== btn) look(btn); }, 5000); }

  function viaServer(ta, btn) {
    var stream, rec, segs = [], ending = false, t0 = Date.now(), tick, cut;
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (s) {
      stream = s; t0 = Date.now();
      look(btn, 'rec', '0:00');
      tick = setInterval(function () { var m = Date.now() - t0, x = btn.querySelector('span:last-child'); if (x) x.textContent = time(m); if (m > MAX) end(); }, 500);
      seg();
    }).catch(function () { on = null; say(btn, 'Dozvoli mikrofon u browseru'); });
    function mime() { return ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].filter(function (t) { return MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t); })[0]; }
    // Svaki deo je zaseban snimak, da bude ispravan fajl i kad je razgovor dug.
    function seg() {
      var type = mime(), parts = [];
      rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      rec.ondataavailable = function (e) { if (e.data && e.data.size) parts.push(e.data); };
      rec.onstop = function () { if (parts.length) segs.push(new Blob(parts, { type: rec.mimeType || type || 'audio/webm' })); if (ending) send(); else seg(); };
      rec.start();
      cut = setTimeout(function () { if (rec && rec.state === 'recording') rec.stop(); }, SEG);
    }
    function end() {
      if (ending) return; ending = true;
      clearInterval(tick); clearTimeout(cut);
      look(btn, 'busy', 'Pišem…');
      if (rec && rec.state === 'recording') rec.stop(); else send();
    }
    function send() {
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      on = null;
      if (!segs.length) { say(btn, 'Snimak je prazan'); return; }
      var fd = new FormData();
      segs.forEach(function (b, i) { fd.append('audio', b, 'deo' + i + (b.type.indexOf('mp4') >= 0 ? '.m4a' : '.webm')); });
      fd.append('lang', lang());
      fetch('/voice/text', { method: 'POST', body: fd, credentials: 'same-origin' })
        .then(function (r) { return r.json().catch(function () { return { error: 'Greška servera (' + r.status + ')' }; }); })
        .then(function (j) { if (j && j.ok) { put(ta, j.text); look(btn); if (window.jsTap) window.jsTap('ok'); } else say(btn, (j && j.error) || 'Nije uspelo, probaj ponovo'); })
        .catch(function () { say(btn, 'Nema veze, probaj ponovo'); });
    }
    return { stop: end };
  }

  function viaBrowser(ta, btn) {
    var r = new SR(), base = ta.value.trim() ? ta.value.replace(/\s*$/, ' ') : '', t0 = Date.now(), tick, done = false, again = false;
    r.lang = lang() === 'en' ? 'en-US' : 'sr-RS'; r.interimResults = true; r.continuous = true;
    r.onstart = function () { look(btn, 'rec', time(Date.now() - t0)); if (!tick) tick = setInterval(function () { var x = btn.querySelector('span:last-child'); if (x) x.textContent = time(Date.now() - t0); }, 500); };
    r.onresult = function (e) {
      var a = '', b = '';
      for (var i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) a += e.results[i][0].transcript + ' '; else b += e.results[i][0].transcript; }
      ta.value = (base + a + b).replace(/[ \t]+/g, ' ').trimStart();
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    };
    r.onerror = function (e) { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { done = true; fin(); say(btn, 'Dozvoli mikrofon u browseru'); } };
    r.onend = function () { if (again) { again = false; base = ta.value.trim() ? ta.value.replace(/\s*$/, ' ') : ''; try { r.start(); return; } catch (x) { /* gotovo */ } } if (!done) { fin(); look(btn); } };
    function fin() { clearInterval(tick); on = null; ta.dispatchEvent(new Event('change', { bubbles: true })); }
    try { r.start(); } catch (e) { on = null; look(btn); return null; }
    return { stop: function () { try { r.stop(); } catch (e) { fin(); look(btn); } }, lang: function (n) { r.lang = n === 'en' ? 'en-US' : 'sr-RS'; again = true; try { r.stop(); } catch (e) { again = false; } } };
  }

  function start(ta) {
    attach(ta);
    var btn = ta._gv; if (!btn) { ta.focus(); return; }
    if (on) { var same = on.ta === ta; on.stop(); if (same) return; }
    var job = srv ? viaServer(ta, btn) : viaBrowser(ta, btn);
    if (job) on = { ta: ta, btn: btn, stop: job.stop, lang: job.lang };
  }

  function attach(ta) {
    if (ta._gv || (!srv && !SR)) return;
    var box = document.createElement('span'); box.className = 'gv';
    ta.parentNode.insertBefore(box, ta); box.appendChild(ta);
    var bar = document.createElement('span'); bar.className = 'gv-b';
    var btn = document.createElement('button'); btn.type = 'button'; btn.className = 'gv-m';
    btn._big = ta.hasAttribute('data-govor-big');
    bar.appendChild(btn); box.appendChild(bar);
    ta._gv = btn; btn._ta = ta; look(btn);
    btn.addEventListener('click', function (e) { e.preventDefault(); start(ta); });
  }
  function all() {
    document.querySelectorAll('textarea').forEach(function (t) {
      if (t.hasAttribute('data-no-mic') || t.readOnly || t.disabled || t.hidden || t.hasAttribute('data-md') || /\b(mono-ta|md-edit)\b/.test(t.className) || getComputedStyle(t).display === 'none') return;
      attach(t);
    });
  }
  window.jsGovor = { start: start, stop: function () { if (on) on.stop(); }, attach: attach, all: all, lang: function (n) { if (n) try { localStorage.setItem(KEY, n === 'en' ? 'en' : 'sr'); } catch (e) { /* bez pamćenja */ } return lang(); }, works: !!(srv || SR) };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
  document.addEventListener('js:swapped', all);
  document.addEventListener('submit', function () { if (on && !srv) on.stop(); }, true);
})();
