// Real, text-based A4 PDF of a Markdown CV, generated in the Worker.
// No print dialog, same result in every browser, and ATS-readable text.
import { PDFDocument, PDFName, PDFString, PDFArray, StandardFonts, rgb, type PDFPage } from 'pdf-lib';

// Standard Helvetica needs no font parsing (fast enough for the Free plan's CPU limit).
// It covers WinAnsi only, so letters outside it are mapped to their closest form.
const WINANSI_EXTRA = 'ŠšŽžŒœŸƒ–—‘’‚“”„•…‰‹›€™·';
function ansi(s: string): string {
  return s
    .replace(/[čć]/g, 'c').replace(/[ČĆ]/g, 'C').replace(/đ/g, 'dj').replace(/Đ/g, 'Dj')
    .replace(/[\u2010\u2011\u2012]/g, '-').replace(/\u00a0/g, ' ')
    .split('')
    .map((ch) => (ch.charCodeAt(0) < 256 || WINANSI_EXTRA.includes(ch) ? ch : ch.normalize('NFKD').replace(/[^\x00-\xff]/g, '') || '?'))
    .join('');
}

const MM = 72 / 25.4;
const PAGE_W = 210 * MM;
const PAGE_H = 297 * MM;
const MX = 17 * MM;
const MT = 16 * MM;
const MB = 15 * MM;
const W = PAGE_W - 2 * MX;

const INK = rgb(0.11, 0.11, 0.13);
const DIM = rgb(0.25, 0.25, 0.3);
const RULE = rgb(0.82, 0.82, 0.86);

interface Run { text: string; bold: boolean; url?: string }

