/* Izbačeni as a spreadsheet: autosaving cells + Excel-style header filters (checkbox value lists). */
(function () {
  var table = document.getElementById('xg');
  if (!table) return;
  var rows = [].slice.call(table.tBodies[0].querySelectorAll('tr[data-id]'));
  var filters = {}; // col -> Set of allowed values (absent = all)
  var EMPTY = '(prazno)';
  var countEl = document.getElementById('xgCount');
  var clearBtn = document.getElementById('xgClear');

  function cell(tr, col) { var i = tr.querySelector('[data-field="' + col + '"]'); return i ? i.value.trim() : ''; }
  function key(v) { return v === '' ? EMPTY : v; }

  // ---- autosave
  table.addEventListener('focusin', function (e) { var t = e.target; if (t.classList && t.classList.contains('xg-c')) t.dataset.orig = t.value; });
  table.addEventListener('keydown', function (e) {
    var t = e.target; if (!t.classList || !t.classList.contains('xg-c')) return;
    if (e.key === 'Enter') { e.preventDefault(); t.blur(); }
    if (e.key === 'Escape') { t.value = t.dataset.orig || ''; t.blur(); }
  });
  table.addEventListener('change', function (e) {
    var t = e.target; if (!t.classList || !t.classList.contains('xg-c')) return;
    var tr = t.closest('tr'); var td = t.parentNode;
    if (t.dataset.field === 'company' && !t.value.trim()) { t.value = t.dataset.orig || ''; return; }
    td.classList.remove('xg-ok', 'xg-err'); td.classList.add('xg-saving');
    fetch('/excluded/' + tr.dataset.id + '/field', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ field: t.dataset.field, value: t.value }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'Greška'); return j; }); })
      .then(function () { td.classList.remove('xg-saving'); td.classList.add('xg-ok'); t.dataset.orig = t.value; setTimeout(function () { td.classList.remove('xg-ok'); }, 1200); apply(); })
      .catch(function (err) { td.classList.remove('xg-saving'); td.classList.add('xg-err'); td.title = String(err.message || err); });
  });

  // ---- filters
  function apply() {
    var shown = 0;
    rows.forEach(function (tr) {
      var ok = Object.keys(filters).every(function (col) { return filters[col].has(key(cell(tr, col))); });
      tr.hidden = !ok; if (ok) shown++;
    });
    var active = Object.keys(filters);
    table.querySelectorAll('th[data-col]').forEach(function (th) { th.classList.toggle('xg-on', active.indexOf(th.dataset.col) >= 0); });
    countEl.textContent = active.length ? shown + ' od ' + rows.length + ' redova' : rows.length + ' redova';
    clearBtn.hidden = !active.length;
  }
  clearBtn.addEventListener('click', function () { filters = {}; apply(); });

  var pop = null;
  function close() { if (pop) { pop.remove(); pop = null; } }
  document.addEventListener('click', function (e) { if (pop && !pop.contains(e.target) && !e.target.classList.contains('xg-f')) close(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') close(); });

  table.querySelectorAll('.xg-f').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      var th = btn.closest('th'); var col = th.dataset.col;
      if (pop && pop.dataset.col === col) { close(); return; }
      close();
      // values from rows passing the OTHER filters (like Excel)
      var counts = {};
      rows.forEach(function (tr) {
        var pass = Object.keys(filters).every(function (c2) { return c2 === col || filters[c2].has(key(cell(tr, c2))); });
        if (!pass) return; var v = key(cell(tr, col)); counts[v] = (counts[v] || 0) + 1;
      });
      var vals = Object.keys(counts).sort(function (a, b) { if (a === EMPTY) return 1; if (b === EMPTY) return -1; return a.localeCompare(b, 'sr'); });
      var cur = filters[col];
      pop = document.createElement('div'); pop.className = 'xg-pop'; pop.dataset.col = col;
      pop.innerHTML = '<input type="search" class="xg-s" placeholder="Pretraži…"><label class="xg-all"><input type="checkbox" checked> <b>(Izaberi sve)</b></label><div class="xg-list"></div><div class="xg-act"><button type="button" class="btn btn-line btn-sm" data-a="cancel">Otkaži</button><button type="button" class="btn btn-go btn-sm" data-a="ok">OK</button></div>';
      var list = pop.querySelector('.xg-list');
      vals.forEach(function (v) {
        var l = document.createElement('label'); l.className = 'xg-v';
        var cb = document.createElement('input'); cb.type = 'checkbox'; cb.value = v; cb.checked = !cur || cur.has(v);
        var sp = document.createElement('span'); sp.textContent = v; if (v === EMPTY) sp.className = 'faint';
        var n = document.createElement('i'); n.textContent = counts[v];
        l.appendChild(cb); l.appendChild(sp); l.appendChild(n); list.appendChild(l);
      });
      var all = pop.querySelector('.xg-all input');
      function visibleBoxes() { return [].slice.call(list.querySelectorAll('.xg-v')).filter(function (l) { return !l.hidden; }).map(function (l) { return l.firstChild; }); }
      function syncAll() { var b = visibleBoxes(); all.checked = b.length > 0 && b.every(function (x) { return x.checked; }); all.indeterminate = !all.checked && b.some(function (x) { return x.checked; }); }
      syncAll();
      all.addEventListener('change', function () { visibleBoxes().forEach(function (x) { x.checked = all.checked; }); });
      list.addEventListener('change', syncAll);
      pop.querySelector('.xg-s').addEventListener('input', function (ev) {
        var q = ev.target.value.toLowerCase();
        list.querySelectorAll('.xg-v').forEach(function (l) { l.hidden = q && l.textContent.toLowerCase().indexOf(q) < 0; });
        // Excel: searching narrows the selection to matches
        if (q) list.querySelectorAll('.xg-v').forEach(function (l) { l.firstChild.checked = !l.hidden; });
        syncAll();
      });
      pop.addEventListener('click', function (ev) {
        var a = ev.target.dataset && ev.target.dataset.a; if (!a) return;
        if (a === 'ok') {
          var boxes = [].slice.call(list.querySelectorAll('input'));
          var sel = boxes.filter(function (x) { return x.checked; }).map(function (x) { return x.value; });
          if (sel.length === boxes.length) delete filters[col]; else filters[col] = new Set(sel);
          apply();
        }
        close();
      });
      document.body.appendChild(pop);
      var r = th.getBoundingClientRect();
      pop.style.top = (window.scrollY + r.bottom + 4) + 'px';
      pop.style.left = Math.max(8, Math.min(window.scrollX + r.left, window.scrollX + document.documentElement.clientWidth - pop.offsetWidth - 8)) + 'px';
      pop.querySelector('.xg-s').focus();
    });
  });
  apply();
})();
