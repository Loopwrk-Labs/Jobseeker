// Profil kao forma (14.12.2026): Markdown profila ostaje format čuvanja (agent, read_rules, CV i
// stranica Profil ga čitaju), a korisnik ga uređuje kroz polja. Ovde: Markdown → polja → Markdown,
// bez gubitka sekcija koje forma ne poznaje.

export type FixedKey = 'headline' | 'summary' | 'results' | 'competencies' | 'tools';
export interface ProfileSection { title: string; body: string }
export interface ProfileDoc {
  name: string;
  intro: string; // redovi ispod imena (npr. lokacija, kontakt)
  fixed: Record<FixedKey, ProfileSection>;
  other: ProfileSection[];
}

export const FIXED: { key: FixedKey; rx: RegExp; title: string }[] = [
  { key: 'headline', rx: /^(headline|naslov|pozicija)\b/i, title: 'Headline' },
  { key: 'summary', rx: /^(summary|ukratko|o meni|rezime|about)/i, title: 'Summary' },
  { key: 'results', rx: /(^results?\b|rezultat|achievements)/i, title: 'Results' },
  { key: 'competencies', rx: /(competenc|kompetenc)/i, title: 'Key competencies' },
  { key: 'tools', rx: /^(tools|alati|ve[sš]tine|skills)/i, title: 'Tools' },
];

export function parseProfile(md: string): ProfileDoc {
  const lines = (md ?? '').replace(/\r/g, '').split('\n');
  let name = '';
  const intro: string[] = [];
  const secs: ProfileSection[] = [];
  let cur: ProfileSection | null = null;
  for (const l of lines) {
    const h1 = /^#\s+(.+)$/.exec(l);
    const h2 = /^##\s+(.+)$/.exec(l);
    if (h1 && !name && !cur) { name = h1[1].trim(); continue; }
    if (h2) { cur = { title: h2[1].trim(), body: '' }; secs.push(cur); continue; }
    if (cur) cur.body += (cur.body ? '\n' : '') + l;
    else intro.push(l);
  }
  for (const s of secs) s.body = s.body.replace(/^\n+|\n+$/g, '');
  const fixed = {} as Record<FixedKey, ProfileSection>;
  const other: ProfileSection[] = [];
  for (const s of secs) {
    const f = FIXED.find((x) => x.rx.test(s.title) && !fixed[x.key]);
    if (f) fixed[f.key] = s;
    else other.push(s);
  }
  for (const f of FIXED) if (!fixed[f.key]) fixed[f.key] = { title: f.title, body: '' };
  return { name, intro: intro.join('\n').replace(/^\n+|\n+$/g, ''), fixed, other };
}

/** Rezultati: jedan po stavci (bullet ili red). */
export function resultItems(body: string): string[] {
  const out: string[] = [];
  for (const l of body.split('\n')) {
    const t = l.trim();
    if (!t) continue;
    if (/^[-*•]\s+/.test(t) || !out.length) out.push(t.replace(/^[-*•]\s+/, ''));
    else out[out.length - 1] += ' ' + t; // nastavak prethodne stavke
  }
  return out.filter(Boolean);
}

/** Kompetencije: odvojene sa ; (ili novim redom / bulletom). Zarezi ostaju unutar stavke. */
export function tagItems(body: string): string[] {
  const parts = /;/.test(body) ? body.split(/;|\n/) : body.split('\n').length > 1 ? body.split('\n') : body.split(/,(?![^()]*\))/);
  return [...new Set(parts.map((x) => x.replace(/^[-*•]\s+/, '').trim()).filter(Boolean))];
}

export function buildProfileMd(d: ProfileDoc): string {
  const out: string[] = [`# ${d.name.trim() || 'Profil'}`];
  if (d.intro.trim()) out.push(d.intro.trim());
  const sec = (s: ProfileSection) => {
    const body = s.body.replace(/\r/g, '').trim();
    if (body) out.push('', `## ${s.title.trim()}`, body);
  };
  for (const f of FIXED) sec(d.fixed[f.key]);
  for (const s of d.other) if (s.title.trim()) sec(s);
  return out.join('\n') + '\n';
}

/** Da li rich editor može da prikaže i vrati ovaj tekst bez gubitka (inače ide običan tekst). */
export function richSafe(md: string): boolean {
  return !/^\s+[-*]\s|^#{1,6}\s|^\s*>|^\s*\|.*\||^```|<[a-z]/im.test(md ?? '');
}

export interface ProfileCheck { key: string; label: string }
/** Obavezna polja profila (forma i onboarding). */
export function profileMissing(d: ProfileDoc): ProfileCheck[] {
  const miss: ProfileCheck[] = [];
  if (!d.name.trim()) miss.push({ key: 'name', label: 'Ime' });
  if (!d.fixed.headline.body.trim()) miss.push({ key: 'headline', label: 'Naziv pozicije (Headline)' });
  if (d.fixed.summary.body.trim().length < 40) miss.push({ key: 'summary', label: 'Ukratko o tebi (bar 2 rečenice)' });
  if (resultItems(d.fixed.results.body).length < 2) miss.push({ key: 'results', label: 'Bar 2 rezultata sa brojevima' });
  if (!d.fixed.competencies.body.trim() && !d.fixed.tools.body.trim()) miss.push({ key: 'competencies', label: 'Kompetencije ili alati' });
  return miss;
}
