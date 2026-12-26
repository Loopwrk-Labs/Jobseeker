// Meni za tekst (26.12.2026): veličina, podebljano, kurziv, podvučeno, precrtano, boja, marker, liste, uvlačenje, poravnanje, link, nazad i napred.
// jsRich.menu() pravi traku, jsRich.read(polje) vraća tekst sa oznakama. Isti oblik crta src/lib/richText.ts.
(function () {
  'use strict';
  var COLORS = [['', '#0b0b0c', 'Obična'], ['red', '#c81e00', 'Crvena'], ['orange', '#a85f00', 'Narandžasta'], ['green', '#0f7a3b', 'Zelena'], ['blue', '#1c55c8', 'Plava'], ['gray', '#77776f', 'Siva']];
  var MARKS = [['', 'transparent', 'Bez markera'], ['myellow', 'rgb(255, 226, 122)', 'Žuti marker'], ['mgreen', 'rgb(190, 236, 170)', 'Zeleni marker'], ['mpink', 'rgb(255, 198, 214)', 'Roze marker']];
  var SIZES = [['small', '2', 'Malo'], ['', '3', 'Normalno'], ['big', '5', 'Veliko'], ['title', '6', 'Naslov']];

  // ------------------------------------------------------------------ polje → tekst
  var find = function (list, v) { for (var i = 0; i < list.length; i++) if (list[i][1] === v) return list[i][0]; return ''; };
  var hex = function (c) { var m = /^rgb\((\d+), ?(\d+), ?(\d+)\)$/.exec(c); return m ? '#' + [1, 2, 3].map(function (i) { return ('0' + Number(m[i]).toString(16)).slice(-2); }).join('') : String(c).toLowerCase(); };
  function format(n, f) {
    var g = {}, k, st = n.style, t = n.tagName; for (k in f) g[k] = f[k];
    if (t === 'B' || t === 'STRONG') g.b = 1; if (t === 'I' || t === 'EM') g.i = 1; if (t === 'U') g.u = 1; if (t === 'S' || t === 'STRIKE' || t === 'DEL') g.s = 1;
    if (t === 'A' && /^(https?:|mailto:)/i.test(n.getAttribute('href') || '')) g.a = n.getAttribute('href').replace(/[()\s]/g, encodeURIComponent).replace(/\(/g, '%28').replace(/\)/g, '%29');
    if (t === 'FONT') { if (n.hasAttribute('color')) g.c = find(COLORS, hex(n.getAttribute('color'))); if (n.hasAttribute('size')) g.z = find(SIZES, n.getAttribute('size')); }
    if (st.fontWeight) g.b = st.fontWeight === 'bold' || Number(st.fontWeight) >= 600 ? 1 : 0;
    if (st.fontStyle) g.i = st.fontStyle === 'italic' ? 1 : 0;
    var d = st.textDecorationLine || st.textDecoration; if (/underline/.test(d)) g.u = 1; if (/line-through/.test(d)) g.s = 1;
    if (st.color) g.c = find(COLORS, hex(st.color)); if (st.backgroundColor) g.m = find(MARKS, st.backgroundColor);
    return g;
  }
  function read(root) {
    var lines = [], cur = null;
    function text(t, x) {
      t = t.replace(/[\s\u00a0]+/g, ' ');
      if (!t.trim() && (!cur || !cur.runs.length)) return;
      if (!cur) { cur = { list: x.list, depth: x.list ? x.lists - 1 + x.quote : x.quote, al: x.al, runs: [] }; lines.push(cur); }
      cur.runs.push([t, x.f]);
    }
    function walk(n, x) {
      if (n.nodeType === 3) { text(n.nodeValue, x); return; }
      if (n.nodeType !== 1) return;
      var t = n.tagName, y = { list: x.list, lists: x.lists, quote: x.quote, al: x.al, f: x.f }, block = /^(UL|OL|LI|P|DIV|BLOCKQUOTE|H\d)$/.test(t);
      if (t === 'BR') { cur = null; return; }
      if (block) {
        if (t !== 'P' && t !== 'DIV' || !x.list || (cur && cur.runs.length)) cur = null;
        if (t === 'UL' || t === 'OL') { y.list = t; y.lists++; }
        if (t === 'BLOCKQUOTE') y.quote++;
        var al = n.style.textAlign || n.getAttribute('align'); if (al) y.al = al === 'center' || al === 'right' ? al : '';
      } else y.f = format(n, x.f);
      [].forEach.call(n.childNodes, function (c) { walk(c, y); });
      if (block) cur = null;
    }
    [].forEach.call(root.childNodes, function (c) { walk(c, { list: '', lists: 0, quote: 0, al: '', f: {} }); });
    return lines.map(function (l) {
      var runs = [];
      l.runs.forEach(function (r) { var k = JSON.stringify(['a', 'c', 'm', 'z', 'u', 's', 'b', 'i'].map(function (p) { return r[1][p] || 0; })), p = runs[runs.length - 1]; if (p && p.k === k) p.t += r[0]; else runs.push({ t: r[0], f: r[1], k: k }); });
      var s = runs.map(function (r) {
        var f = r.f, o = r.t, w = function (n) { if (n) o = '<' + n + '>' + o + '</' + n + '>'; };
        if (!o.trim()) return o;
        w(f.i && 'i'); w(f.b && 'b'); w(f.s && 's'); w(f.u && 'u'); w(f.z); w(f.c); w(f.m);
        return f.a ? '[' + o + '](' + f.a + ')' : o;
      }).join('').trim();
      return s && new Array(Math.min(5, l.depth) + 1).join('  ') + (l.list === 'UL' ? '- ' : l.list === 'OL' ? '1. ' : '') + (l.al ? '<' + l.al + '>' : '') + s;
    }).filter(Boolean).join('\n');
  }

  // ------------------------------------------------------------------ traka
  var ico = function (d) { return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>'; };
  var b = function (cmd, inner, label, val) { return '<button type="button" data-c="' + cmd + '"' + (val === undefined ? '' : ' data-v="' + val + '"') + ' title="' + label + '" aria-label="' + label + '">' + inner + '</button>'; };
  var drop = function (cls, inner, label, body) { return '<span class="rt-d"><button type="button" data-pop class="' + cls + '" title="' + label + '" aria-label="' + label + '" aria-expanded="false">' + inner + '</button><span class="rt-m" hidden>' + body + '</span></span>'; };
  var last = null, range = null; // poslednje polje i izbor u njemu
  var field = function (n) { var e = n && (n.nodeType === 1 ? n : n.parentElement); e = e && e.closest('[contenteditable="true"]'); return e || null; };

  // ------------------------------------------------------------------ redovi: liste, uvlačenje, poravnanje
  // Ne ide preko execCommand, jer Chrome tu cepa redove koji imaju podebljan ili obojen deo.
  var BLOCK = /^(UL|OL|LI|P|DIV|BLOCKQUOTE|H\d)$/;
  function rows(root) {
    var out = [], cur = null;
    (function go(n, x) {
      [].slice.call(n.childNodes).forEach(function (c) {
        if (c.nodeType === 1 && BLOCK.test(c.tagName)) {
          var t = c.tagName, al = c.style.textAlign || c.getAttribute('align') || '', y = { list: x.list, lists: x.lists, quote: x.quote, al: al === 'center' || al === 'right' ? al : al ? '' : x.al };
          if (t === 'UL' || t === 'OL') { y.list = t; y.lists++; } else if (t === 'BLOCKQUOTE') y.quote++;
          if (!(x.li && cur && !cur.nodes.length && t !== 'LI')) cur = null;
          y.li = t === 'LI' || x.li;
          go(c, y); cur = null; return;
        }
        if (c.nodeType === 3 && !c.nodeValue.trim() && !cur) return;
        if (!cur) { cur = { list: x.list, depth: Math.min(5, x.list ? x.lists - 1 + x.quote : x.quote), al: x.al, nodes: [] }; out.push(cur); }
        cur.nodes.push(c);
        if (c.nodeType === 1 && c.tagName === 'BR') cur = null;
      });
    })(root, { list: '', lists: 0, quote: 0, al: '' });
    if (!out.length) { root.appendChild(document.createElement('br')); out.push({ list: '', depth: 0, al: '', nodes: [root.lastChild] }); }
    return out;
  }
  function build(root, list) {
    var f = document.createDocumentFragment(), open = [];
    list.forEach(function (r) {
      var el, at = f;
      if (r.list) {
        while (open.length > r.depth + 1) open.pop();
        if (open.length === r.depth + 1 && open[r.depth].tagName !== r.list) open.pop();
        while (open.length < r.depth + 1) { el = document.createElement(r.list); (open[open.length - 1] || f).appendChild(el); open.push(el); }
        at = open[open.length - 1]; el = document.createElement('li');
      } else {
        open = [];
        for (var i = 0; i < r.depth; i++) at = at.appendChild(document.createElement('blockquote'));
        el = document.createElement('p');
      }
      if (r.al) el.style.textAlign = r.al;
      r.nodes.forEach(function (n) { el.appendChild(n); });
      at.appendChild(el); r.el = el;
    });
    root.textContent = ''; root.appendChild(f);
  }
  function rowsCmd(root, cmd) {
    var s = getSelection(); if (!s.rangeCount) return;
    var r = s.getRangeAt(0), k = [s.anchorNode, s.anchorOffset, s.focusNode, s.focusOffset], flat = s.isCollapsed, here = flat && k[0].nodeType === 1 ? k[0].childNodes[k[1]] || k[0].lastChild : null, all = rows(root);
    var on = all.filter(function (x) { return x.nodes.some(function (n) { return r.intersectsNode(n) || n === here; }); });
    if (!on.length) on = [all[all.length - 1]];
    var kind = cmd === 'insertUnorderedList' ? 'UL' : cmd === 'insertOrderedList' ? 'OL' : '', off = kind && on.every(function (x) { return x.list === kind; });
    on.forEach(function (x) {
      if (kind) { x.list = off ? '' : kind; if (off) x.depth = 0; }
      if (cmd === 'indent') x.depth = Math.min(5, x.depth + 1);
      if (cmd === 'outdent') { if (x.list && !x.depth) x.list = ''; x.depth = Math.max(0, x.depth - 1); }
      if (/^justify/.test(cmd)) x.al = cmd === 'justifyCenter' ? 'center' : cmd === 'justifyRight' ? 'right' : '';
    });
    build(root, all);
    var ok = function (n) { return n !== root && root.contains(n); };
    if (ok(k[0]) && ok(k[2])) { s.setBaseAndExtent(k[0], k[1], k[2], k[3]); return; }
    var a = on[0].el, z = on[on.length - 1].el;
    if (flat) s.collapse(a, a.lastChild.tagName === 'BR' ? 0 : a.childNodes.length); else s.setBaseAndExtent(a, 0, z, z.childNodes.length);
  }

  // ------------------------------------------------------------------ poništi i vrati, za sva polja jednog uređivanja
  var undo = [], redo = [], typed = 0;
  var path = function (root, n) { var p = []; while (n && n !== root) { p.unshift([].indexOf.call(n.parentNode.childNodes, n)); n = n.parentNode; } return p; };
  var at = function (root, p) { return p.reduce(function (n, i) { return (n && n.childNodes[i]) || n; }, root); };
  function snap(root) {
    var s = getSelection(), in_ = s.rangeCount && root.contains(s.anchorNode) && root.contains(s.focusNode);
    return { el: root, html: root.innerHTML, sel: in_ ? [path(root, s.anchorNode), s.anchorOffset, path(root, s.focusNode), s.focusOffset] : null };
  }
  function keep(root, type) {
    var now = Date.now(), same = type === 'type' && now - typed < 700 && undo.length && undo[undo.length - 1].el === root;
    typed = type === 'type' ? now : 0; redo = [];
    if (!same) { undo.push(snap(root)); if (undo.length > 100) undo.shift(); }
  }
  function step(from, to) {
    var x = from.pop(); if (!x || !x.el.isConnected) return;
    to.push(snap(x.el)); x.el.innerHTML = x.html; typed = 0; last = x.el; x.el.focus({ preventScroll: true });
    if (x.sel) { var a = at(x.el, x.sel[0]), b = at(x.el, x.sel[2]), len = function (n) { return n.nodeType === 3 ? n.length : n.childNodes.length; }; getSelection().setBaseAndExtent(a, Math.min(x.sel[1], len(a)), b, Math.min(x.sel[3], len(b))); }
  }
  var active = function (n) { var f = bars.some(function (x) { return x.isConnected; }) && field(n); return f && f.closest('.ed') ? f : null; };
  document.addEventListener('beforeinput', function (e) {
    var f = active(e.target); if (!f) return;
    if (/^history/.test(e.inputType)) { e.preventDefault(); e.inputType === 'historyUndo' ? step(undo, redo) : step(redo, undo); return; }
    keep(f, /^(insertText|insertCompositionText|deleteContent)/.test(e.inputType) ? 'type' : '');
  });
  document.addEventListener('paste', function (e) { var f = active(e.target); if (f) keep(f, ''); }, true);
  document.addEventListener('keydown', function (e) {
    var k = e.key.toLowerCase(); if (!(e.ctrlKey || e.metaKey) || e.altKey || (k !== 'z' && k !== 'y') || !active(e.target)) return;
    e.preventDefault(); k === 'y' || e.shiftKey ? step(redo, undo) : step(undo, redo);
  });
  var ROWS = /^(insert(Uno|O)rderedList|indent|outdent|justify\w+)$/;
  function run(cmd, val) {
    if (cmd === 'undo') return step(undo, redo);
    if (cmd === 'redo') return step(redo, undo);
    keep(last, '');
    if (ROWS.test(cmd)) return rowsCmd(last, cmd);
    // bez izbora „očisti“ važi za ceo red
    var sel = getSelection(), n = sel.anchorNode, blk = cmd === 'removeFormat' && sel.isCollapsed && n && (n.nodeType === 1 ? n : n.parentElement).closest('li,p,div');
    if (blk) sel.selectAllChildren(blk);
    document.execCommand('styleWithCSS', false, false);
    document.execCommand(cmd, false, val);
    if (blk) sel.collapseToEnd();
  }

  function menu() {
    var el = document.createElement('div');
    el.className = 'rt-bar'; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Oblikovanje teksta');
    el.innerHTML = '<span>' + b('undo', ico('M8 5 4 9l4 4M4 9h10a5 5 0 0 1 0 10h-3'), 'Poništi') + b('redo', ico('M16 5l4 4-4 4M20 9H10a5 5 0 0 0 0 10h3'), 'Vrati') + '</span><span>' +
      drop('rt-z', '<i data-z>Normalno</i>' + ico('M8 10l4 4 4-4'), 'Veličina slova', SIZES.map(function (s) { return b('fontSize', s[2], s[2], s[1]); }).join('')) + '</span><span>' +
      b('bold', '<b>B</b>', 'Podebljano') + b('italic', '<i>I</i>', 'Kurziv') + b('underline', '<u>U</u>', 'Podvučeno') + b('strikeThrough', '<s>S</s>', 'Precrtano') + '</span><span>' +
      drop('', '<b class="rt-a">A</b>', 'Boja slova', '<span class="rt-sw">' + COLORS.map(function (c) { return b('foreColor', '<font color="' + c[1] + '">A</font>', c[2], c[1]); }).join('') + '</span>') +
      drop('', '<b class="rt-h">A</b>', 'Marker', '<span class="rt-sw">' + MARKS.map(function (c) { return b('hiliteColor', '<em style="background-color: ' + c[1] + '">' + (c[0] ? 'A' : '×') + '</em>', c[2], c[1]); }).join('') + '</span>') + '</span><span>' +
      b('insertUnorderedList', ico('M10 7h9M10 12h9M10 17h9M5 7h.01M5 12h.01M5 17h.01'), 'Buleti') + b('insertOrderedList', ico('M10 7h9M10 12h9M10 17h9M4.5 5.5 6 5v4M4.5 14.5c1.8-1 2 .4 1.3 1.2L4.5 17.500h2'), 'Numerisana lista') +
      b('outdent', ico('M11 7h9M11 12h9M11 17h9M7 9l-3 3 3 3'), 'Smanji uvlačenje') + b('indent', ico('M11 7h9M11 12h9M11 17h9M4 9l3 3-3 3'), 'Uvuci') + '</span><span>' +
      b('justifyLeft', ico('M5 7h14M5 12h9M5 17h12'), 'Levo') + b('justifyCenter', ico('M5 7h14M7.5 12h9M6 17h12'), 'Sredina') + b('justifyRight', ico('M5 7h14M10 12h9M7 17h12'), 'Desno') + '</span><span>' +
      drop('', ico('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.700l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.700l1-1'), 'Link', '<span class="rt-l"><input type="url" placeholder="https://" aria-label="Adresa linka"><button type="button" data-link class="btn btn-go btn-sm">Dodaj</button>' + b('unlink', 'Ukloni', 'Ukloni link') + '</span>') +
      b('removeFormat', ico('M6 6h11M11.5 6 9 18M14 14l5 5M19 14l-5 5'), 'Očisti oblikovanje') + '</span>';
    var pops = function (keep) { el.querySelectorAll('.rt-m').forEach(function (m) { if (m !== keep) { m.hidden = true; m.previousSibling.setAttribute('aria-expanded', 'false'); } }); };
    var back = function () { if (!last || !last.isConnected) return false; var s = getSelection(); if (document.activeElement === last && s.rangeCount && last.contains(s.anchorNode)) return true; last.focus({ preventScroll: true }); if (range) { s.removeAllRanges(); s.addRange(range); } return true; };
    el._pops = pops;
    el.addEventListener('mousedown', function (e) { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    el.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && el.querySelector('.rt-m:not([hidden])')) { e.preventDefault(); e.stopPropagation(); pops(); back(); }
      if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); el.querySelector('[data-link]').click(); }
    });
    el.addEventListener('click', function (e) {
      var t = e.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-pop')) {
        var m = t.nextSibling, on = m.hidden; pops(m); m.hidden = !on; t.setAttribute('aria-expanded', String(on));
        if (on) { m.style.left = '0px'; var r = m.getBoundingClientRect(), max = Math.min(innerWidth, (el.closest('dialog') || document.body).getBoundingClientRect().right) - 10; if (r.right > max) m.style.left = (max - r.right) + 'px'; }
        var i = m.querySelector('input'); if (on && i) { var a = range && (range.startContainer.parentElement || range.startContainer).closest('a'); i.value = a ? a.getAttribute('href') : ''; i.focus(); }
        return;
      }
      if (!back()) return;
      if (t.hasAttribute('data-link')) {
        var u = el.querySelector('input').value.trim();
        if (u && !/^(https?:\/\/|mailto:)/i.test(u)) u = (/^\S+@\S+$/.test(u) ? 'mailto:' : 'https://') + u;
        if (u) { keep(last, ''); if (getSelection().isCollapsed) { document.execCommand('insertText', false, u); for (var k = 0; k < u.length; k++) getSelection().modify('extend', 'backward', 'character'); } document.execCommand('createLink', false, u); }
      } else {
        run(t.dataset.c, t.hasAttribute('data-v') ? t.dataset.v : null);
      }
      pops(); show();
    });
    bars.push(el); undo = []; redo = [];
    return el;
  }
  var bars = [];
  function show() {
    bars = bars.filter(function (x) { return x.isConnected; });
    bars.forEach(function (el) {
      el.querySelectorAll('[data-c]:not([data-v])').forEach(function (x) { var on = false; try { on = !/^(undo|redo|removeFormat|unlink|indent|outdent)$/.test(x.dataset.c) && document.queryCommandState(x.dataset.c); } catch (e) { /* ne ume */ } x.classList.toggle('on', on); });
      var z = String(document.queryCommandValue('fontSize') || '3'), n = SIZES.filter(function (s) { return s[1] === z; })[0];
      el.querySelector('[data-z]').textContent = n ? n[2] : 'Normalno';
    });
  }
  document.addEventListener('selectionchange', function () {
    if (!bars.length) return;
    var s = getSelection(), f = s.rangeCount ? field(s.anchorNode) : null;
    if (f && f.closest('.ed')) { last = f; range = s.getRangeAt(0).cloneRange(); show(); }
  });
  document.addEventListener('pointerdown', function (e) { bars.forEach(function (x) { if (!x.contains(e.target)) x._pops(); }); });
  // Tab uvlači stavku liste
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Tab' || !bars.length) return;
    var s = getSelection(), n = s.anchorNode && (s.anchorNode.nodeType === 1 ? s.anchorNode : s.anchorNode.parentElement);
    if (!n || !field(n) || !n.closest('li')) return;
    e.preventDefault(); last = field(n); run(e.shiftKey ? 'outdent' : 'indent');
  });
  try { document.execCommand('defaultParagraphSeparator', false, 'p'); } catch (e) { /* ne ume */ }
  window.jsRich = { menu: menu, read: read };
})();
