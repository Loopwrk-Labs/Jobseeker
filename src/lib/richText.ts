// Oblikovan tekst u Talk track-u (26.12.2026). Čuva se kao običan tekst po redovima, da ga AI lako čita i menja:
// „- “ bulet, „1. “ broj, dva razmaka ispred = uvučeno, ostalo je pasus. Unutar reda: **podebljano**, *kurziv*, [link](https://…)
// i oznake bez atributa iz spiska ispod, npr. <red>…</red>. Sve drugo se ispisuje kao tekst, pa ništa što neko upiše ne postaje HTML.
// Isti oblik pravi urednik u public/richtext.js; oznake i boje moraju biti iste na oba mesta.
const font = (a: string) => [`<font ${a}>`, '</font>'] as const;
const mark = (rgb: string) => [`<span style="background-color: rgb(${rgb});">`, '</span>'] as const;
const TAGS: Record<string, readonly [string, string]> = {
  b: ['<b>', '</b>'], i: ['<i>', '</i>'], u: ['<u>', '</u>'], s: ['<s>', '</s>'],
  small: font('size="2"'), big: font('size="5"'), title: font('size="6"'),
  red: font('color="#c81e00"'), orange: font('color="#a85f00"'), green: font('color="#0f7a3b"'), blue: font('color="#1c55c8"'), gray: font('color="#77776f"'),
  myellow: mark('255, 226, 122'), mgreen: mark('190, 236, 170'), mpink: mark('255, 198, 214'),
};
const NAMES = Object.keys(TAGS).join('|');
const STRIP = new RegExp(`</?(?:${NAMES}|center|right)>`, 'g');
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Isti tekst bez oblikovanja. */
export const stripRich = (t: string): string => t.replace(STRIP, '').replace(/\*\*/g, '');

/** Jedan red. Oznake se uvek zatvore; [praznina] je podvučena da se vidi šta fali. */
export function richInline(t: string): string {
  const open: string[] = [];
  const out = esc(t.replace(/<\/?(?:center|right)>/g, ''))
    .replace(/\[((?:[^\]]|\](?!\())+?)\]\(((?:https?:\/\/|mailto:)[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, '&lt;b&gt;$1&lt;/b&gt;').replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1&lt;i&gt;$2&lt;/i&gt;')
    .replace(new RegExp(`&lt;(/?)(${NAMES})&gt;`, 'g'), (_, end: string, n: string) => {
      if (!end) { open.push(n); return TAGS[n][0]; }
      if (!open.includes(n)) return '';
      let s = '';
      for (;;) { const x = open.pop()!; s += TAGS[x][1]; if (x === n) return s; }
    });
  return (out + open.reverse().map((n) => TAGS[n][1]).join('')).replace(/\[([^\]<>]{3,})\]/g, '<mark class="gap">[$1]</mark>');
}

/** Više redova: pasusi, ugnježdene liste, uvlačenje i poravnanje. */
export function richHtml(md: string): string {
  let out = '';
  const lists: ('ul' | 'ol')[] = [];
  const to = (n: number) => { while (lists.length > n) out += `</${lists.pop()}>`; };
  for (const l of md.replace(/\r/g, '').split('\n')) {
    if (!l.trim()) continue;
    const m = /^(\s*)(?:([-*•])\s+|(\d+)[.)]\s+)?(.*)$/.exec(l)!;
    const depth = Math.min(5, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), kind = m[2] ? 'ul' : m[3] ? 'ol' : null;
    const al = /<(center|right)>/.exec(m[4])?.[1], at = al ? ` style="text-align: ${al};"` : '', text = richInline(m[4]);
    if (kind) {
      to(depth + 1);
      if (lists.length === depth + 1 && lists[depth] !== kind) to(depth);
      while (lists.length < depth + 1) { lists.push(kind); out += `<${kind}>`; }
      out += `<li${at}>${text}</li>`;
    } else { to(0); out += '<blockquote>'.repeat(depth) + `<p${at}>${text}</p>` + '</blockquote>'.repeat(depth); }
  }
  to(0);
  return out;
}
/** Redovi teksta bez oznake liste, za poređenje i brojanje. */
export const richLines = (md: string): string[] => md.replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean);
/** Naslovi (#) bi razbili delove talk track-a, pa u tekstu korisnika otpadaju. */
export const richBody = (v: unknown, max = 12000): string => String(v ?? '').replace(/\r/g, '').split('\n').map((l) => l.replace(/^\s*#{1,6}\s+/, '').trimEnd()).join('\n').replace(/^\n+|\s+$/g, '').slice(0, max);
