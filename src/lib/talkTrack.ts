// Talk track (25.12.2026): sve za razgovor na jednoj strani i SAMO u buletima (Alex: „kad vidim mnogo teksta, zabagujem“).
// Čuva se kao Markdown u app_settings 'talk_track'; upisuje ga korisnikov AI (update_profile, section talk_track) ili korisnik.
//   ## Uvod              - bulet
//   ## Karijera          ### Pozicija | Firma | Od – Do   pa buleti
//   ## Brojke            - 50% | šta znači
//   ## Priča <id>        - S: … / - T: … / - A: … / - R: …   (id iz tabele stories)
// Deo koji još nije napisan računa se iz profila, CV-a i priča, pa strana nikad nije prazna.
import { richLines, stripRich } from './richText';
import { parseProfile, resultItems } from './profileDoc';

export type StarKey = 's' | 't' | 'a' | 'r';
export type StarBullets = Record<StarKey, string[]>;
export interface TalkRole { title: string; company: string; period: string; wins: string[]; md?: string }
export interface TalkNumber { n: string; l: string }
/** md je tekst sa oblikovanjem kako ga je korisnik sredio; intro i wins su isti redovi za poređenje i brojanje. */
export interface TalkDoc { intro: string[]; introMd: string; roles: TalkRole[]; numbers: TalkNumber[]; stories: Map<number, StarBullets> }
export interface Note { id: number; title: string; raw: string }
export interface StoryText { id: number; title: string; tags: string | null; situation: string | null; task: string | null; action: string | null; result: string | null }

