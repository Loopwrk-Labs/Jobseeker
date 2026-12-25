// Talk track (25.12.2026): sve za razgovor na jednoj strani i SAMO u buletima (Alex: „kad vidim mnogo teksta, zabagujem“).
// Čuva se kao Markdown u app_settings 'talk_track'; upisuje ga korisnikov AI (update_profile, section talk_track) ili korisnik.
//   ## Uvod              - bulet
//   ## Karijera          ### Pozicija | Firma | Od – Do   pa buleti
//   ## Brojke            - 50% | šta znači
//   ## Priča <id>        - S: … / - T: … / - A: … / - R: …   (id iz tabele stories)
// Deo koji još nije napisan računa se iz profila, CV-a i priča, pa strana nikad nije prazna.
import { parseProfile, resultItems } from './profileDoc';

export type StarKey = 's' | 't' | 'a' | 'r';
export type StarBullets = Record<StarKey, string[]>;
export interface TalkRole { title: string; company: string; period: string; wins: string[] }
export interface TalkNumber { n: string; l: string }
export interface TalkDoc { intro: string[]; roles: TalkRole[]; numbers: TalkNumber[]; stories: Map<number, StarBullets> }
export interface StoryText { id: number; title: string; tags: string | null; situation: string | null; task: string | null; action: string | null; result: string | null }

const bullet = (l: string) => /^\s*[-*•]\s+(.+)$/.exec(l)?.[1].trim() ?? null;
const plain = (x: string) => x.replace(/\*\*|`/g, '').replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();

function sections(md: string): { h: string; lines: string[] }[] {
  const out: { h: string; lines: string[] }[] = [];
  for (const l of (md ?? '').replace(/\r/g, '').split('\n')) {
    const h = /^##\s+(.+)$/.exec(l);
    if (h) out.push({ h: h[1].trim(), lines: [] });
    else out[out.length - 1]?.lines.push(l);
  }
  return out;
}

export function parseTalk(md: string): TalkDoc {
  const d: TalkDoc = { intro: [], roles: [], numbers: [], stories: new Map() };
  for (const { h, lines } of sections(md)) {
    const story = /^pri[cč]a\s+#?(\d+)/i.exec(h);
    if (story) {
      const st: StarBullets = { s: [], t: [], a: [], r: [] };
      for (const l of lines) {
        const m = /^([STAR])\s*[:–-]\s*(.+)$/i.exec(bullet(l) ?? '');
        if (m) st[m[1].toLowerCase() as StarKey].push(plain(m[2]));
      }
      if (st.s.length + st.t.length + st.a.length + st.r.length) d.stories.set(Number(story[1]), st);
    } else if (/^uvod/i.test(h)) d.intro = lines.map(bullet).filter((x): x is string => !!x).map(plain);
    else if (/^brojke/i.test(h)) {
      for (const l of lines) {
        const [n, ...rest] = (bullet(l) ?? '').split('|').map((x) => plain(x));
        if (n && rest.join(' ').trim()) d.numbers.push({ n: n.slice(0, 12), l: rest.join(' ').trim() });
      }
    } else if (/^karijera/i.test(h)) {
      for (const l of lines) {
        const r = /^###\s+(.+)$/.exec(l);
        if (r) { const [title, company = '', period = ''] = r[1].split('|').map((x) => x.trim()); d.roles.push({ title, company, period, wins: [] }); }
        else { const b = bullet(l); if (b && d.roles.length) d.roles[d.roles.length - 1].wins.push(plain(b)); }
      }
    }
  }
  return d;
}

/** Zamenjuje jedan deo („Uvod“, „Karijera“, „Brojke“, „Priča 3“), ostale ne dira. */
export function setTalkSection(md: string, title: string, body: string): string {
  const same = (h: string) => h.toLowerCase().replace(/č/g, 'c') === title.toLowerCase().replace(/č/g, 'c');
  const secs = sections(md);
  const lines = body.replace(/\r/g, '').trim().split('\n').filter((l) => !/^##\s/.test(l));
  const hit = secs.find((s) => same(s.h));
  if (hit) hit.lines = lines; else secs.push({ h: title, lines });
  return secs.map((s) => `## ${s.h}\n${s.lines.join('\n').trim()}`).join('\n\n') + '\n';
}
export const TALK_PART = /^(uvod|karijera|brojke|pri[cč]a\s+#?\d+)$/i;

// ------------------------------------------------------------------ dok AI ne napiše bulete

/** Prva misao rečenice, najviše n reči. */
export function shorten(text: string, n = 12): string {
  const t = plain(text).replace(/[.;]+$/, '');
  const w = t.split(' ');
  if (w.length <= n) return t;
  const cut = w.slice(0, n).join(' ');
  const comma = cut.lastIndexOf(',');
  return (comma > cut.length * 0.45 ? cut.slice(0, comma) : cut).replace(/\s+(and|or|the|a|an|of|to|in|for|with|by|i|u|na|za|sa|od|do)$/i, '') + '…';
}
const sentences = (t: string | null) => (plain(t ?? '').match(/(?:\[[^\]]*\]|[^.!?])+[.!?]*/g) ?? []).map((x) => x.trim()).filter((x) => x.length > 3);
const starFallback = (s: StoryText): StarBullets => ({
  s: sentences(s.situation).slice(0, 2).map((x) => shorten(x)), t: sentences(s.task).slice(0, 1).map((x) => shorten(x)),
  a: sentences(s.action).slice(0, 4).map((x) => shorten(x)), r: sentences(s.result).slice(0, 2).map((x) => shorten(x)),
});

