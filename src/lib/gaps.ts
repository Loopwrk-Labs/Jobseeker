// ATS faza 1+3 (14.12.2026): analiza oglasa (agent je pravi kroz analyze_job, jednom po oglasu)
// i izveštaj o rupama (računa ga kod, bez AI-a). Zamenjuje jedan ATS procenat sa:
// „Obavezno 7/9“, šta fali (nemaš / imaš, ali ne piše u CV-u) i knockout uslove prema profilu.
import { norm, termHit } from './ats';
import { cleanModes, modesLabel } from './workmode';

export const REQ_KINDS = ['skill', 'tool', 'experience', 'domain', 'cert', 'language', 'other'] as const;
export type ReqKind = (typeof REQ_KINDS)[number];

export interface Req {
  text: string;        // zahtev kratko, na jeziku oglasa
  kind: ReqKind;
  terms: string[];     // 1–6 izraza kako bi stajali u CV-u (za poklapanje)
  quote?: string;      // citat iz oglasa
}

export interface Knockout {
  location?: string | null;     // npr. „EU/EEA only“, „Worldwide“, „US“
  timezone?: string | null;     // npr. „CET ±2“, „US Eastern overlap 4h“
  work_permit?: string | null;  // npr. „Right to work in the UK“
  languages?: string[];         // npr. ["English", "German"]
  salary?: { min?: number | null; max?: number | null; currency?: string | null; period?: string | null } | null;
  contract?: string | null;     // npr. „Full-time employee“, „B2B contractor“
  other?: string | null;        // ostali uslovi koji izbacuju (security clearance, putovanja…)
}

export interface JobAnalysis {
  must: Req[];
  nice: Req[];
  years_min?: number | null;
  title?: string | null;   // naslov uloge kako ga oglas zove
  level?: string | null;   // npr. „Senior“, „Head“, „Mid“
  knockout: Knockout;
  posted_at?: string | null; // YYYY-MM-DD ako oglas navodi
}

/** Uslovi iz profila (strukturisana polja na stranici Profil), za knockout proveru i pakete prijave. */
export interface ProfileFacts {
  location?: string | null;     // država (i grad)
  timezone?: string | null;     // npr. CET (UTC+1)
  work_auth?: string | null;    // državljanstvo / radne dozvole
  languages?: string | null;    // npr. „English C2, Serbian native“
  salary_min?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null; // year | month | hour
  contract?: string | null;     // npr. „B2B contractor, full-time employee“
  notice?: string | null;       // otkazni rok / kada može da počne
  years?: number | null;        // godine iskustva
  relocation?: string | null;   // npr. „Ne“
  work_modes?: string[];        // način rada koji prihvata (lib/workmode.ts); prazno = samo remote
}

export const FACT_FIELDS: { key: keyof ProfileFacts; label: string; hint: string; type?: 'number'; required?: boolean }[] = [
  { key: 'location', label: 'Država i grad', hint: 'Gde živiš i radiš. Oglasi „samo EU“ ili „samo US“ se proveravaju prema ovome.', required: true },
  { key: 'timezone', label: 'Vremenska zona', hint: 'Npr. CET (UTC+1). Mnogi oglasi traže preklapanje sa njihovom zonom.', required: true },
  { key: 'work_auth', label: 'Državljanstvo i radne dozvole', hint: 'Npr. „Državljanin Srbije, bez EU radne dozvole“. Česta knockout pitanja.', required: true },
  { key: 'languages', label: 'Jezici i nivo', hint: 'Npr. „English C2, Serbian native, German B1“.', required: true },
  { key: 'years', label: 'Godine iskustva', hint: 'Ukupno u struci. Oglasi često traže minimum.', type: 'number', required: true },
  { key: 'salary_min', label: 'Minimalna plata', hint: 'Ispod ovoga ne želiš. Koristi se za proveru i za odgovor na pitanje o očekivanoj plati.', type: 'number', required: true },
  { key: 'salary_currency', label: 'Valuta', hint: 'EUR, USD, GBP…' },
  { key: 'salary_period', label: 'Period plate', hint: 'year (godišnje), month (mesečno) ili hour (po satu).' },
  { key: 'contract', label: 'Tip ugovora', hint: 'Npr. „B2B contractor ili full-time employee“.', required: true },
  { key: 'notice', label: 'Otkazni rok / početak', hint: 'Npr. „Odmah“ ili „30 dana“.' },
  { key: 'relocation', label: 'Selidba', hint: 'Npr. „Ne, samo remote“.' },
];

