/* Profil kao forma (14.12.): mali rich text editor (B, I, lista), liste rezultata, oznake (tagovi)
   i nove sekcije. Ispod haube se sve čuva kao Markdown, korisnik ga ne vidi. */
(function () {
  'use strict';

  // ------------------------------------------------------------ HTML → Markdown (samo ono što editor pravi)
  function inline(node) {
    var out = '';
    node.childNodes.forEach(function (n) {
      if (n.nodeType === 3) { out += n.nodeValue.replace(/ /g, ' '); return; }
      if (n.nodeType !== 1) return;
      var t = n.tagName;
      var inner = inline(n);
      if (t === 'BR') out += '\n';
      else if ((t === 'B' || t === 'STRONG') && inner.trim()) out += '**' + inner.trim() + '**' + (/\s$/.test(inner) ? ' ' : '');
      else if ((t === 'I' || t === 'EM') && inner.trim()) out += '*' + inner.trim() + '*' + (/\s$/.test(inner) ? ' ' : '');
      else if (t === 'A' && n.getAttribute('href') && /^https?:/i.test(n.getAttribute('href'))) out += inner === n.getAttribute('href') ? inner : '[' + inner + '](' + n.getAttribute('href') + ')';
      else if (t === 'DIV' || t === 'P') out += '\n' + inner + '\n';
      else out += inner;
    });
    return out;
  }
  function toMd(root) {
    var blocks = [];
    var para = '';
    function flush() { var p = para.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim(); if (p) blocks.push(p); para = ''; }
    root.childNodes.forEach(function (n) {
      if (n.nodeType === 1 && (n.tagName === 'UL' || n.tagName === 'OL')) {
        flush();
        var i = 0;
        var items = [];
        n.querySelectorAll(':scope > li').forEach(function (li) {
          i++;
          var txt = inline(li).replace(/\s*\n\s*/g, ' ').trim();
          if (txt) items.push((n.tagName === 'OL' ? i + '. ' : '- ') + txt);
        });
        if (items.length) blocks.push(items.join('\n'));
      } else if (n.nodeType === 1 && (n.tagName === 'P' || n.tagName === 'DIV' || /^H\d$/.test(n.tagName))) {
        flush();
        para = inline(n);
        flush();
      } else if (n.nodeType === 1 && n.tagName === 'BR') {
        para += '\n';
      } else {
        para += n.nodeType === 3 ? n.nodeValue.replace(/ /g, ' ') : inline({ childNodes: [n] });
      }
    });
    flush();
    return blocks.join('\n\n');
  }
  window.jsHtmlToMd = toMd;

  // ------------------------------------------------------------ rich editor
  function setupRich(box) {
    var ed = box.querySelector('[contenteditable]');
    var hidden = box.querySelector('textarea[data-md]');
    if (!ed || !hidden) return;
    var sync = function () { hidden.value = toMd(ed); };
    ed.addEventListener('input', sync);
    ed.addEventListener('blur', sync);
    // Paste as plain text (no foreign styles).
    ed.addEventListener('paste', function (e) {
      e.preventDefault();
      var t = (e.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, t);
    });
    box.querySelectorAll('[data-cmd]').forEach(function (b) {
      b.addEventListener('mousedown', function (e) { e.preventDefault(); });
      b.addEventListener('click', function () {
        ed.focus();
        document.execCommand(b.getAttribute('data-cmd'), false, null);
        sync();
      });
    });
    box.querySelectorAll('[data-rawtoggle]').forEach(function (b) {
      b.addEventListener('click', function () {
        var raw = box.classList.toggle('raw');
        if (!raw) { /* back to rich: server-free re-render is not possible, keep text as plain paragraphs */
          ed.innerText = hidden.value;
        }
        b.textContent = raw ? 'Uređivač' : 'Običan tekst';
      });
    });
    hidden.addEventListener('input', function () { /* raw mode edits */ });
  }

  // ------------------------------------------------------------ lista (rezultati)
  function setupList(box) {
    var name = box.getAttribute('data-list');
    var add = box.querySelector('[data-add]');
    function row(val) {
      var d = document.createElement('div');
      d.className = 'pe-li';
      var i = document.createElement('textarea');
      i.name = name; i.rows = 2; i.value = val || '';
      i.placeholder = box.getAttribute('data-ph') || '';
      var x = document.createElement('button');
      x.type = 'button'; x.className = 'pe-x'; x.setAttribute('aria-label', 'Ukloni'); x.textContent = '×';
      x.addEventListener('click', function () { d.remove(); });
      d.appendChild(i); d.appendChild(x);
      return d;
    }
    box.querySelectorAll('.pe-li .pe-x').forEach(function (x) { x.addEventListener('click', function () { x.parentNode.remove(); }); });
    if (add) add.addEventListener('click', function () { var r = row(''); box.insertBefore(r, add); r.querySelector('textarea').focus(); });
  }

  // ------------------------------------------------------------ oznake (kompetencije)
  function setupTags(box) {
    var hidden = box.querySelector('input[type=hidden]');
    var input = box.querySelector('input[type=text]');
    var list = box.querySelector('.pe-tags');
    function vals() { return [].map.call(list.querySelectorAll('.pe-tag'), function (t) { return t.getAttribute('data-v'); }); }
    function sync() { hidden.value = vals().join('; '); }
    function addTag(v) {
      v = v.replace(/[;\n]+/g, ' ').trim();
      if (!v || vals().indexOf(v) >= 0) return;
      var s = document.createElement('span');
      s.className = 'pe-tag'; s.setAttribute('data-v', v);
      s.textContent = v;
      var x = document.createElement('button');
      x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Ukloni ' + v);
      x.addEventListener('click', function () { s.remove(); sync(); });
      s.appendChild(x);
      list.appendChild(s);
      sync();
    }
    list.querySelectorAll('.pe-tag button').forEach(function (x) { x.addEventListener('click', function () { x.parentNode.remove(); sync(); }); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ';' || (e.key === ',' && !/\([^)]*$/.test(input.value))) { e.preventDefault(); addTag(input.value); input.value = ''; }
      else if (e.key === 'Backspace' && !input.value) { var last = list.querySelector('.pe-tag:last-child'); if (last) { last.remove(); sync(); } }
    });
    input.addEventListener('blur', function () { if (input.value.trim()) { addTag(input.value); input.value = ''; } });
  }

  // ------------------------------------------------------------ nove sekcije
  function setupSections(form) {
    var add = form.querySelector('[data-add-section]');
    var tpl = form.querySelector('template[data-section-tpl]');
    if (!add || !tpl) return;
    add.addEventListener('click', function () {
      var n = tpl.content.firstElementChild.cloneNode(true);
      add.parentNode.insertBefore(n, add);
      n.querySelectorAll('[data-rich]').forEach(setupRich);
      wireRemove(n);
      var t = n.querySelector('input'); if (t) t.focus();
    });
    form.querySelectorAll('.pe-sec').forEach(wireRemove);
    function wireRemove(sec) {
      var b = sec.querySelector('[data-del-section]');
      if (b) b.addEventListener('click', function () { if (confirm('Ukloniti ovu sekciju iz profila?')) sec.remove(); });
    }
  }

  function init(root) {
    root.querySelectorAll('[data-rich]').forEach(setupRich);
    root.querySelectorAll('[data-list]').forEach(setupList);
    root.querySelectorAll('[data-tagbox]').forEach(setupTags);
    root.querySelectorAll('form[data-profile-form]').forEach(function (f) {
      setupSections(f);
      f.addEventListener('submit', function () {
        f.querySelectorAll('[data-rich]').forEach(function (box) {
          var ed = box.querySelector('[contenteditable]');
          var h = box.querySelector('textarea[data-md]');
          if (ed && h && !box.classList.contains('raw')) h.value = toMd(ed);
        });
        f.querySelectorAll('[data-tagbox]').forEach(function (box) {
          var input = box.querySelector('input[type=text]');
          if (input && input.value.trim()) { input.dispatchEvent(new Event('blur')); }
        });
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(document); });
  else init(document);
})();
