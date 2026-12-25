import { Door } from '../../views/layout';
import { Icon } from '../../views/icon';
import { Hono } from 'hono';
import { prepareTenant } from '../users/routes';
import { groupKey, LEVEL_NAME, LEVELS, MAX_GROUPS, nextColor, nextGroupId, type GroupLevel, type SearchGroup } from '../../lib/groups';
import { newGroupText } from '../profile/search';
import { aiStatus } from './connect';
import { syncTesterPlatforms, type TesterWish } from '../../lib/testerPlatforms';
import type { Env, SessionUser } from '../../types';
import { getSetting, setSetting } from '../settings/service';
import { vocative } from '../../lib/vocative';
import { cleanFacts, type ProfileFacts } from '../../lib/gaps';
import { saveFacts } from '../../lib/gapsStore';

type Vars = { user: SessionUser | null };
export const onboardingRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

/** Everything the wizard collects, saved after each step so a reload never loses work. */
interface Draft {
  headline?: string;
  location?: string;
  years?: string;
  summary?: string;
  roles?: string;
  skills?: string;
  results?: string;
  languages?: string;
  levels?: string[];
  /** Search groups chosen in step „Šta tražiš“ (1–5). */
  groups?: { name: string; level: GroupLevel; roles: string }[];
  workMode?: string;
  countries?: string;
  contracts?: string[];
  salaryMin?: string;
  salaryCur?: string;
  salaryPer?: string;
  avoid?: string;
  ai?: string;
  timezone?: string;
  workAuth?: string;
  notice?: string;
  relocation?: string;
  cvDone?: boolean;
  cvParsed?: boolean;
  /** Odgovori za koje je spisak platformi već izabran; dok se ne promene, ručni izbor ostaje. */
  platKey?: string;
}

// 14.12.: „Poveži AI“ više nije deo onboardinga (radi se kasnije, sa računara, na strani Agent),
// pa onboarding može da se završi i sa telefona. Novi korak „Uslovi“ (knockout odgovori).
const STEPS = [
  ['cv', 'CV'],
  ['iskustvo', 'Iskustvo'],
  ['uslovi', 'Uslovi'],
  ['cilj', 'Šta tražiš'],
  ['platforme', 'Platforme'],
  ['kraj', 'Pregled'],
] as const;
type Step = (typeof STEPS)[number][0];
const isStep = (v: unknown): v is Step => STEPS.some(([k]) => k === v);
const kicker = (st: Step) => `Korak ${STEPS.findIndex(([k]) => k === st) + 1} od ${STEPS.length}`;

/** Obavezna polja po koraku (#4: onboarding vodi kroz sve, da korisnik ne mora da se vraća). */
export function obMissing(d: Draft, which: 'iskustvo' | 'uslovi'): string[] {
  const m: string[] = [];
  const lines = (v?: string) => (v ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).length;
  if (which === 'iskustvo') {
    if (!d.headline?.trim()) m.push('headline');
    if (!d.location?.trim()) m.push('location');
    if (!d.years?.trim()) m.push('years');
    if ((d.summary ?? '').trim().length < 40) m.push('summary');
    if (lines(d.results) < 2) m.push('results');
    if (!d.skills?.trim()) m.push('skills');
  } else {
    if (!d.timezone?.trim()) m.push('timezone');
    if (!d.workAuth?.trim()) m.push('workAuth');
    if (!d.languages?.trim()) m.push('languages');
    if (!(d.contracts ?? []).length) m.push('contracts');
    if (!d.salaryMin?.trim()) m.push('salaryMin');
  }
  return m;
}
const MISS_LABEL: Record<string, string> = {
  headline: 'naziv pozicije', location: 'lokacija', years: 'godine iskustva', summary: 'ukratko o tebi (bar 2 rečenice)', results: 'bar 2 rezultata', skills: 'veštine i alati',
  timezone: 'vremenska zona', workAuth: 'državljanstvo i radne dozvole', languages: 'jezici', contracts: 'tip ugovora', salaryMin: 'minimalna plata',
};
const Why = ({ children }: { children: any }) => <p class="pe-why">{children}</p>;
const Err = ({ miss }: { miss: string[] }) => (miss.length ? <div class="flash err" style="margin-bottom:14px"><span>Fali: <b>{miss.map((k) => MISS_LABEL[k] ?? k).join(', ')}</b>. Bez ovoga agent ne može dobro da bira oglase i piše prijave.</span></div> : null);
const Req = () => <span class="pe-req" title="Obavezno">*</span>;

export async function onboardingDone(db: D1Database): Promise<boolean> {
  return !!(await getSetting(db, 'onboarding_done'));
}
async function getDraft(db: D1Database): Promise<Draft> {
  try { return JSON.parse((await getSetting(db, 'onboarding'))?.value ?? '{}') as Draft; } catch { return {}; }
}
async function saveDraft(db: D1Database, patch: Draft): Promise<Draft> {
  const d = { ...(await getDraft(db)), ...patch };
  await setSetting(db, 'onboarding', JSON.stringify(d));
  return d;
}
const str = (v: unknown, max = 4000) => String(v ?? '').trim().slice(0, max);
const list = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]).map(String);

// ------------------------------------------------------------------ CV → profil (Workers AI, jednom po korisniku)

const SECTION = /^(profesionalno iskustvo|edukacija|klju[cč]ne (ve[sš]tine|kompetencije)|kompetencije|strani jezici|kursevi|projekti|hobiji|interesovanja|biografija|kontakt|contact|languages|key competencies|competencies|core competencies|skills|key skills|technical skills|tools|tech stack|technologies|experience|work experience|professional experience|employment|education|education & certifications|certifications|languages|summary|profile|about( me)?|projects|interests|ve[sš]tine|alati|tehnologije|iskustvo|radno iskustvo|obrazovanje|sertifikati|jezici|o meni|profil|rezime)\b/i;
const SKILL_SEC = /^(klju[cč]ne (ve[sš]tine|kompetencije)|kompetencije|key competencies|competencies|core competencies|skills|key skills|technical skills|tools|tech stack|technologies|ve[sš]tine|alati|tehnologije)/i;
const LANG_SEC = /^(languages|jezici|strani jezici)/i;
const WORK_SEC = /^(experience|work experience|professional experience|employment|iskustvo|radno iskustvo|profesionalno iskustvo)/i;
/** „osam godina“, „eight years“: broj napisan rečju. */
const NUM_WORD: Record<string, number> = { dve: 2, tri: 3, četiri: 4, cetiri: 4, pet: 5, šest: 6, sest: 6, sedam: 7, osam: 8, devet: 9, deset: 10, jedanaest: 11, dvanaest: 12, petnaest: 15, dvadeset: 20, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20 };

