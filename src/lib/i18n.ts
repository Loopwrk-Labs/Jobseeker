// SR/EN toggle for the whole interface without hand-translating every string:
// HTML responses are post-processed when the js_lang cookie is "en". Serbian text
// nodes and a few attributes are looked up in the i18n table (D1); missing ones are
// translated once with Workers AI (free tier) and cached forever. A small manual
// dictionary pins the most visible labels. Anything not yet translated stays Serbian
// for that page view and is filled in the background.
import type { Context, Next } from 'hono';
import type { Env } from '../types';

const PINNED: Record<string, string> = {
  Danas: 'Today', Oglasi: 'Jobs', Intervjui: 'Interviews', 'Moji materijali': 'My materials', Podešavanja: 'Settings',
  'Za pregled': 'To review', 'Spremno za slanje': 'Ready to send', Poslato: 'Applied', Intervju: 'Interview', Ponuda: 'Offer', Odbijeno: 'Rejected',
  Prijava: 'Application', 'Follow-up': 'Follow-up', Zadatak: 'Task', Odbijenica: 'Rejection', 'Novi oglasi': 'New jobs',
  'Za tebe danas': 'For you today', 'Ova nedelja': 'This week', Pregledaj: 'Review', Otvori: 'Open', Izmeni: 'Edit', Sačuvaj: 'Save', Otkaži: 'Cancel', Obriši: 'Delete',
  'Sledeći korak': 'Next step', 'Detalji oglasa': 'Job details', Prepiska: 'Correspondence', 'Moje beleške': 'My notes', 'Tekst oglasa': 'Job description',
  'Da li vredi': 'Is it worth it', 'Uslovi rada': 'Working conditions', Plata: 'Salary', Ljudi: 'People', Istorija: 'History',
  'Dobro jutro': 'Good morning', 'Dobar dan': 'Good afternoon', 'Dobro veče': 'Good evening', Statistika: 'Statistics', Platforme: 'Platforms',
  'Preuzmi PDF': 'Download PDF', 'Grupe pretrage': 'Search groups', 'Učitaj mejlove': 'Load emails', 'Napravi prilagođen CV': 'Create tailored CV', Kopiraj: 'Copy',
};

const SR = /[čćšžđČĆŠŽĐ]|\b(je|i|na|za|se|da|od|po|u|sa|ili|nije|nema|još|sve|kad|samo|ovde|oglas\w*|posao|posla|prijav\w*|izmeni|sačuvaj|obriši|otkaži|pregled\w*|dodaj|nazad|nov[aieo]?|dana|nedelj\w*|mesec\w*|firma|firme|tvoj\w*|agent\w*|klikni|ako|koji|koja|koje|ovaj|ova|ovo|kao|pri|bez|već|treba|može|mogu|sledeć\w*)\b/i;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const wanted = (s: string) => s.length > 1 && s.length <= 320 && SR.test(s) && !/^[\d\s.,:;%€$+\-–—/()#@]+$/.test(s);

// Regions we never translate: scripts, styles, form values, verbatim emails, code,
// and pages written in English on purpose (wrapped in <!--noi18n--> … <!--/noi18n-->).
const SKIP = /<!--noi18n-->[\s\S]*?<!--\/noi18n-->|<(script|style|textarea|code|pre)\b[\s\S]*?<\/\1>|<div class="mr-body[\s\S]*?<\/div>|<div class="dc-text"[\s\S]*?<\/div>/gi;
const TEXT = />([^<>]+)</g;
const ATTR = /\b(placeholder|title|aria-label|data-confirm|data-busy)="([^"]+)"/g;

async function aiTranslate(env: Env, items: string[]): Promise<Record<string, string>> {
  if (!env.AI || !items.length) return {};
  const out: Record<string, string> = {};
  for (let i = 0; i < items.length; i += 40) {
    const batch = items.slice(i, i + 40);
    try {
      const r = (await env.AI.run('@cf/meta/llama-3.1-8b-instruct' as any, {
        messages: [
          { role: 'system', content: 'You translate UI strings of a job-search web app from Serbian (Latin script) to concise natural English. Keep numbers, names, emoji, arrows (→ ↗), punctuation and placeholders exactly. Reply ONLY with a JSON array of strings, same order and length as the input.' },
          { role: 'user', content: JSON.stringify(batch) },
        ],
        max_tokens: 2500,
      } as any)) as { response?: string };
      const arr = JSON.parse((r.response ?? '').match(/\[[\s\S]*\]/)?.[0] ?? '[]');
      if (Array.isArray(arr) && arr.length === batch.length) batch.forEach((s, k) => typeof arr[k] === 'string' && arr[k].trim() && (out[s] = arr[k].trim()));
    } catch {
      /* leave untranslated; retried on a later view */
    }
  }
  return out;
}

