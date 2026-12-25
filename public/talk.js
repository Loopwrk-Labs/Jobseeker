/* „Pričaj“ (14.12., #2): korisnik ispriča deo profila ili talk track-a glasom. Govor postaje tekst preko govor.js,
   pa se otvara korisnikov Claude ili ChatGPT sa upisanom porukom. Njegov AI (njegov nalog, njegovi tokeni) poziva
   Jobseeker alat update_profile. Ova strana onda sama primeti izmenu i ponudi osvežavanje. */
(function () {
  'use strict';
  var form = document.querySelector('form[data-profile-form],[data-talk-root]');
  if (!form) return;
  var ai = form.getAttribute('data-ai') === 'chatgpt' ? 'chatgpt' : 'claude';
  var pop = null, activeBtn = null;

  function stop() { if (window.jsGovor) window.jsGovor.stop(); }
  function close() { stop(); if (pop) { pop.remove(); pop = null; } activeBtn = null; }

  function message(section, label, text) {
    if (section.indexOf('talk:') === 0) {
      return 'Ažuriraj moj Jobseeker talk track, deo „' + section.slice(5) + '“. Prvo pozovi Jobseeker alat read_rules sa keys ["talk_track"], pa update_profile sa section "talk_track" i title "' + section.slice(5) + '". ' +
        'Pošalji ceo taj deo: ono što već piše i ono što sam sada rekao, kao kratke bulete po pravilima. Ništa ne izmišljaj, brojeve prepiši tačno. Na kraju mi napiši šta si upisao.\n\nMoja poruka:\n' + text.trim().slice(0, 3000);
    }
    var where = section === 'uslovi' ? 'uslovi (section "facts")' : section.indexOf('sec:') === 0 ? 'sekcija „' + section.slice(4) + '“ (section "other", title "' + section.slice(4) + '")' : section === 'osnovno' ? 'osnovno: ime, naziv pozicije, lokacija i kontakt (sections "name", "headline", "intro")' : '„' + label + '“ (section "' + section + '")';
    return 'Ažuriraj moj Jobseeker profil, deo ' + where + '. Prvo pozovi Jobseeker alat read_rules sa keys ["profile"], pa update_profile. ' +
      'Upiši samo ono što piše u mojoj poruci ili već piše u profilu: ništa ne izmišljaj, brojeve i rezultate prepiši tačno, ne briši ono što nisam pomenuo. ' +
      'Na kraju mi napiši šta si upisao.\n\nMoja poruka:\n' + text.trim().slice(0, 3000);
  }
  function aiUrl(which, msg) {
    return which === 'chatgpt' ? 'https://chatgpt.com/?q=' + encodeURIComponent(msg) : 'https://claude.ai/new?q=' + encodeURIComponent(msg);
  }

  var watch = null;
  function watchForUpdate() {
    if (watch) return;
    var since = null, n = 0;
    fetch('/profile/updated', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) { since = j.at; });
    watch = setInterval(function () {
      if (document.hidden) return;
      if (++n > 60) { clearInterval(watch); watch = null; return; }
      fetch('/profile/updated', { credentials: 'same-origin' }).then(function (r) { return r.json(); }).then(function (j) {
        if (since !== null && j.at && j.at !== since) {
          clearInterval(watch); watch = null;
          var b = document.createElement('div');
          b.className = 'flash pe-updated';
          b.innerHTML = '<span>Tvoj AI je upisao izmenu. </span><a class="btn btn-go btn-sm" href="' + location.pathname + location.search + '">Osveži i pogledaj</a>';
          form.parentNode.insertBefore(b, form);
          b.scrollIntoView({ block: 'center', behavior: 'smooth' });
        }
      }).catch(function () {});
    }, 5000);
  }

  function open(btn) {
    close();
    activeBtn = btn;
    var section = btn.getAttribute('data-talk');
    var label = btn.getAttribute('data-talk-label') || section;
    pop = document.createElement('div');
    pop.className = 'pe-talkpop';
    pop.innerHTML =
      '<div class="tp-h"><b>' + label.replace(/</g, '&lt;') + '</b><button type="button" class="pe-x" data-tp-close aria-label="Zatvori"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>' +
      '<p class="faint tp-hint">' + (window.jsGovor && window.jsGovor.works ? 'Pričaj slobodno, na srpskom ili engleskom. Kad završiš, pritisni mikrofon. Tekst možeš da ispraviš.' : 'Ovaj browser ne prepoznaje govor. Ukucaj ili izdiktiraj (mikrofon na tastaturi telefona).') + '</p>' +
      '<textarea rows="5" class="tp-text" placeholder="Ovde se pojavljuje šta si rekao…"></textarea>' +
      '<div class="tp-a">' +
      '<span class="tp-sp"></span>' +
      '<button type="button" class="btn btn-sm ' + (ai === 'claude' ? 'btn-go' : 'btn-line') + '" data-tp-send="claude">Pošalji u Claude</button>' +
      '<button type="button" class="btn btn-sm ' + (ai === 'chatgpt' ? 'btn-go' : 'btn-line') + '" data-tp-send="chatgpt">Pošalji u ChatGPT</button>' +
      '</div><p class="faint tp-foot">Otvara se tvoj AI sa upisanom porukom: pritisni Enter. Ide preko tvog naloga. Kad AI završi, ova strana to primeti sama.</p>';
    var sec = btn.closest('section,.panel') || form;
    sec.appendChild(pop);
    var ta = pop.querySelector('.tp-text');
    pop.querySelector('[data-tp-close]').onclick = close;
    pop.querySelectorAll('[data-tp-send]').forEach(function (b) {
      b.onclick = function () {
        stop();
        var txt = ta.value.trim();
        if (txt.length < 5) { ta.focus(); return; }
        window.open(aiUrl(b.getAttribute('data-tp-send'), message(section, label, txt)), '_blank', 'noopener');
        pop.querySelector('.tp-foot').textContent = 'Poslato. Kad tvoj AI završi, ovde se pojavi „Osveži“.';
        watchForUpdate();
      };
    });
    if (window.jsGovor && window.jsGovor.works) window.jsGovor.start(ta); else ta.focus();
  }

  form.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-talk]');
    if (!b) return;
    e.preventDefault();
    if (b === activeBtn && pop) { close(); return; }
    open(b);
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && pop) close(); });
})();
