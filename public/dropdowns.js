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