const YEAR = /\b(19|20)\d\d\b/;
const RANGE = /((?:\p{L}{3,10}\.?\s+)?(?:19|20)\d\d\.?\s*[–—-]\s*(?:(?:\p{L}{3,10}\.?\s+)?(?:19|20)\d\d|present|current|now|danas|sada|trenutno))\.?\s*$/iu;
/** Pozicije iz CV-a (Markdown): naslov, firma, period i najviše 3 najjača buleta (prvo oni sa brojem). */
export function rolesFromCv(md: string): TalkRole[] {
  const out: TalkRole[] = [];
  let inWork = false, company = '', cur: TalkRole | null = null;
  for (const l of (md ?? '').replace(/\r/g, '').split('\n')) {
    const h = /^##\s+(.+)$/.exec(l);
    if (h) { inWork = /experience|employment|iskustvo/i.test(h[1]); cur = null; company = ''; continue; }
    if (!inWork) continue;
    const b = bullet(l);
    if (b) { cur?.wins.push(plain(b)); continue; }
    const head = /^###\s+(.+)$/.exec(l)?.[1] ?? /^\*\*(.+)\*\*\s*$/.exec(l.trim())?.[1];
    if (!head) continue;
    const t = plain(head), period = RANGE.exec(t)?.[1]?.replace(/\s*[–—-]\s*/, ' – ') ?? '';
    if (/personal project|li[cč]ni projekat/i.test(t)) { cur = null; continue; }
    const rest = (period ? t.slice(0, t.search(RANGE)) : t).replace(/[\s,·|–—-]+$/, '');
    if (/^\*\*/.test(l.trim()) && period && !/^###/.test(l) && rest.split(/\s+—\s+|\s*·\s*|\s*\|\s*|,\s+/).length === 1) { company = rest; cur = null; continue; } // „**Firma · 2017 – 2026**“ iznad pozicija
    if (!period && !YEAR.test(t)) continue;
    const seg = rest.split(/\s+—\s+|\s*\|\s*|\s+·\s+/);
    const [title, own] = seg.length > 1 ? [seg[0], seg.slice(1).join(', ')] : company ? [rest, ''] : [rest.split(/,\s+/)[0], rest.split(/,\s+/).slice(1).join(', ')];
    cur = { title, company: own || company, period, wins: [] };
    out.push(cur);
  }
  for (const r of out) {
    const num = r.wins.filter((x) => /\d/.test(x)), other = r.wins.filter((x) => !/\d/.test(x));
    r.wins = [...num, ...other].slice(0, 3).map((x) => shorten(x, 14));
  }
  return out;
}
export const bigNumber = (t: string): string | null => /(?:more than|over|više od|preko)\s+(\d[\d.,]*)(?!\s?%)/i.exec(t)?.[1].concat('+') ?? /(\d+\s?(?:→|to|do)\s?\d+\+?)/.exec(t)?.[1].replace(/\s?(?:to|do)\s?/, ' → ') ?? /(\d[\d.,]*\s?%|\d[\d.,]*\+|\b\d{2,}[\d.,]*\b)/.exec(t.replace(/\b(19|20)\d\d\b/g, ''))?.[1] ?? null;

export interface TalkView extends Omit<TalkDoc, 'stories'> { stories: { id: number; title: string; b: StarBullets; big: string | null; gaps: number; own: boolean }[]; written: boolean }
/** Šta se prikazuje: napisani buleti, a gde ih nema, skraćeno iz profila, CV-a i priča. */
export function talkView(md: string, profile: string, cv: string, stories: StoryText[]): TalkView {
  const d = parseTalk(md), p = parseProfile(profile ?? '');
  const results = resultItems(p.fixed.results.body).map(plain);
  const roles = d.roles.length ? d.roles : rolesFromCv(cv).length ? rolesFromCv(cv) : rolesFromCv(profile);
  return {
    intro: d.intro.length ? d.intro : sentences(p.fixed.summary.body).slice(0, 4).map((x) => shorten(x, 14)),
    roles,
    numbers: d.numbers.length ? d.numbers : results.map((r) => ({ n: bigNumber(r) ?? '', l: shorten(r, 11) })).filter((x) => x.n).slice(0, 5),
    stories: stories.map((s) => {
      const own = d.stories.get(s.id), b = own ?? starFallback(s);
      const all = [...b.s, ...b.t, ...b.a, ...b.r].join(' ');
      return { id: s.id, title: s.title, b, big: bigNumber(b.r.join(' ').replace(/\[[^\]]*\]/g, '')), gaps: (all.match(/\[[^\]]{3,}\]/g) ?? []).length, own: !!own };
    }),
    written: d.intro.length > 0 || d.roles.length > 0 || d.stories.size > 0,
  };
}

