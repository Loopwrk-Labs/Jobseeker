/* CV → PDF in the browser, in the exact design of Alex's own CV (Canva original):
   Crimson Pro for name and headings, Roboto for text, centered section titles with a rule above,
   3-column competencies, role title left + dates right, round bullets.
   Runs client-side because embedding real fonts is too heavy for the Workers Free CPU limit.
   Usage: await buildCvPdf(markdown, { title }) → Uint8Array. Works in Node too (pass libs). */
(function (root) {
  const W = 595.276, H = 841.89;
  const L = 26.7, R = 544.1;            // content box
  const TOP = 28.2, BOTTOM = 832;       // page flow limits (top-based coordinates)
  let LH = 15, TS = 10.99;            // body line height and size (scaled down only if the CV would not fit 2 pages)
  const K_ROBOTO = 0.93, K_CRIMSON = 0.9; // baseline = top + K * size

  const SECTION_RX = /^(key competencies|competencies|core competencies|skills|key skills|ve[sš]tine|tools|tech stack|technologies|alati|experience|work experience|professional experience|iskustvo|radno iskustvo|education.*|certifications?|obrazovanje.*|languages|jezici|projects|projekti)$/i;

  // ---------------------------------------------------------------- markdown → model
  function inline(text) {
    // returns runs [{t, b, url}]
    const runs = [];
    const rx = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
    let last = 0, m;
    while ((m = rx.exec(text))) {
      if (m.index > last) runs.push({ t: text.slice(last, m.index) });
      if (m[1] != null) runs.push({ t: m[1], b: true });
      else runs.push({ t: m[2], url: m[3] });
      last = rx.lastIndex;
    }
    if (last < text.length) runs.push({ t: text.slice(last) });
    return runs.filter((r) => r.t);
  }
  const plain = (s) => s.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
  const isLinksOnly = (s) => /^(\s*\[[^\]]+\]\([^)]+\)\s*[·|,]?\s*)+$/.test(s);

  function parse(md) {
    const lines = md.replace(/\r/g, '').split('\n');
    const doc = { name: '', contact: '', headline: '', summary: [], links: [], sections: [] };
    let cur = null; // current section
    for (let raw of lines) {
      const line = raw.trim();
      if (!line) { if (cur) cur.lines.push(''); else doc.summary.push(''); continue; }
      if (/^#\s/.test(line) && !doc.name) { doc.name = plain(line.slice(2)); continue; }
      if (/^##\s/.test(line)) {
        const t = plain(line.slice(3));
        if (!doc.headline && !SECTION_RX.test(t) && !cur) { doc.headline = t; continue; }
        cur = { title: t, lines: [] }; doc.sections.push(cur); continue;
      }
      if (!cur && doc.name && !doc.contact && !doc.headline) { doc.contact = plain(line.replace(/^[-*]\s+/, '')); continue; }
      if (isLinksOnly(line)) { for (const m of line.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)) doc.links.push({ t: m[1], url: m[2] }); continue; }
      if (cur) cur.lines.push(line); else doc.summary.push(line);
    }
    return doc;
  }

  // ---------------------------------------------------------------- layout
  async function buildCvPdf(md, opts) {
    opts = opts || {};
    let out = null;
    for (const k of [1, 0.97, 0.94, 0.91]) {
      LH = 15 * k; TS = 10.99 * k;
      out = await buildOnce(md, opts);
      if (out.pages <= 2) break;
    }
    LH = 15; TS = 10.99;
    return out.bytes;
  }

  async function buildOnce(md, opts) {
    const PDFLib = opts.PDFLib || root.PDFLib, fontkit = opts.fontkit || root.fontkit;
    const { PDFDocument, rgb, PDFName, PDFString } = PDFLib;
    const load = opts.loadFont || (async (n) => new Uint8Array(await (await fetch('/fonts/' + n + '.ttf')).arrayBuffer()));
    const doc = parse(md);
    const pdf = await PDFDocument.create();
    pdf.registerFontkit(fontkit);
    const [rr, rb, cr, cb] = await Promise.all(['Roboto-Regular', 'Roboto-Bold', 'CrimsonPro-Regular', 'CrimsonPro-Bold'].map(load));
    const F = {
      r: await pdf.embedFont(rr, { subset: true }), b: await pdf.embedFont(rb, { subset: true }),
      cr: await pdf.embedFont(cr, { subset: true }), cb: await pdf.embedFont(cb, { subset: true }),
    };
    pdf.setTitle(opts.title || doc.name || 'CV'); pdf.setAuthor(doc.name || ''); pdf.setCreator('Jobseeker'); pdf.setProducer('Jobseeker');
    const INK = rgb(0, 0, 0);
    let page = pdf.addPage([W, H]);
    let y = 0; // top of the next line
    const newPage = () => { page = pdf.addPage([W, H]); y = TOP; };
    const ensure = (h) => { if (y + h > BOTTOM) newPage(); };
    const safe = (s, f) => { // drop characters the font cannot draw
      let out = '';
      for (const ch of s) { try { f.widthOfTextAtSize(ch, 10); out += ch; } catch (e) { out += '?'; } }
      return out;
    };
    const fontFor = (run, base) => (run.b ? (base === F.cr || base === F.cb ? F.cb : F.b) : base);
    const linkAnnot = (x, yTop, w, h, url) => {
      const a = pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [x, H - yTop - h, x + w, H - yTop], Border: [0, 0, 0], A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) } });
      const ref = pdf.context.register(a);
      const annots = page.node.lookup(PDFName.of('Annots'));
      if (annots) annots.push(ref); else page.node.set(PDFName.of('Annots'), pdf.context.obj([ref]));
    };
    const fixUrl = (u) => (/^https?:|^mailto:/i.test(u) ? u : 'https://' + u);

    // wrap runs into lines of [{t, f, url}] fitting width
    function wrap(runs, base, size, width) {
      const words = [];
      for (const r of runs) {
        const f = fontFor(r, base);
        const parts = r.t.split(/(\s+)/);
        for (const p of parts) if (p) words.push({ t: safe(p, f), f, url: r.url, sp: /^\s+$/.test(p) });
      }
      const out = []; let line = [], lw = 0;
      for (const w of words) {
        const ww = w.f.widthOfTextAtSize(w.t, size);
        if (w.sp) { if (line.length) { line.push(w); lw += ww; } continue; }
        if (lw + ww > width && line.length) {
          while (line.length && line[line.length - 1].sp) line.pop();
          out.push(line); line = []; lw = 0;
        }
        line.push(w); lw += ww;
      }
      while (line.length && line[line.length - 1].sp) line.pop();
      if (line.length) out.push(line);
      return out;
    }
    const lineWidth = (ln, size) => ln.reduce((s, w) => s + w.f.widthOfTextAtSize(w.t, size), 0);
    function drawLine(ln, x, top, size, k, underlineLinks) {
      const base = top + k * size;
      for (const w of ln) {
        const ww = w.f.widthOfTextAtSize(w.t, size);
        if (!w.sp || true) page.drawText(w.t, { x, y: H - base, size, font: w.f, color: INK });
        if (w.url) {
          if (underlineLinks) page.drawRectangle({ x, y: H - base - 1.6, width: ww, height: 0.7, color: INK });
          if (!w.sp) linkAnnot(x, top, ww, size * 1.2, fixUrl(w.url));
        }
        x += ww;
      }
    }
    // paragraph: returns nothing, advances y
    function para(runs, opt) {
      const o = Object.assign({ x: L, width: R - L, size: TS, font: F.r, lh: LH, k: K_ROBOTO, align: 'left', underline: false }, opt);
      for (const ln of wrap(runs, o.font, o.size, o.width)) {
        ensure(o.lh);
        const lw = lineWidth(ln, o.size);
        const x = o.align === 'center' ? (L + R - lw) / 2 : o.align === 'right' ? o.x + o.width - lw : o.x;
        drawLine(ln, x, y, o.size, o.k, o.underline);
        y += o.lh;
      }
    }
    const rule = (at) => page.drawRectangle({ x: L, y: H - at - 0.38, width: R - L, height: 0.75, color: INK });
    let afterBullets = false;
    function bullet(text) {
      afterBullets = true;
      const lines = wrap(inline(text), F.r, TS, R - (L + 18.7));
      ensure(LH * Math.min(lines.length, 2));
      page.drawEllipse({ x: L + 8.3, y: H - (y + 6.4), xScale: 1.87, yScale: 1.87, color: INK });
      for (const ln of lines) { ensure(LH); drawLine(ln, L + 18.7, y, TS, K_ROBOTO, false); y += LH; }
    }
    // spacing measured from the original: heading top is 27.2pt (first section 42.2pt) below the last line's top + line
    function sectionHead(title, first) {
      const headTop = y - LH + (first ? 42.2 : afterBullets ? 44.7 : 27.8);
      ensure(headTop - y + 32 + LH * 2);
      const ht = y > TOP + 1 ? headTop : y + 9; // fresh page: start right away
      rule(ht - (first ? 15.6 : afterBullets ? 10.7 : 9));
      afterBullets = false;
      y = ht;
      para([{ t: title.toUpperCase() }], { font: F.cr, size: 16, align: 'center', lh: first ? 36.1 : 32, k: K_CRIMSON });
    }

    // ---- header
    y = 22.9;
    para([{ t: doc.name }], { font: F.cr, size: 30, align: 'center', lh: 53.6, k: K_CRIMSON });
    if (doc.contact) {
      y = 76.5;
      para([{ t: doc.contact }], { size: 9.75, align: 'center', lh: 15 });
    }
    rule(104.6);
    y = 120.2;
    if (doc.headline) { para([{ t: doc.headline.toUpperCase() }], { font: F.cb, size: 16, align: 'center', lh: 19.5, k: K_CRIMSON }); y += 36.1 - 19.5; }
    else y = 156.3;
    const summary = doc.summary.join('\n').split(/\n\s*\n/).map((s) => s.replace(/\n/g, ' ').trim()).filter(Boolean);
    summary.forEach((p, i) => { if (i) y += 6; para(inline(p)); });

    // ---- sections
    let linkPool = doc.links.slice();
    doc.sections.forEach((sec, si) => {
      const t = sec.title.toLowerCase();
      const body = sec.lines;
      const first = si === 0;
      if (/competenc|skills|ve[sš]tine/.test(t) && body.filter(Boolean).every((l) => /^[-*•]\s/.test(l))) {
        sectionHead(sec.title, first);
        const items = body.filter(Boolean).map((l) => l.replace(/^[-*•]\s+/, ''));
        // Always 3 columns, like the original. If items are too long for the original column positions,
        // the columns are re-spaced to the content and, if needed, the font of the grid gets smaller
        // (one size for the whole grid) so every item stays on one line.
        const base = [179, 164, 570 - (L + 359.5)];
        const need = [0, 1, 2].map((c) => Math.max(0, ...items.filter((_, k) => k % 3 === c).map((it) => F.r.widthOfTextAtSize(plain(it), TS))));
        let cols = [L, L + 187.1, L + 359.5], cw = base, fs = TS;
        if (need.some((n, c) => n > base[c])) {
          const gap = 12, avail = 558 - L - 2 * gap, sum = need[0] + need[1] + need[2];
          fs = sum > avail ? Math.max(7.5, (TS * avail) / sum) : TS;
          const k = fs / TS, n2 = need.map((n) => n * k), extra = Math.max(0, avail - (n2[0] + n2[1] + n2[2]) - (558 - R)) / 3;
          cw = n2.map((n) => n + extra);
          cols = [L, L + cw[0] + gap, L + cw[0] + cw[1] + 2 * gap];
        }
        for (let i = 0; i < items.length; i += 3) {
          const cells = cols.map((_, c) => (i + c < items.length ? wrap(inline(items[i + c]), F.r, fs, cw[c] + 1) : []));
          const rows = Math.max(1, ...cells.map((x) => x.length));
          ensure(LH * rows);
          cells.forEach((lines, c) => lines.forEach((ln, k) => drawLine(ln, cols[c], y + k * LH, fs, K_ROBOTO, false)));
          y += LH * rows;
        }
        return;
      }
      if (/experience|iskustvo|projects|projekti/.test(t)) {
        sectionHead(sec.title, first);
        let roles = 0, lastWasRole = false;
        for (let i = 0; i < body.length; i++) {
          const l = body[i];
          if (!l) continue;
          if (/^###\s/.test(l)) {
            const txt = plain(l.slice(4));
            const parts = txt.split(/\s+—\s+|\s+\|\s+/);
            const dates = parts.length > 1 ? parts.pop() : '';
            const title = parts.join(' — ');
            if (roles > 0) { y += 13; ensure(19.5 + LH * 3); rule(y); y += 19.5; }
            ensure(LH * 3);
            const top = y;
            const dw = dates ? F.b.widthOfTextAtSize(safe(dates, F.b), TS) : 0;
            para([{ t: title, b: true }], { size: 12, lh: 16.5, width: R - L - dw - 24 });
            if (dates) drawLine([{ t: safe(dates, F.b), f: F.b }], R - dw, top + 0.9, TS, K_ROBOTO, false);
            // optional bold subtitle lines right under the title
            let subs = 0;
            for (;;) {
              let j = i + 1; while (j < body.length && !body[j]) j++;
              if (j < body.length && /^\*\*[^*]+\*\*$/.test(body[j]) ) { i = j; para([{ t: plain(body[i]), b: true }], { size: 12, lh: 16.5 }); subs++; } else break;
            }
            y += subs ? 23.4 - 16.5 : 26.4 - 16.5;
            roles++; lastWasRole = true;
            continue;
          }
          if (/^[-*•]\s/.test(l)) { bullet(l.replace(/^[-*•]\s+/, '')); continue; }
          if (/^\*\*[^*]+\*\*$/.test(l) && roles === 0) { // company line before the first role
            para([{ t: plain(l), b: true }], { lh: 24 });
            continue;
          }
          if (/^\*\*[^*]+\*\*$/.test(l)) { // company line between roles
            y += 12; ensure(LH * 4); rule(y); y += 20;
            para([{ t: plain(l), b: true }], { lh: 24 }); roles = 0; continue;
          }
          para(inline(l));
        }
        return;
      }
      if (/education|certif|obrazovanje/.test(t)) {
        sectionHead(sec.title, first);
        for (const l of body) {
          if (!l) continue;
          if (/^\*\*[^*]+\*\*$/.test(l)) { para([{ t: plain(l), b: true }], { size: 12, lh: 17.4 }); continue; }
          const runs = inline(l.replace(/^[-*•]\s+/, ''));
          if (!runs.some((r) => r.url) && linkPool.length) runs.forEach((r) => (r.url = linkPool[0].url)), linkPool.shift();
          para(runs, { lh: 17.4, underline: true });
        }
        return;
      }
      // default: plain text (tools, languages, …)
      sectionHead(sec.title, first);
      for (const l of body) {
        if (!l) continue;
        if (/^[-*•]\s/.test(l)) bullet(l.replace(/^[-*•]\s+/, ''));
        else if (/^###\s/.test(l)) para([{ t: plain(l.slice(4)), b: true }], { size: 12, lh: 18 });
        else para(inline(l));
      }
    });
    return { bytes: await pdf.save(), pages: pdf.getPageCount() };
  }

  root.buildCvPdf = buildCvPdf;
  root.parseCvMarkdown = parse;
  if (typeof module !== 'undefined') module.exports = { buildCvPdf, parse };
})(typeof window !== 'undefined' ? window : globalThis);
