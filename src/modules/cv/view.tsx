/** HTML version of the CV in the same design as the PDF (public/cvpdf.js) and Alex's original. */
import { raw } from 'hono/html';
import { parse } from '../../../public/cvpdf.js';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const url = (u: string) => (/^https?:|^mailto:/i.test(u) ? u : `https://${u}`);
function inl(s: string, link?: string): string {
  let h = esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, u) => `<a href="${esc(url(u))}">${t}</a>`);
  if (link && !/<a /.test(h)) h = `<a href="${esc(url(link))}">${h}</a>`;
  return h;
}
const plain = (s: string) => s.replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim();
const isBold = (l: string) => /^\*\*[^*]+\*\*$/.test(l);
const isBullet = (l: string) => /^[-*•]\s/.test(l);

export function cvHtml(md: string): string {
  const d = parse(md);
  const out: string[] = [];
  out.push(`<header class="cv-head"><div class="cv-name">${esc(d.name)}</div>${d.contact ? `<div class="cv-contact">${esc(d.contact)}</div>` : ''}</header>`);
  if (d.headline) out.push(`<div class="cv-headline">${esc(d.headline)}</div>`);
  const summary = d.summary.join('\n').split(/\n\s*\n/).map((s) => s.replace(/\n/g, ' ').trim()).filter(Boolean);
  out.push(summary.map((p) => `<p class="cv-sum">${inl(p)}</p>`).join(''));
  const pool = d.links.slice();
  for (const sec of d.sections) {
    const t = sec.title.toLowerCase();
    const body = sec.lines.filter(Boolean);
    out.push(`<section class="cv-sec"><h2 class="cv-h">${esc(sec.title)}</h2>`);
    if (/competenc|skills|ve[sš]tine/.test(t) && body.every(isBullet)) {
      const longest = Math.max(...body.map((l) => plain(l.replace(/^[-*•]\s+/, '')).length));
      const style = longest > 32 ? ` style="grid-template-columns:auto auto auto;column-gap:12pt;font-size:${Math.max(7.5, (10.99 * 32) / longest).toFixed(2)}pt"` : '';
      out.push(`<div class="cv-grid"${style}>${body.map((l) => `<span>${inl(l.replace(/^[-*•]\s+/, ''))}</span>`).join('')}</div>`);
    } else if (/experience|iskustvo|projects|projekti/.test(t)) {
      let ul: string[] = [];
      let roles = 0;
      const flush = () => { if (ul.length) { out.push(`<ul class="cv-ul">${ul.join('')}</ul>`); ul = []; } };
      for (let i = 0; i < body.length; i++) {
        const l = body[i];
        if (/^###\s/.test(l)) {
          flush();
          const parts = plain(l.slice(4)).split(/\s+—\s+|\s+\|\s+/);
          const dates = parts.length > 1 ? parts.pop()! : '';
          out.push(`<div class="cv-role${roles ? ' cv-sep' : ''}"><b>${esc(parts.join(' — '))}</b><span>${esc(dates)}</span></div>`);
          while (i + 1 < body.length && isBold(body[i + 1])) out.push(`<div class="cv-sub">${esc(plain(body[++i]))}</div>`);
          roles++;
        } else if (isBullet(l)) ul.push(`<li>${inl(l.replace(/^[-*•]\s+/, ''))}</li>`);
        else if (isBold(l)) { flush(); out.push(`<div class="cv-company${roles ? ' cv-sep' : ''}">${esc(plain(l))}</div>`); roles = 0; }
        else { flush(); out.push(`<p>${inl(l)}</p>`); }
      }
      flush();
    } else if (/education|certif|obrazovanje/.test(t)) {
      for (const l of body) {
        if (isBold(l)) out.push(`<div class="cv-sub">${esc(plain(l))}</div>`);
        else { const link = /\]\(/.test(l) ? undefined : pool.shift()?.url; out.push(`<div class="cv-cert">${inl(l.replace(/^[-*•]\s+/, ''), link)}</div>`); }
      }
    } else {
      const ul: string[] = [];
      for (const l of body) {
        if (isBullet(l)) ul.push(`<li>${inl(l.replace(/^[-*•]\s+/, ''))}</li>`);
        else { if (ul.length) out.push(`<ul class="cv-ul">${ul.splice(0).join('')}</ul>`); out.push(/^###\s/.test(l) ? `<div class="cv-sub">${esc(plain(l.slice(4)))}</div>` : `<p>${inl(l)}</p>`); }
      }
      if (ul.length) out.push(`<ul class="cv-ul">${ul.join('')}</ul>`);
    }
    out.push('</section>');
  }
  return out.join('');
}

export const CV_DESIGN_CSS = `
.sheet{font-family:Roboto,Arial,sans-serif;font-size:10.99pt;line-height:15pt;color:#000}
.sheet a{color:#000}
.cv-head{text-align:center;border-bottom:.75pt solid #000;padding-bottom:16pt}
.cv-name{font-family:'Crimson Pro',Georgia,serif;font-size:30pt;line-height:1.2;margin-top:4pt}
.cv-contact{font-size:9.75pt;margin-top:12pt}
.cv-headline{font-family:'Crimson Pro',Georgia,serif;font-weight:700;font-size:16pt;text-transform:uppercase;text-align:center;margin:12pt 0 14pt;line-height:1.25}
.cv-sum{margin:0 0 6pt}
.cv-sec{border-top:.75pt solid #000;margin-top:12pt;padding-top:9pt}
.cv-h{font-family:'Crimson Pro',Georgia,serif;font-weight:400;font-size:16pt;text-transform:uppercase;text-align:center;margin:0 0 14pt;line-height:1.2;letter-spacing:0;border:0;padding:0;color:#000}
.cv-grid{display:grid;grid-template-columns:187pt 172pt 1fr;column-gap:0}.cv-grid span{padding-right:7pt}
.cv-company{font-weight:700;margin-bottom:9pt}
.cv-role{display:flex;justify-content:space-between;gap:18pt;align-items:baseline;margin:0}
.cv-role b{font-size:12pt;line-height:16.5pt}
.cv-role span{font-weight:700;white-space:nowrap}
.cv-sub{font-weight:700;font-size:12pt;line-height:16.5pt}
.cv-sep{border-top:.75pt solid #000;margin-top:13pt;padding-top:19pt}
.cv-ul{margin:9pt 0 0;padding-left:18.7pt;list-style:none}
.cv-ul li{position:relative;margin:0}
.cv-ul li::before{content:'';position:absolute;left:-12.3pt;top:5.4pt;width:3.7pt;height:3.7pt;border-radius:50%;background:#000}
.cv-cert{line-height:17.4pt}
.cv-cert a{text-decoration:underline}
.sheet p{margin:0 0 6pt}
@media print{.cv-sec,.cv-role{break-inside:avoid-page}.cv-ul li{break-inside:avoid}}
@media (max-width:820px){.cv-grid{grid-template-columns:1fr 1fr}.cv-role{flex-direction:column;gap:0}}
`;