/** Sve što AI treba da napiše ili dopuni talk track, u jednom pozivu (read_rules, keys ["talk_track"]). */
export function talkForAgent(md: string, profile: string, cv: string, stories: StoryText[]): string {
  return [
    `PRAVILA: Talk track korisnik čita TOKOM razgovora za posao. Piši na engleskom, samo bulete, nikad rečenice u pasusu. Jedan bulet = jedna misao, najviše 8 reči, glagol na početku. Uvod 3–4 buleta. Karijera: za svaku poziciju „### Naziv | Firma | Od – Do“ i najviše 3 najjača rezultata. Brojke: „- 50% | šta znači“, najviše 5. Priča: najviše 2 S, 1 T, 3 A, 2 R; bar jedan R sa brojem.
Ništa ne izmišljaj: samo ono što piše u profilu, CV-u i pričama ispod, brojevi tačno kako su napisani. Gde fali podatak stavi [zagradu], npr. „[broj lokacija]“. Poverljiva imena klijenata zameni opisom.
UPIS: update_profile sa section "talk_track", title = deo („Uvod“, „Karijera“, „Brojke“ ili „Priča <id>“) i content = buleti tog dela. Jedan poziv po delu. Buleti priče počinju sa „S: “, „T: “, „A: “ ili „R: “.`,
    `===== Sada upisano =====\n${md.trim() || '(prazno)'}`,
    `===== Profil =====\n${profile.trim() || '(prazno)'}`,
    `===== Iskustvo iz CV-a =====\n${/##\s+[^\n]*(experience|iskustvo)[\s\S]*/i.exec(cv ?? '')?.[0].slice(0, 7000) ?? '(nema)'}`,
    ...stories.map((s) => `===== Priča ${s.id}: ${s.title} =====\nS: ${s.situation ?? ''}\nT: ${s.task ?? ''}\nA: ${s.action ?? ''}\nR: ${s.result ?? ''}`),
  ].join('\n\n');
}

export async function loadTalk(db: D1Database): Promise<{ md: string; at: string | null; profile: string; cv: string; stories: StoryText[] }> {
  const [set, cv, st] = await Promise.all([
    db.prepare("SELECT key, value, updated_at FROM app_settings WHERE key IN ('talk_track', 'profile')").all<{ key: string; value: string; updated_at: string }>(),
    db.prepare('SELECT content FROM cv_versions WHERE content IS NOT NULL ORDER BY is_default DESC, updated_at DESC LIMIT 1').first<{ content: string }>(),
    db.prepare("SELECT id, title, tags, situation, task, action, result FROM stories WHERE status <> 'draft' ORDER BY id").all<StoryText>(),
  ]);
  const get = (k: string) => (set.results ?? []).find((r) => r.key === k);
  return { md: get('talk_track')?.value ?? '', at: get('talk_track')?.updated_at ?? null, profile: get('profile')?.value ?? '', cv: cv?.content ?? '', stories: st.results ?? [] };
}
/** Upis jednog dela. AI ume da pošalje više delova odjednom, pa upis prolazi samo ako se tekst u međuvremenu nije promenio; inače ponovo. */
export async function saveTalkPart(db: D1Database, title: string, body: string): Promise<boolean> {
  for (let i = 0; i < 12; i++) {
    const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'talk_track'").first<{ value: string }>();
    const md = setTalkSection(row?.value ?? '', title, body);
    const r = row
      ? await db.prepare("UPDATE app_settings SET value = ?, updated_at = datetime('now') WHERE key = 'talk_track' AND value = ?").bind(md, row.value).run()
      : await db.prepare("INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES ('talk_track', ?, datetime('now'))").bind(md).run();
    if (r.meta.changes || md === row?.value) return true;
  }
  return false;
}