const clip = (v: unknown, max: number): string | null => {
  const s = v == null ? '' : String(v).trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, max) : null;
};
const numOrNull = (v: unknown): number | null => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

function cleanReq(r: unknown, i: number, list: string): Req | string {
  if (!r || typeof r !== 'object') return `${list}[${i}] mora biti objekat {text, kind, terms}.`;
  const o = r as Record<string, unknown>;
  const text = clip(o.text, 200);
  if (!text) return `${list}[${i}]: fali text.`;
  const kind = String(o.kind ?? 'other') as ReqKind;
  if (!REQ_KINDS.includes(kind)) return `${list}[${i}]: kind mora biti jedno od ${REQ_KINDS.join(', ')}.`;
  const terms = (Array.isArray(o.terms) ? o.terms : []).map((t) => clip(t, 60)).filter((t): t is string => !!t).slice(0, 6);
  if (!terms.length) return `${list}[${i}] („${text}“): terms mora imati 1–6 izraza kako bi stajali u CV-u.`;
  const quote = clip(o.quote, 300);
  return { text, kind, terms, ...(quote ? { quote } : {}) };
}

/** Proverava i čisti analizu koju je poslao agent. Vraća grešku (string) ako struktura ne valja. */
export function validateAnalysis(raw: unknown): JobAnalysis | string {
  if (!raw || typeof raw !== 'object') return 'Analiza mora biti objekat.';
  const o = raw as Record<string, unknown>;
  const must: Req[] = [];
  const nice: Req[] = [];
  for (const [name, arr, out, max] of [['must', o.must, must, 15], ['nice', o.nice, nice, 15]] as const) {
    if (arr != null && !Array.isArray(arr)) return `${name} mora biti niz.`;
    for (const [i, r] of (arr ?? []).slice(0, max).entries()) {
      const c = cleanReq(r, i, name);
      if (typeof c === 'string') return c;
      out.push(c);
    }
  }
  if (!must.length) return 'must mora imati bar jedan obavezan zahtev (ono bez čega oglas ne prolazi).';
  const k = (o.knockout && typeof o.knockout === 'object' ? o.knockout : {}) as Record<string, unknown>;
  const sal = k.salary && typeof k.salary === 'object' ? (k.salary as Record<string, unknown>) : null;
  const knockout: Knockout = {
    location: clip(k.location, 200),
    timezone: clip(k.timezone, 200),
    work_permit: clip(k.work_permit, 200),
    languages: (Array.isArray(k.languages) ? k.languages : []).map((x) => clip(x, 40)).filter((x): x is string => !!x).slice(0, 6),
    salary: sal && (numOrNull(sal.min) != null || numOrNull(sal.max) != null)
      ? { min: numOrNull(sal.min), max: numOrNull(sal.max), currency: clip(sal.currency, 8)?.toUpperCase() ?? null, period: clip(sal.period, 10) }
      : null,
    contract: clip(k.contract, 200),
    other: clip(k.other, 300),
  };
  const years = numOrNull(o.years_min);
  if (years != null && (years < 0 || years > 40)) return 'years_min mora biti između 0 i 40.';
  const posted = clip(o.posted_at, 10);
  if (posted && !/^\d{4}-\d{2}-\d{2}$/.test(posted)) return 'posted_at mora biti YYYY-MM-DD.';
  return { must, nice, years_min: years, title: clip(o.title, 200), level: clip(o.level, 40), knockout, posted_at: posted };
}