// **bold**, [text](url), bare https:// links.
function inline(src: string, baseBold = false): Run[] {
  const runs: Run[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)]+)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    if (m.index > last) runs.push({ text: src.slice(last, m.index), bold: baseBold });
    if (m[1] != null) runs.push({ text: m[1], bold: true });
    else if (m[2] != null) runs.push({ text: m[2], bold: baseBold, url: m[3] });
    else runs.push({ text: m[4].replace(/^https?:\/\/(www\.)?/, ''), bold: baseBold, url: m[4] });
    last = m.index + m[0].length;
  }
  if (last < src.length) runs.push({ text: src.slice(last), bold: baseBold });
  return runs.map((r) => ({ ...r, text: r.text.replace(/\*([^*]+)\*/g, '$1').replace(/`/g, '') }));
}

/** The person's name from the CV's first "# " heading, so each tester's CV carries their own name. */
export function cvName(md: string | null | undefined): string {
  const m = String(md ?? '').match(/^#\s+(.+?)\s*$/m);
  return m ? m[1].replace(/[*_`]/g, '').trim().slice(0, 80) : '';
}

export async function cvPdf(markdownIn: string, title: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const reg = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const markdown = ansi(markdownIn);
  doc.setTitle(title);
  doc.setAuthor(cvName(markdownIn) || 'Jobseeker');
  doc.setCreator('Jobseeker');

  let page: PDFPage = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MT;
  const need = (h: number) => {
    if (y - h < MB) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MT;
    }
  };
  const fontOf = (r: Run) => (r.bold ? bold : reg);

  const link = (x: number, yy: number, w: number, h: number, url: string) => {
    const annot = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [x, yy - 2, x + w, yy + h],
      Border: [0, 0, 0],
      A: { Type: 'Action', S: 'URI', URI: PDFString.of(url) },
    });
    const ref = doc.context.register(annot);
    const existing = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (existing) existing.push(ref);
    else page.node.set(PDFName.of('Annots'), doc.context.obj([ref]));
  };

  /** Lay out runs as wrapped lines starting at x with width w. */
  const para = (runs: Run[], size: number, opts: { x?: number; w?: number; lead?: number; color?: ReturnType<typeof rgb>; after?: number; firstPrefix?: { text: string; x: number } } = {}) => {
    const x0 = opts.x ?? MX;
    const width = opts.w ?? W;
    const lh = size * (opts.lead ?? 1.38);
    // Split into words keeping run style.
    const words: { t: string; run: Run; space: boolean }[] = [];
    for (const r of runs) {
      const parts = r.text.split(/(\s+)/);
      let pendingSpace = false;
      for (const p of parts) {
        if (!p) continue;
        if (/^\s+$/.test(p)) { pendingSpace = true; if (words.length) words[words.length - 1].space = true; continue; }
        words.push({ t: p, run: r, space: false });
        pendingSpace = false;
      }
      void pendingSpace;
    }
    const lines: { t: string; run: Run; space: boolean }[][] = [];
    let cur: typeof words = [];
    let curW = 0;
    for (const wd of words) {
      const f = fontOf(wd.run);
      const ww = f.widthOfTextAtSize(wd.t, size);
      const sp = cur.length && cur[cur.length - 1].space ? reg.widthOfTextAtSize(' ', size) : 0;
      if (cur.length && curW + sp + ww > width) {
        lines.push(cur);
        cur = [wd];
        curW = ww;
      } else {
        curW += sp + ww;
        cur.push(wd);
      }
    }
    if (cur.length) lines.push(cur);
    lines.forEach((ln, i) => {
      need(lh);
      y -= lh;
      if (i === 0 && opts.firstPrefix) page.drawText(opts.firstPrefix.text, { x: opts.firstPrefix.x, y, size, font: reg, color: opts.color ?? INK });
      // Draw runs of same-style words as one string with real spaces (better ATS text extraction).
      let x = x0;
      let seg = '';
      let segRun: Run | null = null;
      const out = () => {
        if (!segRun || !seg) return;
        const f = fontOf(segRun);
        const ww = f.widthOfTextAtSize(seg, size);
        page.drawText(seg, { x, y, size, font: f, color: segRun.url ? rgb(0.1, 0.3, 0.6) : opts.color ?? INK });
        if (segRun.url) link(x, y, f.widthOfTextAtSize(seg.trimEnd(), size), size, segRun.url);
        x += ww;
        seg = '';
      };
      ln.forEach((wd, j) => {
        if (segRun && wd.run !== segRun) out();
        segRun = wd.run;
        seg += wd.t + (wd.space && j < ln.length - 1 ? ' ' : '');
      });
      out();
    });
    y -= opts.after ?? 0;
  };

  const blocks = markdown.replace(/\r/g, '').split('\n');
  let pbuf: string[] = [];
  const flush = () => {
    if (!pbuf.length) return;
    const text = pbuf.join(' ').trim();
    pbuf = [];
    if (!text) return;
    const allBold = /^\*\*[^*]+\*\*$/.test(text);
    para(inline(text), 9.6, { after: allBold ? 3 : 5, color: allBold ? INK : INK });
  };

  for (const raw of blocks) {
    const line = raw.trimEnd();
    let m: RegExpMatchArray | null;
    if (!line.trim()) { flush(); continue; }
    if ((m = line.match(/^#\s+(.*)/))) {
      flush();
      para([{ text: m[1], bold: true }], 21, { lead: 1.15, after: 4 });
    } else if ((m = line.match(/^##\s+(.*)/))) {
      flush();
      need(30);
      y -= 9;
      para([{ text: m[1].toUpperCase(), bold: true }], 10, { lead: 1.2, color: DIM });
      y -= 3;
      page.drawLine({ start: { x: MX, y }, end: { x: MX + W, y }, thickness: 0.6, color: RULE });
      y -= 4;
    } else if ((m = line.match(/^#{3,}\s+(.*)/))) {
      flush();
      need(28);
      y -= 4;
      para(inline(m[1], true), 10.2, { lead: 1.3, after: 1 });
    } else if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
      flush();
      para(inline(m[1]), 9.6, { x: MX + 11, w: W - 11, after: 1.6, firstPrefix: { text: '•', x: MX + 2 } });
    } else if (/^-{3,}$/.test(line.trim())) {
      flush();
      y -= 4;
      page.drawLine({ start: { x: MX, y }, end: { x: MX + W, y }, thickness: 0.6, color: RULE });
      y -= 4;
    } else {
      pbuf.push(line.trim());
    }
  }
  flush();
  return doc.save();
}