async function lookup(db: D1Database, keys: string[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (let i = 0; i < keys.length; i += 90) {
    const chunk = keys.slice(i, i + 90);
    const { results } = await db.prepare(`SELECT sr, en FROM i18n WHERE sr IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all<{ sr: string; en: string }>();
    for (const r of results ?? []) out[r.sr] = r.en;
  }
  return out;
}

async function store(db: D1Database, map: Record<string, string>) {
  const rows = Object.entries(map);
  if (!rows.length) return;
  await db.batch(rows.map(([sr, en]) => db.prepare('INSERT OR REPLACE INTO i18n (sr, en) VALUES (?, ?)').bind(sr, en)));
}

// Serbian mode: English jargon in the interface → Serbian (job titles and emails untouched).
const SR_EXACT: Record<string, string> = { Pipeline: 'Tok prijava', Screening: 'Prvi razgovor', Remote: 'Na daljinu', 'Fit (1–10)': 'Ocena (1–10)', Fit: 'Ocena' };
const SR_WORDS: [RegExp, string][] = [
  [/\bFollow-up-a\b/g, 'Podsetnika'], [/\bfollow-up-a\b/g, 'podsetnika'], [/\bFollow-upi\b/g, 'Podsetnici'], [/\bfollow-upi\b/g, 'podsetnici'],
  [/\bfollow-upe\b/g, 'podsetnike'], [/\bFollow-up\b/g, 'Podsetnik'], [/\bfollow-up\b/g, 'podsetnik'],
  [/\bdraftova\b/g, 'nacrta'], [/\bdraftovi\b/g, 'nacrti'], [/\bdrafta\b/g, 'nacrta'], [/\bDraft\b/g, 'Nacrt'], [/\bdraft\b/g, 'nacrt'],
  [/\bBrief\b/g, 'Priprema'], [/\bbrief\b/g, 'pripremu'], [/\bFit (\d)/g, 'Ocena $1'],
];
function srFix(html: string): string {
  const kept: string[] = [];
  html = html.replace(SKIP, (m) => `\u0000${kept.push(m) - 1}\u0000`);
  const fix = (raw: string) => {
    const t = norm(decode(raw));
    if (SR_EXACT[t]) return raw.replace(raw.trim(), encode(SR_EXACT[t]));
    let out = raw;
    for (const [re, to] of SR_WORDS) out = out.replace(re, to);
    return out;
  };
  html = html.replace(TEXT, (_m, t: string) => `>${fix(t)}<`);
  html = html.replace(ATTR, (_m, a: string, v: string) => `${a}="${fix(v)}"`);
  return html.replace(/\u0000(\d+)\u0000/g, (_m, i) => kept[Number(i)]);
}

export const langOf = (cookie: string | undefined) => (/(?:^|;\s*)js_lang=en\b/.test(cookie ?? '') ? 'en' : 'sr');

export async function i18n(c: Context<{ Bindings: Env }>, next: Next) {
  await next();
  const ct = c.res.headers.get('content-type') ?? '';
  if (!ct.includes('text/html')) return;
  if (langOf(c.req.header('cookie')) !== 'en') {
    const fixed = srFix(await c.res.text());
    const h = new Headers(c.res.headers);
    h.delete('content-length');
    c.res = new Response(fixed, { status: c.res.status, headers: h });
    return;
  }
  let html = await c.res.text();

  // Protect skipped regions with placeholders.
  const kept: string[] = [];
  html = html.replace(SKIP, (m) => `\u0000${kept.push(m) - 1}\u0000`);

  const found = new Set<string>();
  html.replace(TEXT, (_m, t: string) => { const s = norm(decode(t)); if (wanted(s)) found.add(s); return _m; });
  html.replace(ATTR, (_m, _a, v: string) => { const s = norm(decode(v)); if (wanted(s)) found.add(s); return _m; });
  const keys = [...found].filter((k) => !PINNED[k]);
  const dict: Record<string, string> = { ...(keys.length ? await lookup(c.env.DB, keys) : {}), ...PINNED };
  const missing = keys.filter((k) => !dict[k]);
  if (missing.length) {
    // Translate everything missing now (parallel batches), so the page is fully English on first view.
    const chunks: string[][] = [];
    for (let i = 0; i < missing.length; i += 40) chunks.push(missing.slice(i, i + 40));
    const work = Promise.all(chunks.map((ch) => aiTranslate(c.env, ch))).then((rs) => Object.assign({}, ...rs) as Record<string, string>);
    const got = await Promise.race([work, new Promise<Record<string, string>>((r) => setTimeout(() => r({}), 20000))]);
    Object.assign(dict, got);
    const bg = (async () => {
      const all = Object.keys(got).length ? got : await work;
      await store(c.env.DB, all);
    })();
    try { c.executionCtx.waitUntil(bg); } catch { await bg; }
  }

  const tr = (raw: string) => {
    const s = norm(decode(raw));
    const en = dict[s];
    if (!en) return raw;
    const lead = raw.match(/^\s*/)![0], trail = raw.match(/\s*$/)![0];
    return lead + encode(en) + trail;
  };
  html = html.replace(TEXT, (_m, t: string) => `>${tr(t)}<`);
  html = html.replace(ATTR, (_m, a: string, v: string) => `${a}="${tr(v)}"`);
  html = html.replace(/\u0000(\d+)\u0000/g, (_m, i) => kept[Number(i)]);
  html = html.replace('<html lang="sr"', '<html lang="en"');

  const headers = new Headers(c.res.headers);
  headers.delete('content-length');
  c.res = new Response(html, { status: c.res.status, headers });
}
