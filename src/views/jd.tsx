/** Read-only, structured view of a job ad. The stored text is never changed; this only decides how it is shown. */

type Block = { t: 'h'; text: string } | { t: 'p'; text: string } | { t: 'ul'; items: string[] };

const BULLET = /^\s*(?:[-–•*·▪●◦►✓]|\d{1,2}[.)])\s+/;
const sentences = (s: string) => (s.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g) ?? [s]).map((x) => x.trim()).filter(Boolean);

function isHeading(line: string, next?: string): boolean {
  const l = line.trim();
  if (!l || l.length > 70 || BULLET.test(l)) return false;
  if (/:$/.test(l)) return true;
  if (/^#{1,4}\s/.test(l)) return true;
  // short line without sentence punctuation, followed by more text
  return !!next && l.length < 55 && !/[.!?,;]$/.test(l) && l.split(/\s+/).length <= 8 && /^[A-ZÀ-Ž0-9]/.test(l);
}

export function parseJd(raw: string): Block[] {
  const out: Block[] = [];
  const paras = raw.replace(/\r/g, '').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  for (const para of paras) {
    // inline bullets on one line: "• a • b • c"
    const lines = para.split('\n').flatMap((l) => (/(\s[•▪●·]\s.*){2,}/.test(l) ? l.split(/\s[•▪●·]\s/).map((x, i) => (i ? `• ${x}` : x)) : [l])).map((l) => l.trim()).filter(Boolean);
    let list: string[] = [];
    const flush = () => { if (list.length) { out.push({ t: 'ul', items: list }); list = []; } };
    lines.forEach((line, i) => {
      if (BULLET.test(line)) { list.push(line.replace(BULLET, '').trim()); return; }
      flush();
      if (isHeading(line, lines[i + 1] ?? (i === lines.length - 1 && paras.length > 1 ? 'x' : undefined))) { out.push({ t: 'h', text: line.replace(/^#+\s*/, '').replace(/:$/, '') }); return; }
      // "Label: body" — label becomes a heading
      const m = line.match(/^([A-ZÀ-Ž][^:.!?]{2,48}):\s+(.{20,})$/);
      let body = line;
      if (m && m[1].split(/\s+/).length <= 6) { out.push({ t: 'h', text: m[1] }); body = m[2]; }
      // semicolon lists → bullets
      const semi = body.split(/;\s+/);
      if (semi.length >= 3) { out.push({ t: 'ul', items: semi.map((x) => x.replace(/[;.]$/, '').trim()).filter(Boolean).map((x) => x.charAt(0).toUpperCase() + x.slice(1)) }); return; }
      // long prose → shorter paragraphs of two sentences
      if (body.length > 380) {
        const s = sentences(body);
        for (let k = 0; k < s.length; k += 2) out.push({ t: 'p', text: s.slice(k, k + 2).join(' ') });
        return;
      }
      out.push({ t: 'p', text: body });
    });
    flush();
  }
  // a short first line is the ad's title
  if (out[0]?.t === 'p' && out[0].text.length < 120 && !/[.!?]$/.test(out[0].text)) out[0] = { t: 'h', text: out[0].text };
  return out;
}

function highlight(text: string, rx: RegExp | null): any {
  if (!rx) return text;
  const parts: any[] = [];
  let last = 0;
  for (const m of text.matchAll(rx)) {
    const i = m.index ?? 0;
    if (i > last) parts.push(text.slice(last, i));
    parts.push(<mark class="jd-hit">{m[0]}</mark>);
    last = i + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export function JobDescription({ text, terms = [] }: { text: string; terms?: string[] }) {
  const esc = [...new Set(terms.map((t) => t.trim()).filter((t) => t.length > 1))].sort((a, b) => b.length - a.length).map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const rx = esc.length ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${esc.join('|')})s?(?![\\p{L}\\p{N}])`, 'giu') : null;
  return (
    <div class="jd">
      {parseJd(text).map((b) =>
        b.t === 'h' ? <h4 class="jd-h">{b.text}</h4> : b.t === 'ul' ? <ul class="jd-ul">{b.items.map((x) => <li>{highlight(x, rx)}</li>)}</ul> : <p class="jd-p">{highlight(b.text, rx)}</p>,
      )}
    </div>
  );
}
