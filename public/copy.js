(function () {
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-copy]');
    if (!b) return;
    var el = document.getElementById(b.getAttribute('data-copy'));
    if (!el) return;
    var done = function () { var back = window.jsLabel(b, 'Kopirano'); setTimeout(back, 1400); };
    if (navigator.clipboard) navigator.clipboard.writeText(el.value).then(done, function () { el.select(); document.execCommand('copy'); done(); });
    else { el.select(); document.execCommand('copy'); done(); }
  });
})();
(function () {
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-copy-text]');
    if (!b) return;
    var t = b.getAttribute('data-copy-text');
    var done = function () { var back = window.jsLabel(b, 'Kopirano'); setTimeout(back, 1400); };
    if (navigator.clipboard) navigator.clipboard.writeText(t).then(done);
  });
})();