const bullet = (l: string) => /^\s*[-*•]\s+(.+)$/.exec(l)?.[1].trim() ?? null;
/** Bulet čuva podebljano i kurziv (korisnik ih stavlja olovčicom na strani), ostalo oblikovanje otpada. */
const keep = (x: string) => x.replace(/`/g, '').replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
const plain = (x: string) => stripRich(x).replace(/`/g, '').replace(/\[([^\]]+)\]\((?:https?:|mailto:)[^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();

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
  const d: TalkDoc = { intro: [], introMd: '', roles: [], numbers: [], stories: new Map() };
  for (const { h, lines } of sections(md)) {
    const story = /^pri[cč]a\s+#?(\d+)/i.exec(h);
    if (story) {
      const st: StarBullets = { s: [], t: [], a: [], r: [] };
      for (const l of lines) {
        const m = /^([STAR])\s*[:–-]\s*(.+)$/i.exec(bullet(l) ?? '');
        if (m) st[m[1].toLowerCase() as StarKey].push(keep(m[2]));
      }
      if (st.s.length + st.t.length + st.a.length + st.r.length) d.stories.set(Number(story[1]), st);
    } else if (/^uvod/i.test(h)) { d.introMd = lines.join('\n').trimEnd(); d.intro = richLines(d.introMd); }
    else if (/^brojke/i.test(h)) {
      for (const l of lines) {
        const [n, ...rest] = (bullet(l) ?? '').split('|').map((x, i) => (i ? keep(x) : plain(x)));
        if (n && rest.join(' ').trim()) d.numbers.push({ n: n.slice(0, 12), l: rest.join(' ').trim() });
      }
    } else if (/^karijera/i.test(h)) {
      for (const l of lines) {
        const r = /^###\s+(.+)$/.exec(l);
        if (r) { const [title, company = '', period = ''] = r[1].split('|').map((x) => x.trim()); d.roles.push({ title, company, period, wins: [], md: '' }); }
        else if (d.roles.length && l.trim()) d.roles[d.roles.length - 1].md += `${l.trimEnd()}\n`;
      }
      for (const x of d.roles) x.wins = richLines(x.md ?? '');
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
  const asMd = (l: string[]) => l.map((x) => `- ${x}`).join('\n');
  const intro = d.intro.length ? d.intro : sentences(p.fixed.summary.body).slice(0, 4).map((x) => shorten(x, 14));
  return {
    intro, introMd: d.intro.length ? d.introMd : asMd(intro),
    roles: roles.map((x) => ({ ...x, md: x.md ?? asMd(x.wins) })),
    numbers: d.numbers.length ? d.numbers : results.map((r) => ({ n: bigNumber(r) ?? '', l: shorten(r, 11) })).filter((x) => x.n).slice(0, 5),
    stories: stories.map((s) => {
      const own = d.stories.get(s.id), b = own ?? starFallback(s);
      const all = [...b.s, ...b.t, ...b.a, ...b.r].join(' ');
      return { id: s.id, title: s.title, b, big: bigNumber(stripRich(b.r.join(' ')).replace(/\[[^\]]*\]|\*/g, '')), gaps: (all.match(/\[[^\]]{3,}\]/g) ?? []).length, own: !!own };
    }),
    written: d.intro.length > 0 || d.roles.length > 0 || d.stories.size > 0,
  };
}

const NOTE_RULES = `RASPORED SNIMAKA: korisnik je pričao slobodno, često na srpskom. Ti odlučuješ gde šta ide: „Uvod“, „Karijera“, „Brojke“, postojeća „Priča <id>“ ili „Nova priča“. Jedan snimak može na više mesta; ono što nije za talk track preskoči.
Za svako mesto jedan poziv update_profile sa: section "talk_track", note_id = broj snimka, title = deo, content = CEO taj deo posle izmene (postojeći buleti i ono što je korisnik dodao ili ispravio), po pravilima iznad.
Za „Nova priča“ dodaj i story = { title, tags, situation, task, action, result }, a za postojeću priču story samo ako se menja njen ceo tekst (samo polja koja menjaš, svako celo). story je na engleskom, prvo lice: situation i task 1–2 rečenice, action 3–5, result 1–2; tags 2–4, zarezom.
Sve sa note_id je PREDLOG: na strani se ništa ne menja dok ga korisnik ne potvrdi. Snimke nikad ne upisuj kroz sql.`;

/** Sve što AI treba da napiše ili dopuni talk track, u jednom pozivu (read_rules, keys ["talk_track"]). */
export function talkForAgent(md: string, profile: string, cv: string, stories: StoryText[], notes: Note[] = []): string {
  return [
    `PRAVILA: Talk track korisnik čita TOKOM razgovora za posao. Piši na engleskom, samo bulete, nikad rečenice u pasusu. Jedan bulet = jedna misao, najviše 8 reči, glagol na početku. Uvod 3–4 buleta. Karijera: za svaku poziciju „### Naziv | Firma | Od – Do“ pa opis te pozicije; kad opis još ne postoji, najviše 3 najjača rezultata. Brojke: „- 50% | šta znači“, najviše 5. Priča: najviše 2 S, 1 T, 3 A, 2 R; bar jedan R sa brojem.
Ništa ne izmišljaj: samo ono što piše u profilu, CV-u i pričama ispod, brojevi tačno kako su napisani. Gde fali podatak stavi [zagradu], npr. „[broj lokacija]“. Poverljiva imena klijenata zameni opisom.
ŠTA JE KORISNIK SAM SREDIO: pravila o dužini važe samo za ono što ti pišeš prvi put. Postojeće redove u Uvodu i Karijeri i ceo tekst priča ne skraćuj, ne spajaj i ne briši; prepiši ih tačno, sa detaljima, uvlačenjem i oznakama oblikovanja (<b>, <u>, <big>, <red>, <myellow>, <center>…), i dodaj samo novo. Nazive pozicija, firme i periode ne menjaj.
UPIS: update_profile sa section "talk_track", title = deo („Uvod“, „Karijera“, „Brojke“ ili „Priča <id>“) i content = buleti tog dela. Jedan poziv po delu. Buleti priče počinju sa „S: “, „T: “, „A: “ ili „R: “.`,
    ...(notes.length ? [NOTE_RULES] : []),
    `===== Sada upisano =====\n${md.trim() || '(prazno)'}`,
    `===== Profil =====\n${profile.trim() || '(prazno)'}`,
    `===== Iskustvo iz CV-a =====\n${/##\s+[^\n]*(experience|iskustvo)[\s\S]*/i.exec(cv ?? '')?.[0].slice(0, 7000) ?? '(nema)'}`,
    ...stories.map((s) => `===== Priča ${s.id}: ${s.title} =====\nS: ${s.situation ?? ''}\nT: ${s.task ?? ''}\nA: ${s.action ?? ''}\nR: ${s.result ?? ''}`),
    ...(notes.length ? [`===== Snimci koji čekaju =====`, ...notes.map((n) => `--- Snimak ${n.id} (note_id ${n.id}) ---\n${n.raw.slice(0, 12000)}`)] : []),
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

// ------------------------------------------------------------------ snimci i predlozi (26.12.2026)
// Crveno dugme snima, a tekst odmah ide u bazu (tabela stories, status 'draft'), da ništa ne propadne.
// Korisnikov AI ga rasporedi i pošalje PREDLOGE (update_profile sa note_id). Tek kad ih korisnik potvrdi, menja se Talk track.

export type StoryFields = Partial<Record<'title' | 'tags' | 'situation' | 'task' | 'action' | 'result', string>>;
export interface Proposal { id: number; note: number; part: string; body: string; story?: StoryFields; at: string; partial?: boolean }
const PENDING = 'talk_predlozi';
export const NEW_STORY = /^nova\s+pri[cč]a$/i;
const STORY_KEYS = ['title', 'tags', 'situation', 'task', 'action', 'result'] as const;
export const storyFields = (v: unknown): StoryFields => {
  const o: StoryFields = {};
  if (v && typeof v === 'object') for (const k of STORY_KEYS) { const t = String((v as Record<string, unknown>)[k] ?? '').replace(/\r/g, '').trim(); if (t) o[k] = t.slice(0, k === 'title' || k === 'tags' ? 200 : 4000); }
  return o;
};
const readList = (v: string | null | undefined): Proposal[] => { try { const x = JSON.parse(v ?? '[]'); return Array.isArray(x) ? x : []; } catch { return []; } };
export const loadProposals = async (db: D1Database) => readList((await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(PENDING).first<{ value: string }>())?.value);

/** Izmena spiska predloga; prolazi samo ako ga u međuvremenu niko nije menjao, inače ponovo. */
async function changeProposals(db: D1Database, fn: (l: Proposal[]) => Proposal[]): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const row = await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(PENDING).first<{ value: string }>();
    const next = JSON.stringify(fn(readList(row?.value)));
    const r = row
      ? await db.prepare("UPDATE app_settings SET value = ?, updated_at = datetime('now') WHERE key = ? AND value = ?").bind(next, PENDING, row.value).run()
      : await db.prepare("INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))").bind(PENDING, next).run();
    if (r.meta.changes || next === row?.value) return;
  }
  throw new Error('Predlog nije upisan, pokušaj ponovo.');
}
/** Novi predlog. Isti deo iz istog snimka zamenjuje prethodni predlog; novih priča može biti više. */
export async function addProposal(db: D1Database, p: Omit<Proposal, 'id' | 'at'>): Promise<number> {
  let id = 0;
  await changeProposals(db, (l) => {
    id = l.reduce((m, x) => Math.max(m, x.id), 0) + 1;
    const same = (x: Proposal) => x.note === p.note && x.part.toLowerCase() === p.part.toLowerCase() && (!NEW_STORY.test(p.part) || x.story?.title === p.story?.title);
    return [...l.filter((x) => !same(x)), { ...p, id, at: new Date().toISOString() }].slice(-40);
  });
  return id;
}
/** Snimci koji još nisu raspoređeni (nemaju predlog koji čeka potvrdu). */
export async function waitingNotes(db: D1Database): Promise<Note[]> {
  const [list, rows] = await Promise.all([loadProposals(db), db.prepare("SELECT id, title, raw FROM stories WHERE status = 'draft' AND trim(COALESCE(raw, '')) <> '' ORDER BY id").all<Note>()]);
  const busy = new Set(list.map((p) => p.note));
  return (rows.results ?? []).filter((n) => !busy.has(n.id));
}
/** Kad je snimak ceo raspoređen, njegov red više ne treba (nova priča preuzima taj red). */
const dropNote = (db: D1Database, note: number, left: Proposal[]) =>
  left.some((p) => p.note === note) ? Promise.resolve() : db.prepare("DELETE FROM stories WHERE id = ? AND status = 'draft'").bind(note).run().then(() => undefined);

export async function acceptProposal(db: D1Database, id: number): Promise<{ ok: boolean; story?: number }> {
  const list = await loadProposals(db), p = list.find((x) => x.id === id);
  if (!p) return { ok: false };
  let story = Number(/^pri[cč]a\s+#?(\d+)$/i.exec(p.part)?.[1] ?? 0) || undefined;
  if (NEW_STORY.test(p.part)) {
    const f = p.story ?? {}, vals = [f.title ?? 'Nova priča', f.tags ?? null, f.situation ?? null, f.task ?? null, f.action ?? null, f.result ?? null];
    const own = await db.prepare(`UPDATE stories SET title = ?, tags = ?, situation = ?, task = ?, action = ?, result = ?, status = 'final', updated_at = datetime('now') WHERE id = ? AND status = 'draft'`).bind(...vals, p.note).run();
    story = own.meta.changes ? p.note : Number((await db.prepare("INSERT INTO stories (title, tags, situation, task, action, result, status) VALUES (?, ?, ?, ?, ?, ?, 'final')").bind(...vals).run()).meta.last_row_id);
  } else if (story && p.story) {
    const k = STORY_KEYS.filter((x) => p.story![x]);
    if (k.length) await db.prepare(`UPDATE stories SET ${k.map((x) => `${x} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...k.map((x) => p.story![x]!), story).run();
  }
  if (p.body.trim()) await saveTalkPart(db, story ? `Priča ${story}` : p.part, p.body);
  let left: Proposal[] = [];
  await changeProposals(db, (l) => (left = l.filter((x) => x.id !== id).map((x) => (x.note === p.note ? { ...x, partial: true } : x))));
  await dropNote(db, p.note, left);
  return { ok: true, story };
}
/** Odbijen predlog nestaje. Snimak ostaje da čeka, osim ako je neki njegov deo već prihvaćen. */
export async function rejectProposal(db: D1Database, id: number): Promise<void> {
  const p = (await loadProposals(db)).find((x) => x.id === id);
  let left: Proposal[] = [];
  await changeProposals(db, (l) => (left = l.filter((x) => x.id !== id)));
  if (p?.partial) await dropNote(db, p.note, left);
}

/** Deo kakav je sada na strani, kao redovi, za poređenje sa predlogom. */
export function partLines(v: TalkView, part: string): string[] {
  const id = Number(/(\d+)/.exec(part)?.[1] ?? 0);
  if (/^uvod/i.test(part)) return v.intro;
  if (/^brojke/i.test(part)) return v.numbers.map((x) => `${x.n} | ${x.l}`);
  if (/^karijera/i.test(part)) return v.roles.flatMap((r) => [[r.title, r.company, r.period].join(' | '), ...r.wins]);
  const st = v.stories.find((x) => x.id === id);
  return st ? (['s', 't', 'a', 'r'] as const).flatMap((k) => st.b[k].map((t) => `${k.toUpperCase()}: ${t}`)) : [];
}
/** Šta predlog menja: novi redovi, oni koji ostaju i oni koji nestaju. */
export function diffLines(before: string[], body: string): { t: string; k: 'new' | 'same' | 'gone' }[] {
  const after = body.replace(/\r/g, '').split('\n').map((l) => l.replace(/^#+\s*|^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean).map(keep);
  const n = (t: string) => plain(t).toLowerCase().replace(/\s*\|\s*/g, '|');
  const had = new Set(before.map(n)), has = new Set(after.map(n));
  return [...after.map((t) => ({ t, k: had.has(n(t)) ? ('same' as const) : ('new' as const) })), ...before.filter((t) => !has.has(n(t))).map((t) => ({ t, k: 'gone' as const }))];
}

/** Karijera: korisnik na strani menja samo opise. Nazivi, firme i periodi ostaju kakvi jesu. */
export async function saveCareer(db: D1Database, texts: string[]): Promise<boolean> {
  const t = await loadTalk(db), { roles } = talkView(t.md, t.profile, t.cv, t.stories);
  if (!roles.length || roles.length !== texts.length) return false;
  return saveTalkPart(db, 'Karijera', roles.map((r, i) => `### ${[r.title, r.company, r.period].join(' | ')}\n${texts[i]}`).join('\n'));
}