export function parseFacts(raw: string | null | undefined): ProfileFacts {
  if (!raw) return {};
  try {
    const o = JSON.parse(raw);
    return o && typeof o === 'object' ? (o as ProfileFacts) : {};
  } catch {
    return {};
  }
}

/** Čisti uslove iz forme (sve tekst, brojevi kao brojevi). */
export function cleanFacts(input: Record<string, unknown>): ProfileFacts {
  const out: ProfileFacts = {};
  const modes = cleanModes(input.work_modes);
  if (modes.length) out.work_modes = modes;
  for (const f of FACT_FIELDS) {
    const v = input[f.key];
    if (f.type === 'number') {
      const n = numOrNull(typeof v === 'string' ? v.replace(/[\s,.](?=\d{3}\b)/g, '') : v);
      if (n != null && n >= 0) (out as Record<string, unknown>)[f.key] = n;
    } else {
      const s = clip(v, 200);
      if (s) (out as Record<string, unknown>)[f.key] = f.key === 'salary_currency' ? s.toUpperCase() : s;
    }
  }
  return out;
}

/** Uslovi iz profila kao tekst, za read_rules (agent ih koristi u paketima prijave). */
export function factsMarkdown(f: ProfileFacts): string {
  const rows = [`- Način rada koji prihvatam: ${modesLabel(f.work_modes)}`, ...FACT_FIELDS.filter((x) => f[x.key] != null && f[x.key] !== '').map((x) => `- ${x.label}: ${f[x.key]}`)];
  return rows.length ? `## Uslovi (knockout odgovori)\n${rows.join('\n')}` : '';
}

export const missingFacts = (f: ProfileFacts) => FACT_FIELDS.filter((x) => x.required && (f[x.key] == null || f[x.key] === ''));

// ---------------------------------------------------------------- izveštaj

export type ReqState = 'cv' | 'profile' | 'none';
export type KoState = 'ok' | 'risk' | 'unknown';
export interface KoRow { key: string; label: string; need: string; have: string | null; state: KoState; note?: string }
export interface GapReport {
  must: { req: Req; state: ReqState }[];
  nice: { req: Req; state: ReqState }[];
  mustHave: number;   // obavezni koje pokriva CV
  mustTotal: number;
  inProfile: number;  // obavezni koji su u profilu, ali ne u CV-u
  knockout: KoRow[];
  koState: KoState | 'none';
  fresh: boolean;
}

const COUNTRY_REGIONS: Record<string, string[]> = {
  serbia: ['serbia', 'srbija', 'europe', 'emea', 'cet', 'cee', 'balkans', 'eastern europe', 'central europe', 'southeast europe', 'south east europe', 'non-eu', 'outside the eu'],
};
const OPEN_WORLD = /\b(worldwide|anywhere|global(ly)?|any country|all countries|remote first|fully distributed)\b/i;
const EU_ONLY = /\b(eu|eea|european union|schengen)\b/i;
const OTHER_REGIONS = /\b(us|usa|united states|u\.s\.|canada|uk|united kingdom|latam|latin america|apac|asia|india|australia|north america|americas|germany|france|spain|portugal|netherlands|poland|ireland)\b/i;
const EU_MEMBERS = /\b(austria|belgium|bulgaria|croatia|cyprus|czech|denmark|estonia|finland|france|germany|greece|hungary|ireland|italy|latvia|lithuania|luxembourg|malta|netherlands|poland|portugal|romania|slovakia|slovenia|spain|sweden)\b/i;

