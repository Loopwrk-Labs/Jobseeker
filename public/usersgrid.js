/* Korisnici (#5): ćelije Ime i Email se menjaju na mestu i čuvaju same, kao na Izbačenima. */
(function () {
  var t = document.getElementById('ug');
  if (!t) return;
  t.addEventListener('focusin', function (e) { var i = e.target; if (i.classList && i.classList.contains('xg-c')) i.dataset.orig = i.value; });
  t.addEventListener('keydown', function (e) {
    var i = e.target; if (!i.classList || !i.classList.contains('xg-c')) return;
    if (e.key === 'Enter') { e.preventDefault(); i.blur(); }
    if (e.key === 'Escape') { i.value = i.dataset.orig || ''; i.blur(); }
  });
  t.addEventListener('change', function (e) {
    var i = e.target; if (!i.classList || !i.classList.contains('xg-c')) return;
    var td = i.parentNode; var tr = i.closest('tr');
    if (!i.value.trim()) { i.value = i.dataset.orig || ''; return; }
    if (i.dataset.field === 'email' && !confirm('Promeniti email za prijavu u „' + i.value.trim() + '“? Korisnik se od sada prijavljuje novom adresom.')) { i.value = i.dataset.orig || ''; return; }
    td.classList.remove('xg-ok', 'xg-err'); td.classList.add('xg-saving'); td.title = '';
    fetch('/users/' + tr.dataset.id + '/field', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ field: i.dataset.field, value: i.value }) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok || !j.ok) throw new Error(j.error || 'Greška'); }); })
      .then(function () { td.classList.remove('xg-saving'); td.classList.add('xg-ok'); i.dataset.orig = i.value; setTimeout(function () { td.classList.remove('xg-ok'); }, 1200); })
      .catch(function (err) { td.classList.remove('xg-saving'); td.classList.add('xg-err'); td.title = String(err.message || err); if (window.jsToast) window.jsToast(String(err.message || err), 'err'); i.value = i.dataset.orig || ''; });
  });
})();
