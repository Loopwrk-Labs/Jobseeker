// Readable rendering of plain-text emails and of the "Sledeći korak" log.
// Nothing here changes wording: it only escapes, links, groups lines into
// paragraphs/lists and folds the quoted history and signature out of the way.

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function linkify(escaped: string): string {
  // <https://...> wrappers from plain-text conversions become plain links.
  let s = escaped.replace(/&lt;(https?:\/\/[^\s&]+(?:&amp;[^\s&]+)*)&gt;/g, '$1');
  s = s.replace(/\bhttps?:\/\/[^\s<)]+[^\s<).,;:!?'"]/g, (u) => {
    const href = u.replace(/&amp;/g, '&');
    let label = href.replace(/^https?:\/\/(www\.)?/, '');
    if (label.length > 48) label = label.slice(0, 45) + '…';
    return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
  });
  s = s.replace(/(^|[\s(>])([\w.+-]+@[\w-]+\.[\w.-]+\w)/g, '$1<a href="mailto:$2">$2</a>');
  // Gmail's plain-text bold: *text*
  s = s.replace(/(^|[\s(>])\*([^*\n]{1,120})\*(?=[\s).,:;!?<]|$)/g, '$1<b>$2</b>');
  return s;
}

const LIST_RE = /^\s*(?:[-*•▪◦]|\d{1,2}[.)])\s+/;

function blocks(text: string): string {
  const paras = text.replace(/\n{3,}/g, '\n\n').split(/\n\s*\n/);
  return paras
    .map((p) => {
      const lines = p.split('\n').map((l) => l.replace(/\s+$/, ''));
      if (!lines.some((l) => l.trim())) return '';
      // Plain-text tables from HTML mails: "| a | b |"
      if (lines.every((l) => /^\s*\|.*\|\s*$/.test(l))) {
        const cells = lines.map((l) => l.trim().slice(1, -1).split('|').map((c) => c.trim()).filter(Boolean).join(' · ')).filter(Boolean);
        return cells.map((c) => `<p>${linkify(esc(c))}</p>`).join('');
      }
      // Split the paragraph into runs of list lines and text lines.
      const runs: { list: boolean; lines: string[] }[] = [];
      for (const l of lines.filter((x) => x.trim())) {
        const isList = LIST_RE.test(l);
        const last = runs[runs.length - 1];
        if (last && last.list === isList) last.lines.push(l);
        else runs.push({ list: isList, lines: [l] });
      }
      return runs
        .map((r0, ri) => {
          let r = r0;
          if (r.list) {
            const ordered = /^\s*\d/.test(r.lines[0]);
            const items = r.lines.map((l) => `<li>${linkify(esc(l.replace(LIST_RE, '')))}</li>`).join('');
            return ordered ? `<ol>${items}</ol>` : `<ul>${items}</ul>`;
          }
          const only = r.lines.length === 1 ? r.lines[0].trim() : null;
          const nextIsList = runs[ri + 1]?.list;
          if (only && only.length <= 80 && (/:$/.test(only) || /^[A-ZČĆŠŽĐ0-9 &/()-]{4,}$/.test(only) || (nextIsList && only.length <= 60))) {
            return `<h4>${linkify(esc(only))}</h4>`;
          }
          // A short title line ("TASK 1 - ...", "How to submit:") followed by text.
          let head = '';
          const first = r.lines[0].trim();
          if (r.lines.length > 1 && first.length <= 70 && (/:$/.test(first) || /^[A-ZČĆŠŽĐ0-9 &/()–-]{4,}$/.test(first))) {
            head = `<h4>${linkify(esc(first))}</h4>`;
            r = { ...r, lines: r.lines.slice(1) };
          }
          // Re-join hard-wrapped lines (~72-80 chars); keep deliberate short breaks.
          let out = '';
          r.lines.forEach((l, i) => {
            if (i === 0) return (out = esc(l.trim()));
            const prev = r.lines[i - 1];
            const wrapped = prev.length >= 55 && !/[.:!?]$/.test(prev.trim());
            out += (wrapped ? ' ' : '<br>') + esc(l.trim());
          });
          return `${head}<p>${linkify(out)}</p>`;
        })
        .join('');
    })
    .join('');
}

const QUOTE_START = [
  /^On .{0,300}?wrote:\s*$/ms,
  /^(?:Dana|Dne|Am|Le|El) .{0,200}?(?:napisao|napisala|je napisao|schrieb|a écrit|escribió).{0,10}:\s*$/ms,
  /^-{2,}\s*(?:Original Message|Forwarded message|Prosleđena poruka)\s*-{2,}/mi,
  /^From: .+\n(?:Sent|Date): /m,
  /^>.*/m,
];

export interface FormattedMail {
  main: string;
  signature: string | null;
  quoted: string | null;
}

export function formatMail(body: string | null): FormattedMail {
  let t = (body ?? '').replace(/\r\n?/g, '\n').replace(/ /g, ' ').trim();
  let quoted: string | null = null;
  let cut = t.length;
  for (const re of QUOTE_START) {
    const m = re.exec(t);
    if (m && m.index > 0 && m.index < cut) cut = m.index;
  }
  if (cut < t.length) {
    const q = t.slice(cut).split('\n').map((l) => l.replace(/^>\s?/, '').replace(/^>\s?/, '')).join('\n');
    quoted = blocks(q);
    t = t.slice(0, cut).trim();
  }
  let signature: string | null = null;
  const sig = /\n--\s*\n/.exec(t);
  if (sig) {
    signature = blocks(t.slice(sig.index + sig[0].length));
    t = t.slice(0, sig.index).trim();
  }
  return { main: blocks(t), signature, quoted };
}

/* ---------- "Sledeći korak" log → timestamped bullets ---------- */

export interface StepEntry {
  date: string | null; // "03.12."
  time: string | null; // "09:36"
  text: string;
}

const DATED = /^(\d{1,2}\.\d{1,2}\.)(?:\s*\((~?\d{1,2}:\d{2})\))?\s*:\s*/;
const SPLIT_DATED = /\s+(?=\d{1,2}\.\d{1,2}\.(?:\s*\(~?\d{1,2}:\d{2}\))?\s*:)/;

export function parseSteps(raw: string | null): StepEntry[] {
  if (!raw) return [];
  const out: StepEntry[] = [];
  for (const line of raw.replace(/\r/g, '').split('\n')) {
    if (!line.trim()) continue;
    for (const part of line.trim().split(SPLIT_DATED)) {
      const m = DATED.exec(part);
      if (m) {
        out.push({ date: m[1], time: m[2] ? m[2].replace('~', '≈') : null, text: part.slice(m[0].length).trim() });
        continue;
      }
      // Older free text: one bullet per sentence, dated by the first date in it.
      for (const s of part.split(/(?<=[.!?])\s+(?=[A-ZČĆŠŽĐ])/)) {
        if (!s.trim()) continue;
        const d = /\b(\d{1,2}\.\d{1,2}\.)/.exec(s);
        out.push({ date: d ? d[1] : null, time: null, text: s.trim() });
      }
    }
  }
  return out;
}

export const lastStep = (raw: string | null): string | null => {
  const s = parseSteps(raw);
  return s.length ? s[s.length - 1].text : null;
};