/** Deterministic CV reader: works without AI and never invents anything, it only copies lines from the CV. */
export function heuristicCv(raw: string): Partial<Draft> {
  const lines = raw.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const clean = (l: string) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  const isBullet = (l: string) => /^[-•*▪●–]\s+/.test(l);
  const unbullet = (l: string) => clean(l.replace(/^[-•*▪●–]\s+/, ''));
  const heading = (l: string) => {
    if (/^#{1,3}\s/.test(l)) return clean(l);
    const c = clean(l);
    return c.length < 45 && !isBullet(l) && SECTION.test(c.replace(/:$/, '')) ? c.replace(/:$/, '') : null;
  };
  // sections
  const sections: { name: string; body: string[] }[] = [{ name: '', body: [] }];
  for (const l of lines) {
    if (!l) continue;
    const h = heading(l);
    if (h && (SECTION.test(h) || /^##\s/.test(l))) sections.push({ name: h, body: [] });
    else sections[sections.length - 1].body.push(l);
  }
  const all = lines.filter(Boolean);
  // headline: first non-section "##" heading; location: the segment with a comma on the contact/title line
  const h2 = all.find((l) => /^##\s/.test(l) && !SECTION.test(clean(l)));
  let headline = clean(h2 ?? '').slice(0, 120);
  let location = '';
  for (const l of all.slice(1, 8)) {
    if (/^#/.test(l) || heading(l)) continue;
    const segs = unbullet(l).split(/\s[·|•]\s|\s\|\s|\s{3,}/).map((x) => x.replace(/\([^)]*\)/g, '').trim()).filter(Boolean);
    if (segs.length < 2 && !/@|\+\d/.test(l)) continue;
    for (const g of segs) {
      if (/@|\d{3}|http|www\.|linkedin|github/i.test(g) || g.length > 60) continue;
      if (!location && /,/.test(g)) location = g;
      else if (!headline && !/,/.test(g)) headline = g;
    }
    if (location) break;
  }
  if (!headline) {
    const l2 = all[1] && clean(all[1]);
    if (l2 && l2.length < 70 && !/@|\d{3}/.test(l2) && !heading(all[1])) headline = l2;
  }
  // summary: first long prose paragraph
  const para = all.find((l) => !/^#/.test(l) && !isBullet(l) && clean(l).length > 120 && !/@/.test(l));
  const summary = para ? (clean(para).match(/[^.!?]+[.!?]+/g) ?? [clean(para)]).slice(0, 3).map((x) => x.trim()).join(' ') : '';
  // years: stated explicitly, else span of the dates in the CV
  let years = '';
  const ym = raw.match(/(\d{1,2})\+?\s*(years|yrs|godina|god\.)/i);
  const yw = ym ? null : raw.toLowerCase().match(/([a-zčćšđž]+)\s+(?:years|godina|godine)(?=[^a-zčćšđž]|$)/g)?.map((x) => NUM_WORD[x.split(/\s/)[0]]).find(Boolean);
  if (ym) years = ym[1];
  else if (yw) years = String(yw);
  else {
    const now = new Date().getFullYear();
    // Godine školovanja nisu radno iskustvo: ako CV ima sekciju sa iskustvom, gleda se samo ona.
    const work = sections.filter((s) => WORK_SEC.test(s.name)).flatMap((s) => s.body).join('\n');
    const src = /\b(19[89]\d|20[0-3]\d)\b/.test(work) ? work : raw;
    const ys = [...src.matchAll(/\b(19[89]\d|20[0-3]\d)\b/g)].map((m) => +m[1]).filter((y) => y <= now);
    if (ys.length && /present|danas|sada|trenutno|current|now/i.test(src)) ys.push(now);
    if (ys.length >= 2) years = String(Math.max(...ys) - Math.min(...ys));
  }
  // results: bullets / sentences with numbers, strongest first
  const cand = new Map<string, number>();
  const add = (t: string) => {
    const x = t.replace(/\s+/g, ' ').trim().replace(/[;,]$/, '');
    if (x.length < 25 || x.length > 260 || /@|http|\+\d{3}|\b(19|20)\d\d\b.*[–-].*\b((19|20)\d\d|present)/i.test(x) || !/\d/.test(x)) return;
    let sc = 0;
    if (/%/.test(x)) sc += 3;
    if (/\b(cut|reduc|increas|improv|grew|grow|saved|boost|raised|doubl|tripl|smanji|pove[cć]a|unapred|u[sš]tede)/i.test(x)) sc += 2;
    if (/\d+\+?\s*(people|employees|members|teams?|clients|ljudi|zaposlen|[cč]lanova|timova|klijenata)/i.test(x)) sc += 1;
    if (/\b(points?|poena|x\b|times|puta)\b/i.test(x)) sc += 1;
    if (/€|\$|\b(eur|usd|rsd|gbp)\b|bud[zž]et|\d+\s*(projek|projec|klijen|clien|upita|tickets?)/i.test(x)) sc += 1;
    if (/^(led|delivered|managed|built|launched|scaled|grew|hired|vodio|isporu[cč]io|upravljao|napravio|izgradio)\b/i.test(x)) sc += 1;
    if (sc > 0 && !cand.has(x)) cand.set(x, sc);
  };
  for (const l of all) if (isBullet(l)) add(unbullet(l));
  if (cand.size < 3) for (const l of all) if (!isBullet(l) && !/^#/.test(l)) for (const s of clean(l).match(/[^.!?]+[.!?]?/g) ?? []) add(s);
  const results = [...cand.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([x]) => x.charAt(0).toUpperCase() + x.slice(1)).join('\n');
  // skills & languages from their sections
  const items = (rx: RegExp) => sections.filter((s) => rx.test(s.name)).flatMap((s) => s.body.flatMap((l) => (isBullet(l) ? [unbullet(l)] : clean(l).replace(/^[A-Za-zčćšđž ]{2,20}:\s*/, '').split(/\s*[,·;]\s*/)))).map((x) => x.trim()).filter((x) => x && x.length < 60);
  const skills = [...new Set(items(SKILL_SEC))].slice(0, 30).join(', ');
  let languages = [...new Set(items(LANG_SEC))].slice(0, 8).join(', ');
  if (!languages) {
    const lm = raw.match(/\b(English|Engleski|German|Nema[cč]ki|Spanish|[SŠ]panski|French|Francuski|Russian|Ruski|Italian|Italijanski)\b[^\n,;]{0,25}/gi);
    if (lm) languages = [...new Set(lm.map((x) => x.trim()))].slice(0, 6).join(', ');
  }
  // location fallback: a short „City, Country“ line at the top or in the contact block (sidebar CVs)
  if (!location) {
    const near = [...all.slice(0, 8), ...sections.filter((x) => /^(kontakt|contact)/i.test(x.name)).flatMap((x) => x.body)];
    location = near.map(clean).find((l) => l.length < 45 && /^\p{Lu}[\p{L} .-]+,\s*\p{Lu}[\p{L} .-]+$/u.test(l)) ?? '';
  }
  // roles: titles of the positions in the CV (+ the headline); schools and courses are not roles
  const roleSet = new Set<string>();
  if (headline) roleSet.add(headline.split(/\s[-–—]\s/)[0].trim());
  const hasH3 = all.some((l) => /^###\s/.test(l));
  const skipSec = /^(education|obrazovanje|edukacija|certif|sertifikati|kursevi|courses|training|projects|projekti|awards)/i;
  const jobLines = sections.filter((x) => !skipSec.test(x.name)).flatMap((x) => x.body);
  const DATED = /(19|20)\d\d\.?\s*[–—-]\s*(\w+\.?\s)?((19|20)\d\d|present|current|now|danas|sada|trenutno)/i;
  for (const l of jobLines) {
    if (isBullet(l)) continue;
    const c = clean(l);
    // „Naziv, Firma, 2018 – 2021“
    const triple = DATED.test(l) ? c.match(/^([^,·|]{3,60}),\s*[^,]{2,60},\s*(\w+\.?\s)?(19|20)\d\d/) : null;
    const plain = !/^[#*]/.test(l) && /,\s*(\w+\.?\s)?(19|20)\d\d\s*[–—-]/.test(l);
    if (!triple && !/^###\s/.test(l) && !plain && !(!hasH3 && /^\*\*/.test(l) && DATED.test(l))) continue;
    if (/personal project|li[cč]ni projekat/i.test(l)) continue;
    const t = triple ? triple[1].trim() : plain ? c.split(',')[0].trim() : c.split(/\s[—|]\s|\s·\s/)[0].split(/\s[–-]\s/)[0].replace(/\b(19|20)\d\d\b.*$/, '').trim();
    // Naslov sekcije zalepljen ispred pozicije („Radno iskustvo Koordinator prodaje“) nije deo uloge.
    const role = t.replace(/^(radno iskustvo|profesionalno iskustvo|iskustvo|work experience|professional experience|experience|employment)[:\s]+(?=\S)/i, '').replace(/[,;]+$/, '').trim();
    if (role && role.length < 70 && !/\d{4}/.test(role) && !SECTION.test(role)) roleSet.add(role);
  }
  if (!headline && roleSet.size) headline = [...roleSet][0];
  const roles = [...roleSet].slice(0, 8).join('\n');
  return { headline, location, years, summary, roles, skills, results, languages };
}

async function aiCv(ai: Ai | undefined, text: string): Promise<Partial<Draft>> {
  if (!ai || text.length < 200) return {};
  const keys = ['headline', 'location', 'years', 'summary', 'roles', 'skills', 'results', 'languages'];
  const prompt = `Read this CV and fill the JSON fields, in the CV's language. Use "" when the CV does not say.
headline: current or target job title, a few words. location: city, country. years: total years of professional experience, number only.
summary: 2-3 sentence professional summary in first person. roles: 5-8 job titles to search for, one per line.
skills: 10-20 key skills and tools, comma separated. results: the 3-6 strongest measurable results, one per line, copied word for word from the CV, never invented.
languages: spoken languages with level, comma separated.

CV:
${text.slice(0, 12000)}`;
  const schema = { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])), required: keys };
  const models = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/meta/llama-3.1-8b-instruct'];
  for (const model of models) {
    try {
      const r = (await ai.run(model as any, { messages: [{ role: 'user', content: prompt }], max_tokens: 1500, response_format: { type: 'json_schema', json_schema: schema } } as any)) as { response?: unknown };
      let j: Record<string, unknown> | null = null;
      if (r.response && typeof r.response === 'object') j = r.response as Record<string, unknown>;
      else { const m = String(r.response ?? '').match(/\{[\s\S]*\}/); if (m) j = JSON.parse(m[0]); }
      if (!j) continue;
      const s = (k: string) => (typeof j![k] === 'string' ? (j![k] as string).trim().slice(0, 2000) : Array.isArray(j![k]) ? (j![k] as unknown[]).map(String).join('\n').slice(0, 2000) : typeof j![k] === 'number' ? String(j![k]) : '');
      const out = Object.fromEntries(keys.map((k) => [k, s(k)])) as Partial<Draft>;
      if (Object.values(out).filter(Boolean).length >= 3) return out;
    } catch { /* try the next model */ }
  }
  return {};
}

/** CV → draft profile. The rule-based reader always runs; AI (once per tester) improves the free-text fields. */
async function parseCv(ai: Ai | undefined, text: string): Promise<Partial<Draft>> {
  const h = heuristicCv(text);
  const a = await aiCv(ai, text);
  const pick = (k: keyof Draft, prefer: 'h' | 'a') => (prefer === 'h' ? (h[k] || a[k]) : (a[k] || h[k])) as string;
  return {
    headline: pick('headline', 'h'), location: pick('location', 'h'), years: pick('years', 'h'), summary: pick('summary', 'h'),
    results: pick('results', 'h'), skills: pick('skills', 'h'), languages: pick('languages', 'a'), roles: pick('roles', 'a'),
  };
}

// ------------------------------------------------------------------ pravljenje profila i kriterijuma

const LEVEL_TEXT = {
  head: ['Head/Senior', 'head', 'Head, Director, Lead i Principal uloge.'],
  mid: ['Mid', 'mid', 'Manager, Specialist i Consultant uloge srednjeg nivoa.'],
  junior: ['Junior ops/admin', 'mid', 'Operations, admin i podrška; dobro za paralelni prihod.'],
} as const;
/** Groups from the draft; older drafts (roles + levels) become one group per chosen level. */
function draftGroups(d: Draft): { name: string; level: GroupLevel; roles: string }[] {
  if (d.groups?.length) return d.groups;
  const lv = (d.levels?.length ? d.levels : ['mid']).filter((k) => k in LEVEL_TEXT) as GroupLevel[];
  return [{ name: 'Moja pretraga', level: lv[0] ?? 'mid', roles: d.roles ?? '' }]; // highest chosen level
}
const allRoles = (d: Draft) => draftGroups(d).map((g) => g.roles).join('\n');

const CONTRACTS: [string, string][] = [['full', 'Full-time'], ['part', 'Part-time'], ['contract', 'Contract / freelance'], ['fractional', 'Fractional / interim']];
const MODES: [string, string][] = [['remote', 'Samo potpuno remote'], ['hybrid', 'Remote ili hibrid'], ['any', 'Svejedno (i kancelarija)']];

function bullets(s?: string) {
  return (s ?? '').split(/\n|;/).map((x) => x.replace(/^[-•*\s]+/, '').trim()).filter(Boolean).map((x) => `- ${x}`).join('\n');
}

function buildProfile(name: string, d: Draft): string {
  return [
    `# ${name}`,
    [d.headline, d.location, d.years ? `${d.years} godina iskustva` : ''].filter(Boolean).join(' · '),
    '',
    d.headline ? `## Headline\n${d.headline}\n` : '',
    d.summary ? `## Ukratko\n${d.summary}\n` : '',
    d.results ? `## Ključni rezultati (piši ih tačno ovako)\n${bullets(d.results)}\n` : '',
    d.skills ? `## Veštine i alati\n${d.skills}\n` : '',
    d.languages ? `## Jezici\n${d.languages}\n` : '',
    `## Šta tražim\n${draftGroups(d).map((g) => `### ${g.name} (${LEVEL_NAME[g.level]})\n${bullets(g.roles)}`).join('\n\n')}`,
  ].filter((x) => x !== '').join('\n');
}

function buildCriteria(d: Draft): Record<string, string> {
  const mode = MODES.find(([k]) => k === d.workMode)?.[1] ?? 'Samo potpuno remote';
  const contracts = (d.contracts ?? []).map((k) => CONTRACTS.find(([x]) => x === k)?.[1]).filter(Boolean).join(', ') || 'svi tipovi';
  const salary = d.salaryMin ? `${d.salaryMin} ${d.salaryCur ?? 'EUR'} ${d.salaryPer === 'year' ? 'godišnje' : d.salaryPer === 'hour' ? 'po satu' : 'mesečno'}` : null;
  const common = `# PRETRAGA: zajednička pravila
Napravljeno u onboardingu. Menjaj slobodno; agent čita ovaj tekst pre svake pretrage.

# Tvrdi filteri (samo ovo izbacuje oglas)
1. Intern, trainee ili unpaid.
2. Način rada: ${mode}.${d.countries ? ` Dozvoljene zemlje / zone: ${d.countries}.` : ''} Oglas koji isključuje moju lokaciju ili traži relokaciju ne ulazi.
3. Oglas je zatvoren ili stariji od 30 dana; oglas koji ne može da se potvrdi na originalnoj stranici ne ulazi.
4. Firma ili pozicija je na listi Izbačeni.
5. Provera legitimnosti je dala 'scam'.${d.avoid ? `\n6. Ne želim: ${d.avoid}.` : ''}

# Ocena (fit 1–10)
Koliko uloga, nivo, domen i lokacija odgovaraju profilu. U tracker ide sve sa fit 5 ili više; kad nisi siguran, upiši sa nižim fitom i razlogom u risks.
- Tip ugovora koji me zanima: ${contracts}.
${salary ? `- Minimalna plata: ${salary}. Ako je plata u oglasu jasno ispod, upiši to u risks i spusti fit za 2.` : '- Plata ne utiče na ulazak; samo se upisuje ako je navedena.'}

# Izvori
Platforme iz tabele platforms (in_search = 1), prvo API i RSS, browser poslednji. Ne loguj se nigde i ne šalji ništa.`;
  const out: Record<string, string> = { criteria: common };
  const meta: SearchGroup[] = [];
  for (const g of draftGroups(d).slice(0, MAX_GROUPS)) {
    const sg: SearchGroup = { id: nextGroupId(meta), name: g.name, level: g.level, color: nextColor(meta) };
    meta.push(sg);
    out[groupKey(sg.id)] = newGroupText(g.name, g.level, bullets(g.roles));
  }
  out.search_groups = JSON.stringify(meta);
  return out;
}

/** Uslovi iz onboardinga → strukturisana polja profila (knockout provera i odgovori u prijavama). */
export function draftFacts(d: Draft): ProfileFacts {
  const contract = (d.contracts ?? []).map((k) => CONTRACTS.find(([x]) => x === k)?.[1]).filter(Boolean).join(', ');
  return cleanFacts({
    location: d.location, timezone: d.timezone, work_auth: d.workAuth, languages: d.languages, years: d.years,
    work_modes: d.workMode === 'any' ? ['remote', 'hybrid', 'onsite'] : d.workMode === 'hybrid' ? ['remote', 'hybrid'] : ['remote'],
    salary_min: d.salaryMin?.replace(/[.,](?=\d{3}\b)/g, ''), salary_currency: d.salaryCur, salary_period: d.salaryPer, contract, notice: d.notice, relocation: d.relocation,
  });
}

// ------------------------------------------------------------------ prikaz

function Shell({ user, step, children }: { user: SessionUser; step: Step; children: any }) {
  const idx = STEPS.findIndex(([k]) => k === step);
  return (
    <Door title="Podešavanje profila" theme={user.theme} wide right={<form method="post" action="/logout"><button class="btn btn-sm" type="submit">{user.imp ? 'Izađi iz tuđeg naloga' : 'Odjava'}</button></form>}>
      <ol class="ob-steps" aria-label="Koraci">
        {STEPS.map(([k, label], i) => (
          <li class={i < idx ? 'done' : i === idx ? 'on' : ''} aria-current={i === idx ? 'step' : undefined}>
            {i < idx ? <a href={`/onboarding?step=${k}`}><i></i><span>{label}</span></a> : <><i></i><span>{label}</span></>}
          </li>
        ))}
      </ol>
      <section class="door-card">{children}</section>
      <script src="/profile-edit.js" defer></script>
    </Door>
  );
}

function Nav({ back, next = 'Dalje' }: { back?: Step; next?: string }) {
  return (
    <div class="ob-nav">
      {back ? <a href={`/onboarding?step=${back}`} class="btn btn-line">Nazad</a> : <span></span>}
      <button type="submit" class="btn btn-go ob-next">{next}</button>
    </div>
  );
}

const Chk = ({ name, value, label, on }: { name: string; value: string; label: string; on: boolean }) => (
  <label class="ob-chk"><input type="checkbox" name={name} value={value} checked={on} /><span>{label}</span></label>
);
const Rad = ({ name, value, label, on }: { name: string; value: string; label: string; on: boolean }) => (
  <label class="ob-chk"><input type="radio" name={name} value={value} checked={on} /><span>{label}</span></label>
);

onboardingRoutes.get('/onboarding', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const look = !!user.imp && !user.imp.edit; // „samo gledanje“ must not change anything, not even through a GET
  // A reset tester account has no platforms: copy the current public list again.
  if (!look && (user.db ?? 'DB') !== 'DB' && !(await db.prepare('SELECT COUNT(*) AS n FROM platforms').first<{ n: number }>())?.n) await prepareTenant(c.env, user.db);
  const d = await getDraft(db);
  const q = c.req.query('step');
  if (q === 'povezi' || q === 'ai') return c.redirect((await onboardingDone(db)) ? '/agent' : '/onboarding?step=kraj');
  const step: Step = isStep(q) ? q : d.cvDone ? 'iskustvo' : 'cv';
  const first = vocative(user.name.split(' ')[0]);

  if (step === 'cv') {
    return c.html(
      <Shell user={user} step="cv">
        <h1 class="ob-h">Dobro došao, {first}.</h1>
        <p class="ob-lede">Kreni od CV-a. Pročitam ga i popunim tvoj profil, a ti samo proveriš. Na osnovu njega agent kasnije piše prijave, pa iz CV-a uzima samo ono što zaista piše u njemu.</p>
        <form method="post" action="/onboarding/cv" enctype="multipart/form-data" class="ob-form" id="obCv">
          <label class="ob-drop" for="cvFile">
            <input type="file" id="cvFile" name="file" accept="application/pdf" />
            <b>Izaberi CV (PDF)</b>
            <span class="faint" id="cvStatus">ili ga prevuci ovde. Čita se u tvom browseru.</span>
          </label>
          <details class="ob-more">
            <summary class="fold">Nemaš PDF? Nalepi tekst CV-a</summary>
            <textarea name="cv_text" id="cvText" data-no-mic rows={10} placeholder="Tekst CV-a…"></textarea>
          </details>
          <Nav next="Pročitaj CV" />
        </form>
        <form method="post" action="/onboarding/skip-cv"><button type="submit" class="ob-skip">Preskoči, popuniću ručno</button></form>
        <script type="module" src="/onboarding.js"></script>
      </Shell>,
    );
  }

  if (step === 'cilj') {
    return c.html(
      <Shell user={user} step="cilj">
        <h1 class="ob-h">Šta tražiš?</h1>
        <p class="ob-lede">Ovo agent koristi kao filter: za svaku grupu pravi posebne pretrage. Sve kasnije možeš da promeniš u Agent → Grupe pretrage.</p>
        <form method="post" action="/onboarding/cilj" class="ob-form">
          <div class="ob-gl">Grupe pretrage</div>
          <p class="faint" style="margin:-4px 0 12px;font-size:.9rem">Grupa je jedna vrsta posla koju tražiš: svoje ime, nivo i uloge. Agent za svaku pravi posebne upite. Jedna grupa je sasvim u redu; možeš ih imati do {MAX_GROUPS}.</p>
          {(() => {
            const gs = draftGroups(d);
            const rows = c.req.query('add') && gs.length < MAX_GROUPS ? [...gs, { name: '', level: 'mid' as GroupLevel, roles: '' }] : gs;
            return rows.map((g, i) => (
              <div class="ob-grp">
                <div class="ob-row">
                  <div class="field"><label>Ime grupe {i + 1}</label><input name={`g${i}_name`} value={g.name} maxlength={40} placeholder="npr. Customer Success leadership" /></div>
                  <div class="field"><label>Nivo</label><select name={`g${i}_level`}>{LEVELS.map(([k, t]) => <option value={k} selected={g.level === k}>{t}</option>)}</select></div>
                </div>
                <div class="field"><label>Uloge (jedna po redu)</label><textarea name={`g${i}_roles`} rows={4} placeholder={'Project Manager\nDelivery Manager'}>{g.roles}</textarea></div>
                {rows.length > 1 && <label class="ob-chk ob-del"><input type="checkbox" name={`g${i}_del`} value="1" /><span>Ukloni ovu grupu</span></label>}
              </div>
            ));
          })()}
          {draftGroups(d).length < MAX_GROUPS && <button type="submit" name="add" value="1" class="btn btn-line btn-sm" style="margin-bottom:16px">Dodaj još jednu grupu</button>}
          <div class="ob-group"><div class="ob-gl">Način rada</div>
            {MODES.map(([k, t]) => <Rad name="workMode" value={k} label={t} on={(d.workMode ?? 'remote') === k} />)}
          </div>
          <div class="field"><label>Zemlje ili vremenske zone koje ti odgovaraju</label><input name="countries" value={d.countries ?? ''} placeholder="npr. EU, UK, CET ±3h" /></div>
          <div class="field"><label>Šta sigurno ne želiš (opciono)</label><input name="avoid" value={d.avoid ?? ''} placeholder="npr. crypto, kockanje, cold calling" /></div>
          <Nav back="uslovi" />
        </form>
      </Shell>,
    );
  }

  if (step === 'iskustvo') {
    // CV is there but the draft was never filled from it (older flow or a failed parse): read it now.
    if (d.cvDone && !d.cvParsed) {
      const cv = await db.prepare("SELECT content FROM cv_versions WHERE is_default = 1 AND content IS NOT NULL ORDER BY id DESC LIMIT 1").first<{ content: string }>();
      if (cv?.content && cv.content.length >= 100) Object.assign(d, await saveDraft(db, { ...(await parseCv(c.env.AI_ONBOARD ?? c.env.AI, cv.content)), cvParsed: true }));
    }
    const fromCv = !!d.cvParsed;
    const miss = c.req.query('err') ? obMissing(d, 'iskustvo') : [];
    const bad = (k: string) => (miss.includes(k) ? ' pe-err' : '');
    const res = (d.results ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
    return c.html(
      <Shell user={user} step="iskustvo">
        <h1 class="ob-h">Tvoje iskustvo, tvojim rečima.</h1>
        <p class="ob-lede">{fromCv ? 'Popunio sam ovo iz tvog CV-a. Proveri i dopuni.' : 'Popuni ukratko.'} Ovo je najvažniji korak: agent u prijavama koristi <b>samo</b> ono što ovde piše i ništa ne izmišlja. Što je bolje popunjeno, to su bolji oglasi i prijave.</p>
        <Err miss={miss} />
        <form method="post" action="/onboarding/iskustvo" class="ob-form">
          <div class="ob-row">
            <div class={`field${bad('headline')}`}><label>Naziv pozicije<Req /></label><input name="headline" value={d.headline ?? ''} placeholder="npr. Implementation Manager" /></div>
            <div class={`field${bad('location')}`}><label>Grad, država<Req /></label><input name="location" value={d.location ?? ''} placeholder="Belgrade, Serbia" /></div>
            <div class={`field${bad('years')}`} style="max-width:140px"><label>Godine iskustva<Req /></label><input name="years" inputmode="numeric" value={d.years ?? ''} /></div>
          </div>
          <Why>Naziv pozicije piši kako ga firme zovu u oglasima. ATS sistemi i recruiteri najviše gledaju baš njega.</Why>
          <div class={`field${bad('summary')}`} style="margin-top:12px"><label>Ukratko o tebi (2–3 rečenice)<Req /></label><textarea name="summary" rows={3}>{d.summary ?? ''}</textarea></div>
          <div class={`field${bad('results')}`}>
            <label>Ključni rezultati sa brojevima (bar 2)<Req /></label>
            <div class="pe-list" data-list="results" data-ph="npr. Smanjio vreme implementacije za 50% uvođenjem standardnog procesa.">
              {(res.length ? res : ['', '']).map((r) => <div class="pe-li"><textarea name="results" rows={2}>{r}</textarea><button type="button" class="pe-x" aria-label="Ukloni"><Icon n="x" /></button></div>)}
              <button type="button" class="btn btn-line btn-sm" data-add>Dodaj rezultat</button>
            </div>
          </div>
          <Why>Rezultati se prepisuju <b>doslovno</b> u CV, cover letter i odgovore. Sa brojevima: %, broj ljudi, vreme, novac. Ovo najviše razlikuje dobru prijavu od generičke.</Why>
          <div class={`field${bad('skills')}`} style="margin-top:12px"><label>Veštine i alati<Req /></label><textarea name="skills" rows={2} placeholder="Salesforce, Jira, SQL, Team leadership…">{d.skills ?? ''}</textarea></div>
          <Why>Alati su često obavezni zahtevi u oglasu. Za svaki oglas aplikacija pokazuje koje zahteve pokrivaš, a koji ti fale.</Why>
          <Nav back="cv" />
        </form>
      </Shell>,
    );
  }

  if (step === 'uslovi') {
    const miss = c.req.query('err') ? obMissing(d, 'uslovi') : [];
    const bad = (k: string) => (miss.includes(k) ? ' pe-err' : '');
    return c.html(
      <Shell user={user} step="uslovi">
        <h1 class="ob-h">Tvoji uslovi</h1>
        <p class="ob-lede">Na ovim pitanjima kandidati najčešće <b>automatski ispadaju</b> u formama za prijavu: lokacija, dozvola za rad, jezik, plata. Agent ih proverava za svaki oglas i upozori te pre nego što potrošiš vreme na prijavu.</p>
        <Err miss={miss} />
        <form method="post" action="/onboarding/uslovi" class="ob-form">
          <div class="ob-row">
            <div class={`field${bad('timezone')}`}><label>Vremenska zona<Req /></label><input name="timezone" value={d.timezone ?? 'CET (UTC+1)'} /></div>
            <div class={`field${bad('languages')}`}><label>Jezici i nivo<Req /></label><input name="languages" value={d.languages ?? ''} placeholder="English C1, Serbian native" /></div>
          </div>
          <div class={`field${bad('workAuth')}`}><label>Državljanstvo i radne dozvole<Req /></label><input name="workAuth" value={d.workAuth ?? ''} placeholder="npr. Državljanin Srbije, bez EU radne dozvole" /></div>
          <Why>Mnogi oglasi traže „right to work in the EU/UK/US“. Ako to nemaš, takvi oglasi dobijaju upozorenje umesto preporuke.</Why>
          <div class={`ob-group${bad('contracts')}`} style="margin-top:12px"><div class="ob-gl">Tip ugovora koji prihvataš<Req /></div>
            {CONTRACTS.map(([k, t]) => <Chk name="contracts" value={k} label={t} on={(d.contracts ?? ['full', 'contract']).includes(k)} />)}
          </div>
          <div class="ob-row">
            <div class={`field${bad('salaryMin')}`}><label>Minimalna plata<Req /></label><input name="salaryMin" inputmode="decimal" value={d.salaryMin ?? ''} placeholder="npr. 3000" /></div>
            <div class="field"><label>Valuta</label><select name="salaryCur">{['EUR', 'USD', 'GBP', 'RSD'].map((x) => <option selected={(d.salaryCur ?? 'EUR') === x}>{x}</option>)}</select></div>
            <div class="field"><label>Period</label><select name="salaryPer">{[['month', 'mesečno'], ['year', 'godišnje'], ['hour', 'po satu']].map(([v, l]) => <option value={v} selected={(d.salaryPer ?? 'month') === v}>{l}</option>)}</select></div>
          </div>
          <Why>Plata ispod tvog minimuma spušta ocenu oglasa, a broj služi i kao odgovor na pitanje „očekivana plata“.</Why>
          <div class="ob-row" style="margin-top:12px">
            <div class="field"><label>Otkazni rok / kada možeš da počneš</label><input name="notice" value={d.notice ?? ''} placeholder="npr. Odmah, ili 30 dana" /></div>
            <div class="field"><label>Selidba</label><input name="relocation" value={d.relocation ?? ''} placeholder="npr. Ne, samo remote" /></div>
          </div>
          <Nav back="iskustvo" />
        </form>
      </Shell>,
    );
  }

  if (step === 'platforme') {
    if (!look) await pickPlatforms(c.env, d);
    const { results } = await db.prepare('SELECT id, name, kind, in_search FROM platforms ORDER BY priority, name').all<{ id: number; name: string; kind: string; in_search: number }>();
    const all = results ?? [];
    const on = all.filter((p) => p.in_search), off = all.filter((p) => !p.in_search);
    return c.html(
      <Shell user={user} step="platforme">
        <h1 class="ob-h">Gde da agent traži?</h1>
        <p class="ob-lede">Izabrao sam {on.length} platformi prema ulogama i načinu rada koje si upisao. Agent ih čita bez tvoje prijave na sajtove. Samo klikni „Dalje“, a kasnije sve menjaš u Agent → Platforme.</p>
        <form method="post" action="/onboarding/platforme" class="ob-form">
          <div class="ob-group"><div class="ob-gl">Izabrano za tebe</div>
            <div class="ob-grid">{on.map((p) => <Chk name="p" value={String(p.id)} label={p.name} on />)}</div>
          </div>
          {off.length > 0 && (
            <details class="ob-more">
              <summary class="fold">Još {off.length} platformi koje možeš da uključiš</summary>
              <div class="ob-grid" style="margin-top:12px">{off.map((p) => <Chk name="p" value={String(p.id)} label={p.name} on={false} />)}</div>
            </details>
          )}
          <Nav back="cilj" />
        </form>
      </Shell>,
    );
  }

  // kraj
  const lv = draftGroups(d).map((g) => `${g.name} (${LEVEL_NAME[g.level]})`).join(', ');
  return c.html(
    <Shell user={user} step="kraj">
      <h1 class="ob-h">Spremno, {first}.</h1>
      <p class="ob-lede">Ovo je tvoj profil. Kad klikneš „Sačuvaj“, pravi se tvoj Jobseeker i odmah možeš da ga koristiš: da dodaješ oglase i pratiš prijave. Posle toga ostaje još jedan korak, sa računara: povezuješ svoj AI, da agent traži oglase umesto tebe.</p>
      <dl class="ob-sum">
        <div><dt>Pozicija</dt><dd>{d.headline || '—'}{d.location ? `, ${d.location}` : ''}</dd></div>
        <div><dt>Traži</dt><dd>{allRoles(d).split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 4).join(', ') || '—'}</dd></div>
        <div><dt>Grupe pretrage</dt><dd>{lv || '—'}</dd></div>
        <div><dt>Način rada</dt><dd>{MODES.find(([k]) => k === d.workMode)?.[1] ?? 'Samo potpuno remote'}{d.countries ? `, ${d.countries}` : ''}</dd></div>
        <div><dt>Minimalna plata</dt><dd>{d.salaryMin ? `${d.salaryMin} ${d.salaryCur ?? 'EUR'}` : 'nije postavljena'}</dd></div>
        <div><dt>Uslovi</dt><dd>{[d.timezone, d.languages, d.workAuth].filter(Boolean).join(', ') || '—'}</dd></div>
        <div><dt>Rezultati</dt><dd>{(d.results ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).length} upisanih</dd></div>
      </dl>
      <form method="post" action="/onboarding/finish" class="ob-form">
        <Nav back="platforme" next="Sačuvaj i kreni" />
      </form>
    </Shell>,
  );
});

/** Bira platforme po odgovorima. Poziva se ponovo samo kad se odgovori promene, i nikad posle završenog uvoda. */
async function pickPlatforms(env: Env, d: Draft): Promise<void> {
  const w: TesterWish = { roles: allRoles(d), workMode: d.workMode, countries: d.countries, contracts: d.contracts, location: d.location, avoid: d.avoid };
  const key = JSON.stringify(w);
  if (d.platKey === key || !env.MAIN || env.MAIN === env.DB || (await onboardingDone(env.DB))) return;
  if (await syncTesterPlatforms(env.MAIN, env.DB, w)) await saveDraft(env.DB, { platKey: key });
}

// ------------------------------------------------------------------ čuvanje koraka

onboardingRoutes.post('/onboarding/cv', async (c) => {
  const db = c.env.DB;
  const b = await c.req.parseBody();
  const text = str(b.cv_text, 40000);
  const file = b.file instanceof File && b.file.size > 0 ? b.file : null;
  if (text.length < 100 && !file) return c.redirect('/onboarding?step=cv');
  const blob = file && file.size <= 1_500_000 ? new Uint8Array(await file.arrayBuffer()) : null;
  await db.prepare('DELETE FROM cv_versions WHERE is_default = 1').run();
  await db
    .prepare("INSERT INTO cv_versions (name, focus, content, file_name, file_type, file_data, is_default) VALUES ('Glavni CV', 'Osnovni CV iz onboardinga', ?, ?, ?, ?, 1)")
    .bind(text || null, file?.name ?? null, file ? 'application/pdf' : null, blob)
    .run();
  const parsed = await parseCv(c.env.AI_ONBOARD ?? c.env.AI, text);
  await saveDraft(db, { ...parsed, cvDone: true, cvParsed: text.length >= 100 });
  return c.redirect('/onboarding?step=iskustvo');
});

onboardingRoutes.post('/onboarding/skip-cv', async (c) => {
  await saveDraft(c.env.DB, { cvDone: true });
  return c.redirect('/onboarding?step=iskustvo');
});

onboardingRoutes.post('/onboarding/cilj', async (c) => {
  const b = await c.req.parseBody({ all: true });
  const groups: { name: string; level: GroupLevel; roles: string }[] = [];
  for (let i = 0; i < MAX_GROUPS + 1; i++) {
    const name = str(b[`g${i}_name`], 40);
    const roles = str(b[`g${i}_roles`], 2000);
    if ((!name && !roles) || b[`g${i}_del`]) continue;
    const level = (['head', 'mid', 'junior'] as const).find((x) => x === b[`g${i}_level`]) ?? 'mid';
    if (groups.length < MAX_GROUPS) groups.push({ name: name || `Grupa ${groups.length + 1}`, level, roles });
  }
  if (!groups.length) groups.push({ name: 'Moja pretraga', level: 'mid', roles: '' });
  // Unique names (the agent tells groups apart by name).
  groups.forEach((g, i) => { if (groups.findIndex((x) => x.name.toLowerCase() === g.name.toLowerCase()) < i) g.name = `${g.name} ${i + 1}`; });
  await saveDraft(c.env.DB, {
    groups, roles: groups.map((g) => g.roles).join('\n'), workMode: str(b.workMode, 20), countries: str(b.countries, 200), avoid: str(b.avoid, 300),
  });
  if (b.add) return c.redirect('/onboarding?step=cilj&add=1');
  return c.redirect('/onboarding?step=platforme');
});

onboardingRoutes.post('/onboarding/iskustvo', async (c) => {
  const b = await c.req.parseBody({ all: true });
  const results = list(b.results).map((x) => x.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean).join('\n').slice(0, 3000);
  const d = await saveDraft(c.env.DB, { headline: str(b.headline, 120), location: str(b.location, 120), years: str(b.years, 4).replace(/[^\d]/g, ''), summary: str(b.summary, 1500), results, skills: str(b.skills, 1500) });
  if (obMissing(d, 'iskustvo').length) return c.redirect('/onboarding?step=iskustvo&err=1');
  return c.redirect('/onboarding?step=uslovi');
});

onboardingRoutes.post('/onboarding/uslovi', async (c) => {
  const b = await c.req.parseBody({ all: true });
  const d = await saveDraft(c.env.DB, {
    timezone: str(b.timezone, 80), languages: str(b.languages, 200), workAuth: str(b.workAuth, 200), contracts: list(b.contracts),
    salaryMin: str(b.salaryMin, 20).replace(/[^\d.,]/g, ''), salaryCur: str(b.salaryCur, 4), salaryPer: str(b.salaryPer, 6), notice: str(b.notice, 120), relocation: str(b.relocation, 120),
  });
  if (obMissing(d, 'uslovi').length) return c.redirect('/onboarding?step=uslovi&err=1');
  return c.redirect('/onboarding?step=cilj');
});

onboardingRoutes.post('/onboarding/platforme', async (c) => {
  const db = c.env.DB;
  const ids = list((await c.req.parseBody({ all: true })).p).map(Number).filter(Boolean);
  await db.prepare('UPDATE platforms SET in_search = 0').run();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    await db.prepare(`UPDATE platforms SET in_search = 1 WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).run();
  }
  return c.redirect('/onboarding?step=kraj');
});

onboardingRoutes.post('/onboarding/ai', async (c) => {
  await saveDraft(c.env.DB, { ai: str((await c.req.parseBody()).ai, 20) });
  return c.redirect('/onboarding?step=kraj');
});

onboardingRoutes.post('/onboarding/finish', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const d = await getDraft(db);
  if (obMissing(d, 'iskustvo').length) return c.redirect('/onboarding?step=iskustvo&err=1');
  if (obMissing(d, 'uslovi').length) return c.redirect('/onboarding?step=uslovi&err=1');
  await setSetting(db, 'profile', buildProfile(user.name, d));
  for (const [k, v] of Object.entries(buildCriteria(d))) await setSetting(db, k, v);
  await saveFacts(db, draftFacts(d));
  await setSetting(db, 'onboarding_done', new Date().toISOString());
  return c.redirect('/agent?welcome=1');
});

onboardingRoutes.get('/onboarding/ai-status', async (c) => c.json(await aiStatus(c.env.DB)));