function regionsOf(location: string): string[] {
  const l = location.toLowerCase();
  for (const [country, regs] of Object.entries(COUNTRY_REGIONS)) if (l.includes(country) || regs.slice(0, 2).some((r) => l.includes(r))) return regs;
  return [l.split(/[,(]/)[0].trim()];
}

function checkLocation(need: string, have: string | null | undefined): KoState {
  if (OPEN_WORLD.test(need)) return 'ok';
  if (!have) return 'unknown';
  const regs = regionsOf(have);
  const n = need.toLowerCase();
  if (regs.some((r) => r.length > 2 && n.includes(r))) return 'ok';
  const inEu = EU_MEMBERS.test(have);
  if (EU_ONLY.test(need)) return inEu ? 'ok' : 'risk';
  if (OTHER_REGIONS.test(need)) return 'risk';
  return 'unknown';
}

function checkTimezone(need: string, have: string | null | undefined): KoState {
  if (!have) return 'unknown';
  const n = need.toLowerCase();
  const h = have.toLowerCase();
  const europe = /\b(cet|cest|gmt|utc|bst|eet|wet|europe|emea|european)\b/;
  const americas = /\b(est|edt|pst|pdt|cst|cdt|mst|et|pt|us|eastern|pacific|central time|americas|north america)\b/;
  const iAmEurope = europe.test(h) || /\+0?[0-3]\b/.test(h);
  if (europe.test(n) && iAmEurope) return 'ok';
  if (americas.test(n) && iAmEurope && !/overlap|partial|some/.test(n)) return 'risk';
  if (americas.test(n) && iAmEurope) return 'unknown';
  return 'unknown';
}

const LANG_ALIASES: Record<string, string[]> = {
  english: ['english', 'engleski'], german: ['german', 'deutsch', 'nemački', 'nemacki'], serbian: ['serbian', 'srpski'], french: ['french', 'francuski'],
  spanish: ['spanish', 'španski', 'spanski'], italian: ['italian', 'italijanski'], russian: ['russian', 'ruski'], dutch: ['dutch', 'holandski'],
  portuguese: ['portuguese', 'portugalski'], polish: ['polish', 'poljski'], croatian: ['croatian', 'hrvatski'],
};
function langKnown(lang: string, have: string): boolean {
  const l = lang.toLowerCase().trim();
  const al = Object.values(LANG_ALIASES).find((a) => a.some((x) => l.includes(x))) ?? [l.split(/\s/)[0]];
  const h = have.toLowerCase();
  return al.some((x) => h.includes(x));
}

const CONTRACT_KINDS: [string, RegExp][] = [
  ['employee', /\b(employee|employment|permanent|payroll|w-?2|full[- ]time employee|zaposlen)/i],
  ['contractor', /\b(contract(or)?|b2b|freelance|independent|1099|self[- ]employed|eor|ugovor o delu|preduzetni)/i],
];
function contractKinds(s: string): Set<string> {
  return new Set(CONTRACT_KINDS.filter(([, rx]) => rx.test(s)).map(([k]) => k));
}

const PERMIT_HARD = /\b(us citizen|u\.s\. citizen|green card|security clearance|right to work in the (uk|us|eu)|eu citizen|eu work permit|work authori[sz]ation in the (us|uk|eu))\b/i;

export function evalKnockout(a: JobAnalysis, f: ProfileFacts): KoRow[] {
  const k = a.knockout ?? {};
  const rows: KoRow[] = [];
  if (k.location) rows.push({ key: 'location', label: 'Lokacija', need: k.location, have: f.location ?? null, state: checkLocation(k.location, f.location) });
  if (k.timezone) rows.push({ key: 'timezone', label: 'Vremenska zona', need: k.timezone, have: f.timezone ?? null, state: checkTimezone(k.timezone, f.timezone) });
  if (k.work_permit) {
    const have = f.work_auth ?? null;
    const m = k.work_permit.match(PERMIT_HARD);
    const state: KoState = !have ? 'unknown' : m && !have.toLowerCase().includes(m[0].toLowerCase()) ? 'risk' : 'unknown';
    rows.push({ key: 'work_permit', label: 'Radna dozvola', need: k.work_permit, have, state });
  }
  if (k.languages?.length) {
    const have = f.languages ?? null;
    const missing = have ? k.languages.filter((l) => !langKnown(l, have)) : [];
    rows.push({ key: 'languages', label: 'Jezik', need: k.languages.join(', '), have, state: !have ? 'unknown' : missing.length ? 'risk' : 'ok', note: missing.length ? `Fali: ${missing.join(', ')}` : undefined });
  }
  if (k.salary && (k.salary.max != null || k.salary.min != null)) {
    const s = k.salary;
    const need = `${s.min != null ? s.min : ''}${s.max != null ? `–${s.max}` : '+'} ${s.currency ?? ''}${s.period ? ` / ${s.period}` : ''}`.trim();
    const have = f.salary_min != null ? `min ${f.salary_min} ${f.salary_currency ?? ''}${f.salary_period ? ` / ${f.salary_period}` : ''}`.trim() : null;
    let state: KoState = 'unknown';
    let note: string | undefined;
    const top = s.max ?? s.min;
    if (f.salary_min != null && top != null && s.currency && f.salary_currency && s.currency.toUpperCase() === f.salary_currency.toUpperCase() && (s.period ?? 'year') === (f.salary_period ?? 'year')) {
      state = top < f.salary_min ? 'risk' : 'ok';
    } else if (f.salary_min != null) note = 'Različita valuta ili period: proveri ručno.';
    rows.push({ key: 'salary', label: 'Plata', need, have, state, note });
  }
  if (k.contract) {
    const have = f.contract ?? null;
    const nk = contractKinds(k.contract);
    const hk = have ? contractKinds(have) : new Set<string>();
    const state: KoState = !have || !nk.size || !hk.size ? 'unknown' : [...nk].some((x) => hk.has(x)) ? 'ok' : 'risk';
    rows.push({ key: 'contract', label: 'Tip ugovora', need: k.contract, have, state });
  }
  if (a.years_min != null && a.years_min > 0) {
    rows.push({ key: 'years', label: 'Godine iskustva', need: `${a.years_min}+`, have: f.years != null ? String(f.years) : null, state: f.years == null ? 'unknown' : f.years >= a.years_min ? 'ok' : 'risk' });
  }
  if (k.other) rows.push({ key: 'other', label: 'Ostalo', need: k.other, have: null, state: 'unknown', note: 'Proveri sam.' });
  return rows;
}

export function gapReport(a: JobAnalysis, cvText: string | null, profileText: string | null, facts: ProfileFacts, foundAt?: string | null, now = Date.now()): GapReport {
  const cv = norm(cvText ?? '');
  const prof = norm(profileText ?? '');
  const state = (r: Req): ReqState => (r.terms.some((t) => termHit(cv, t)) ? 'cv' : r.terms.some((t) => termHit(prof, t)) ? 'profile' : 'none');
  const must = a.must.map((req) => ({ req, state: state(req) }));
  const nice = a.nice.map((req) => ({ req, state: state(req) }));
  const knockout = evalKnockout(a, facts);
  const koState: GapReport['koState'] = !knockout.length ? 'none' : knockout.some((r) => r.state === 'risk') ? 'risk' : knockout.some((r) => r.state === 'unknown') ? 'unknown' : 'ok';
  const posted = a.posted_at ?? foundAt?.slice(0, 10) ?? null;
  const fresh = !!posted && now - Date.parse(posted + 'T12:00:00Z') <= 3 * 86400e3;
  return {
    must, nice, knockout, koState, fresh,
    mustHave: must.filter((m) => m.state === 'cv').length,
    mustTotal: must.length,
    inProfile: must.filter((m) => m.state === 'profile').length,
  };
}

export const gapTone = (have: number, total: number): 'good' | 'warn' | 'bad' => (total === 0 ? 'warn' : have / total >= 0.8 ? 'good' : have / total >= 0.5 ? 'warn' : 'bad');
