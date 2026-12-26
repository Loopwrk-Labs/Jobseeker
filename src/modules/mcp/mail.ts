/**
 * Mail tools for the Jobseeker MCP server (09.12.).
 *
 * The agent only reads a mail and says what KIND it is; this module decides, always the
 * same way, what that means for the job: correspondence row, a dated line in next_step,
 * status and stage (forward only), todo, follow-up dates and the rejection reply state.
 * One call per mail instead of 3–5, and no long rules for the model to interpret.
 */

import { addDaysISO as addDays, belgradeDayOf, bgStamp as stampOf, todayISO } from '../../lib/format';
import { findGroup, getGroups, LEVEL_RANK, type SearchGroup } from '../../lib/groups';

type Args = Record<string, any>;

export class MailError extends Error {}

const ME = /^(aleks\.lukovic|alekslukovic)@gmail\.com$/i;
const FREE = /(^|\.)(gmail|googlemail|outlook|hotmail|yahoo|icloud|proton|protonmail|live|msn|aol|gmx|yandex|mail)\.[a-z.]+$/i;
// ATS and mail-relay roots: the company is the label in front of them (x@sokin.teamtailor-mail.com).
const ATS = /(teamtailor-mail|teamtailor|greenhouse|greenhouse-mail|lever|ashbyhq|workable|recruitee|smartrecruiters|myworkday|workday|bamboohr|personio|breezy|applytojob|jazzhr|join|pinpoint|manatal|successfactors|infostud|djinni|upwork|talent|hire|careers|jobs|mail|email|notifications?|noreply|no-reply)$/i;

const STATUS_RANK: Record<string, number> = { review: 0, ready: 1, applied: 2, interview: 3, offer: 4 };
const STAGE_RANK: Record<string, number> = { applied: 0, screen: 1, task: 2, interview: 3, final: 4, offer: 5 };
const STATUS_SR: Record<string, string> = { review: 'Za pregled', ready: 'Spremno', applied: 'Poslato', interview: 'Intervju', offer: 'Ponuda', rejected: 'Odbijeno' };

export const KINDS_IN = ['confirmation', 'rejection', 'screen_invite', 'interview_invite', 'final_invite', 'task', 'task_done', 'offer', 'recruiter_reply', 'info', 'meeting_summary'] as const;
export const KINDS_OUT = ['application', 'followup', 'reply', 'rejection_reply', 'delivered'] as const;

const lower = (s: unknown) => String(s ?? '').trim().toLowerCase();
const words = (s: string) => lower(s).replace(/\(.*?\)/g, ' ').split(/[^a-z0-9čćšđž]+/i).filter((w) => w.length >= 3);
const STOP = new Set(['the', 'and', 'for', 'group', 'labs', 'inc', 'ltd', 'llc', 'gmbh', 'd.o.o', 'doo', 'company', 'klijent', 'client', 'za', 'sa', 'remote', 'technologies', 'technology', 'solutions', 'digital', 'international']);

function addrs(list: unknown): string[] {
  const raw = Array.isArray(list) ? list.join(',') : String(list ?? '');
  return [...raw.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)].map((m) => m[0].toLowerCase());
}

/** Words that name the company behind an address: domain labels without TLD, free mail and ATS roots. */
function domainTokens(email: string): string[] {
  const d = email.split('@')[1] ?? '';
  if (!d || FREE.test(d)) return [];
  const labels = d.split('.').slice(0, -1);
  return labels.filter((l) => l.length >= 3 && !ATS.test(l) && !STOP.has(l)).flatMap((l) => [l, ...l.split('-').filter((p) => p.length >= 3 && !ATS.test(p))]);
}

/** Belgrade "dd.mm. (HH:MM)" for a UTC/ISO timestamp. */
export function bgStamp(iso: string): { stamp: string; date: string } {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw new MailError(`Neispravan sent_at: ${iso}`);
  return stampOf(d);
}

// ---------------------------------------------------------------- company process (kockice)

/** Normalizes a process given as array or text: one step per line, starts with Prijava, ends with Ponuda. */
export function normProcess(v: unknown): string[] | null {
  const raw = Array.isArray(v) ? v.map(String) : String(v ?? '').split(/\n|→|->|;/);
  let steps = raw.map((x) => x.replace(/^\s*(\d+[.)]|[-*•])\s*/, '').trim()).filter(Boolean).map((x) => x.slice(0, 60));
  if (!steps.length) return null;
  if (!/^prijava$/i.test(steps[0])) steps = ['Prijava', ...steps.filter((x) => !/^prijava$/i.test(x))];
  if (!/^ponuda$/i.test(steps[steps.length - 1])) steps = [...steps.filter((x) => !/^ponuda$/i.test(x)), 'Ponuda'];
  return steps.length >= 3 ? steps.slice(0, 12) : null;
}

const STEP_RX: Record<string, RegExp> = {
  screen: /recruit|regrut|hr\b|screen|intro|uvod|fit|culture|prvi razgovor|talent|people/i,
  task: /test|zadatak|task|case|assessment|procen|anketa|video|domaći|homework|index|challenge|exercise/i,
  interview: /intervju|interview|razgovor|manager|menadžer|hm\b|tim|team|cto|tehni/i,
  final: /final|finale|ceo|osnivač|founder|executive|bar raiser|vlasnik|owner/i,
};

/** Which step of the company's process a mail of this kind belongs to (forward from `at`), or null. */
function stepFor(kind: string, steps: string[], at: number, named?: string): number | null {
  const last = steps.length - 1;
  if (named) {
    const n = named.trim().toLowerCase();
    const i = steps.findIndex((x) => x.toLowerCase() === n);
    const j = i >= 0 ? i : steps.findIndex((x) => x.toLowerCase().includes(n) || n.includes(x.toLowerCase()));
    if (j >= 0) return j;
  }
  const find = (rx: RegExp, from: number, not?: RegExp) => { for (let i = Math.max(from, 1); i < last; i++) if (rx.test(steps[i]) && !(not && not.test(steps[i]))) return i; return -1; };
  switch (kind) {
    case 'offer': return last;
    case 'screen_invite': { const i = find(STEP_RX.screen, 1); return i >= 0 ? Math.max(i, at) : Math.min(at + 1, last - 1); }
    case 'task': { const i = find(STEP_RX.task, at); return i >= 0 ? i : Math.min(at + 1, last - 1); }
    case 'interview_invite': { const i = find(STEP_RX.interview, at + 1, STEP_RX.screen); return i >= 0 ? i : Math.min(at + 1, last - 1); }
    case 'final_invite': { const i = find(STEP_RX.final, at); return i >= 0 ? i : last - 1; }
    case 'task_done':
    case 'delivered': return STEP_RX.task.test(steps[at] ?? '') ? Math.min(at + 1, last) : null;
    default: return null;
  }
}

// ---------------------------------------------------------------- match_email

export async function matchEmail(db: D1Database, a: Args) {
  const out = await matchCore(db, a);
  const ids: string[] = Array.isArray(a.message_ids) ? a.message_ids.map(String).slice(0, 50) : [];
  if (!ids.length) return out;
  const { results } = await db.prepare(`SELECT gmail_id FROM emails WHERE gmail_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ gmail_id: string }>();
  const known = new Set((results ?? []).map((r) => r.gmail_id));
  const fresh = ids.filter((i) => !known.has(i));
  return { ...out, new_ids: fresh, ...(fresh.length ? {} : { skip: 'Sve poruke iz pretrage su već obrađene; ne otvaraj nit.' }) };
}

async function matchCore(db: D1Database, a: Args) {
  const threadId = a.thread_id ? String(a.thread_id) : '';
  if (threadId) {
    const { results } = await db
      .prepare('SELECT DISTINCT j.id, j.company, j.title, j.status FROM emails e JOIN jobs j ON j.id = e.job_id WHERE e.thread_id = ?')
      .bind(threadId)
      .all<{ id: number; company: string; title: string; status: string }>();
    if (results?.length === 1) return { match: { job_id: results[0].id, company: results[0].company, title: results[0].title, status: results[0].status, how: 'thread' } };
    if (results && results.length > 1) return { candidates: results.map((r) => ({ job_id: r.id, company: r.company, title: r.title, status: r.status, how: 'thread' })) };
  }
  // The account owner's own addresses never identify a job (each tester DB passes its users' emails as _self).
  const self = new Set((Array.isArray(a._self) ? a._self : []).map((x: unknown) => lower(x)));
  // Nor does any other address they send from (Gmail different from the sign-in email), unless it has also written to them.
  const { results: mine } = await db
    .prepare("SELECT DISTINCT lower(from_email) AS e FROM emails WHERE direction = 'out' AND from_email IS NOT NULL AND lower(from_email) NOT IN (SELECT lower(from_email) FROM emails WHERE direction = 'in' AND from_email IS NOT NULL)")
    .all<{ e: string }>();
  for (const m of mine ?? []) self.add(m.e);
  const people = [...addrs(a.from), ...addrs(a.to)].filter((e) => !ME.test(e) && !self.has(e));
  const subject = lower(a.subject);
  const score = new Map<number, { s: number; how: Set<string> }>();
  const hit = (id: number, s: number, how: string) => {
    const cur = score.get(id) ?? { s: 0, how: new Set<string>() };
    cur.s += s; cur.how.add(how); score.set(id, cur);
  };
  if (people.length) {
    const ph = people.map(() => '?').join(',');
    const [ct, em, em2] = await Promise.all([
      db.prepare(`SELECT DISTINCT job_id FROM contacts WHERE job_id IS NOT NULL AND lower(email) IN (${ph})`).bind(...people).all<{ job_id: number }>(),
      db.prepare(`SELECT DISTINCT job_id FROM emails WHERE lower(from_email) IN (${ph})`).bind(...people).all<{ job_id: number }>(),
      // Outbound mail stores the counterpart in to_emails: match those too.
      db.prepare(`SELECT DISTINCT job_id FROM emails WHERE direction = 'out' AND (${people.map(() => 'instr(lower(to_emails), ?) > 0').join(' OR ')})`).bind(...people).all<{ job_id: number }>(),
    ]);
    for (const r of em2.results ?? []) hit(r.job_id, 5, 'address');
    for (const r of ct.results ?? []) hit(r.job_id, 6, 'contact');
    for (const r of em.results ?? []) hit(r.job_id, 5, 'address');
  }
  const { results: jobs } = await db.prepare('SELECT id, company, title, status, url FROM jobs').all<{ id: number; company: string; title: string; status: string; url: string | null }>();
  const dTok = new Set(people.flatMap(domainTokens));
  for (const j of jobs ?? []) {
    const cw = words(j.company).filter((w) => !STOP.has(w));
    const host = (j.url ?? '').replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
    if (cw.some((w) => dTok.has(w)) || [...dTok].some((t) => t.length >= 4 && host.includes(t))) hit(j.id, 4, 'domain');
    if (cw.length && cw.some((w) => w.length >= 4 && subject.includes(w))) hit(j.id, 2, 'company in subject');
    const tw = words(j.title).filter((w) => w.length >= 5);
    if (tw.length && tw.filter((w) => subject.includes(w)).length >= Math.min(2, tw.length)) hit(j.id, 2, 'title in subject');
  }
  const byId = new Map((jobs ?? []).map((j) => [j.id, j]));
  const ranked = [...score.entries()].sort((x, y) => y[1].s - x[1].s).slice(0, 5)
    .map(([id, v]) => ({ job_id: id, company: byId.get(id)?.company, title: byId.get(id)?.title, status: byId.get(id)?.status, score: v.s, how: [...v.how].join(', ') }));
  if (!ranked.length) return { match: null, note: 'Nijedan oglas ne odgovara. Ako mejl jeste o prijavi koje nema u bazi, postupi po Postupku (prijava iz Gmail-a); inače ga preskoči.' };
  const sameCompany = ranked.length > 1 && ranked[1].score >= ranked[0].score - 1;
  if (!sameCompany && ranked[0].score >= 4) return { match: ranked[0] };
  return { candidates: ranked, note: 'Više mogućih oglasa: izaberi po poziciji iz naslova ili teksta mejla. Ako nisi siguran, preskoči mejl.' };
}

// ---------------------------------------------------------------- record_email

interface JobRow {
  id: number; status: string; stage: string | null; next_step: string | null; applied_at: string | null; follow_up_on: string | null; todo: string | null;
  process: string | null; process_at: number | null;
}

export async function recordEmail(db: D1Database, a: Args) {
  const id = Number(a.job_id);
  const kind = String(a.kind ?? '');
  const dir = a.direction === 'out' ? 'out' : 'in';
  const gmailId = String(a.gmail_id ?? '').trim();
  if (!id || !gmailId) throw new MailError('Trebaju job_id i gmail_id.');
  const allowed: readonly string[] = dir === 'out' ? KINDS_OUT : KINDS_IN;
  if (!allowed.includes(kind)) throw new MailError(`Za direction '${dir}' kind mora biti jedno od: ${allowed.join(', ')}.`);
  const step = String(a.step ?? '').replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!step && kind !== 'meeting_summary') throw new MailError('Fali step: jedna kratka rečenica za Sledeći korak (šta se desilo i šta sledi).');
  const { stamp, date } = bgStamp(String(a.sent_at ?? ''));
  const job = await db.prepare('SELECT id, status, stage, next_step, applied_at, follow_up_on, todo, process, process_at FROM jobs WHERE id = ?').bind(id).first<JobRow>();
  if (!job) throw new MailError(`Oglas ${id} ne postoji.`);

  // Duplicate check first; every write below goes in ONE batch, so a failure leaves nothing half-done.
  const duplicate = { recorded: false, duplicate: true, note: 'Ovaj mejl je već obrađen; ništa nije menjano.' };
  if (await db.prepare('SELECT 1 AS x FROM emails WHERE gmail_id = ?').bind(gmailId).first()) return duplicate;
  const sentIso = new Date(String(a.sent_at)).toISOString();
  // A mail older than something already recorded for this job must not undo later progress (e.g. old rejection after an invite).
  const newer = await db.prepare('SELECT 1 AS x FROM emails WHERE job_id = ? AND sent_at > ? LIMIT 1').bind(id, sentIso).first();
  const pre: D1PreparedStatement[] = [];
  const insEmail = db
    // No OR IGNORE: if the same mail arrives twice at once, the second insert fails and takes its whole batch with it.
    .prepare('INSERT INTO emails (job_id, gmail_id, thread_id, direction, from_name, from_email, to_emails, subject, sent_at, body, attachments) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .bind(id, gmailId, a.thread_id ? String(a.thread_id) : null, dir, a.from_name ?? null, a.from_email ? lower(a.from_email) : null,
      Array.isArray(a.to_emails) ? a.to_emails.join(', ') : a.to_emails ?? null, a.subject ?? null, sentIso,
      String(a.body ?? '').slice(0, 40000) || null, Array.isArray(a.attachments) ? a.attachments.join('\n') || null : a.attachments ?? null);
  pre.push(insEmail);

  const set: Record<string, unknown> = {};
  const changes: string[] = [];
  const toStatus = (s: string) => {
    const revive = job.status === 'rejected' && ['interview', 'offer'].includes(s);
    if (s === 'rejected' ? job.status !== 'rejected' : revive || (job.status !== 'rejected' && (STATUS_RANK[s] ?? -1) > (STATUS_RANK[job.status] ?? -1))) {
      set.status = s; changes.push(`Status: ${STATUS_SR[job.status] ?? job.status} → ${STATUS_SR[s]}`);
    }
  };
  const toStage = (s: string) => {
    if ((STAGE_RANK[s] ?? -1) > (STAGE_RANK[job.stage ?? ''] ?? -1)) { set.stage = s; changes.push(`Faza: ${job.stage ?? '–'} → ${s}`); }
  };
  const clearTodo = () => { if (job.todo) { set.todo = null; set.todo_due = null; changes.push('Zadatak obrisan'); } };
  const clearFollowUp = () => { if (job.follow_up_on) { set.follow_up_on = null; changes.push('Follow-up datum obrisan (proces je u toku)'); } };
  let hint: string | undefined;
  // Any sign of a live process means the application exists, even if the confirmation mail was never seen.
  const markApplied = () => { if (!job.applied_at) { set.applied_at = date; changes.push(`Datum prijave ${date}`); } };

  switch (kind) {
    case 'confirmation':
    case 'application':
      toStatus('applied');
      if (!job.applied_at) { set.applied_at = date; changes.push(`Datum prijave ${date}`); }
      if (!job.follow_up_on && ['review', 'ready', 'applied'].includes(job.status)) { set.follow_up_on = addDays(date, 10); changes.push(`Follow-up ${addDays(date, 10)}`); }
      if (!job.stage) set.stage = 'applied';
      break;
    case 'rejection':
      if (newer && ['interview', 'offer'].includes(job.status)) {
        changes.push('Starija odbijenica: proces je posle nje odmakao, status nije menjan');
        hint = 'Ova odbijenica je starija od kasnijih mejlova u kojima proces ide dalje. Proveri da li je za drugu poziciju; status nije diran.';
        break;
      }
      toStatus('rejected'); clearTodo(); clearFollowUp();
      {
        const rStage = ['final'].includes(job.stage ?? '') ? 'final' : ['screen', 'task', 'interview'].includes(job.stage ?? '') ? 'interview' : 'application';
        pre.push(db.prepare("INSERT OR IGNORE INTO rejections (job_id, received_on, from_name, from_email, stage, message, source) VALUES (?, ?, ?, ?, ?, ?, 'agent')")
          .bind(id, date, a.from_name ?? null, a.from_email ? lower(a.from_email) : null, rStage, String(a.body ?? '').slice(0, 4000) || null));
      }
      hint = 'Odbijenica upisana. Po odeljku Postupka „Odbijenice“ popuni razlog i, ako je pošiljalac stvarna osoba, napravi Gmail DRAFT odgovora.';
      break;
    case 'screen_invite': toStatus('interview'); toStage('screen'); clearFollowUp(); markApplied(); break;
    case 'interview_invite': toStatus('interview'); toStage('interview'); clearFollowUp(); markApplied(); break;
    case 'final_invite': toStatus('interview'); toStage('final'); clearFollowUp(); markApplied(); break;
    case 'task': toStatus('interview'); toStage('task'); clearFollowUp(); markApplied(); break;
    case 'task_done': clearTodo(); break;
    case 'offer': toStatus('offer'); toStage('offer'); clearFollowUp(); markApplied(); break;
    case 'followup': {
      // An older mail recorded late must not pull the reminder back or delete a draft written after it.
      const next = addDays(date, 7);
      const later = !job.follow_up_on || next > job.follow_up_on;
      if (later || !newer) { set.follow_up_text = null; set.follow_up_subject = null; set.follow_up_to = null; }
      if (later && job.status === 'applied') { set.follow_up_on = next; changes.push(`Sledeći follow-up ${next}`); }
      break;
    }
    case 'rejection_reply': {
      const open = await db.prepare("SELECT 1 AS x FROM rejections WHERE job_id = ? AND reply_status <> 'sent'").bind(id).first();
      if (open) { pre.push(db.prepare("UPDATE rejections SET reply_status = 'sent', updated_at = datetime('now') WHERE job_id = ? AND reply_status <> 'sent'").bind(id)); changes.push('Odgovor na odbijenicu: poslato'); }
      break;
    }
    case 'delivered': clearTodo(); break;
    default: break; // recruiter_reply, info, reply, meeting_summary: only the line
  }
  if (a.todo && dir === 'in' && kind !== 'rejection') {
    set.todo = String(a.todo).slice(0, 120); const due = String(a.todo_due ?? '').slice(0, 10);
    set.todo_due = /^\d{4}-\d{2}-\d{2}$/.test(due) && !Number.isNaN(Date.parse(due)) ? due : null;
    changes.push(`Zadatak: ${set.todo}${set.todo_due ? ` (rok ${set.todo_due})` : ''}`);
  }
  // The company's own process: learn it from the mail if given, then move the current step forward.
  let steps = (job.process ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
  let at = Math.max(job.process_at ?? 0, 0);
  const given = normProcess(a.process);
  if (given) {
    const curName = steps[at]?.toLowerCase();
    const k = curName ? given.findIndex((x) => x.toLowerCase() === curName) : -1;
    // Where we are in the new list: same step name, else what the standard stage says, else keep the index.
    const fromStage: Record<string, string> = { screen: 'screen_invite', task: 'task', interview: 'interview_invite', final: 'final_invite', offer: 'offer' };
    const byStage = job.stage && fromStage[job.stage] ? stepFor(fromStage[job.stage], given, 0) : null;
    steps = given; at = k >= 0 ? k : byStage ?? Math.min(at, given.length - 1);
    set.process = given.join('\n'); set.process_at = at;
    changes.push(`Proces firme: ${given.join(' → ')}`);
  }
  const finalStatus = String(set.status ?? job.status);
  if (steps.length >= 3 && finalStatus !== 'rejected' && kind !== 'rejection') {
    const to = stepFor(kind, steps, at, a.process_step ? String(a.process_step) : undefined);
    if (to != null && to > at) { set.process_at = to; changes.push(`Korak: ${steps[at]} → ${steps[to]}`); }
  }
  if (steps.length < 3 && ['screen_invite', 'interview_invite'].includes(kind)) {
    hint = 'Proces firme još nije poznat: u brief za ovaj razgovor stavi prvo pitanje „Kako izgleda vaš hiring proces (koraci i rokovi)?“. Kad odgovor stigne (Fathom rezime ili mejl), pošalji ga kroz record_email kao process.';
  }
  if (step && kind !== 'meeting_summary') {
    const line = `${stamp}: ${step}`;
    const cur = job.next_step ?? '';
    if (!cur.split('\n').some((l) => l.trim() === line)) set.next_step = cur ? `${cur}\n${line}` : line;
  }

  const cols = Object.keys(set);
  const stmts = [db.prepare("INSERT INTO job_events (job_id, actor, body) VALUES (?, 'agent', ?)").bind(id, `Mejl (${kind}${dir === 'out' ? ', poslat' : ''}): ${step || a.subject || ''}${changes.length ? ` · ${changes.join(' · ')}` : ''}`)];
  if (cols.length) stmts.unshift(db.prepare(`UPDATE jobs SET ${cols.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`).bind(...cols.map((k) => set[k] ?? null), id));
  try {
    await db.batch([...pre, ...stmts]);
  } catch (e) {
    if (/UNIQUE constraint failed: emails\.gmail_id/i.test(String(e))) return duplicate;
    throw e;
  }
  return { recorded: true, job_id: id, changes, hint };
}

// ---------------------------------------------------------------- level per company

// Unicode-aware word edges: plain \b treats "ü" as a non-letter, so "OÜ" was never removed.
const LEGAL = /(?<![\p{L}\p{N}])(oü|ou|gmbh|d\.?o\.?o\.?|ltd|llc|inc|ag|bv|b\.v\.|sa|srl|ab|as|plc|corp|co|limited|group)(?![\p{L}\p{N}])\.?/giu;
/** Company name without legal suffixes and brackets; null for generic names ("Upwork klijent"). */
export function normCompany(name: string | null | undefined): string | null {
  const s = String(name ?? '').toLowerCase();
  if (!s.trim() || /klijent|client\b|confidential|stealth/.test(s)) return null;
  const n = s.replace(/\(.*?\)/g, ' ').replace(LEGAL, ' ').replace(/[^a-z0-9čćšđž]+/gi, ' ').trim();
  return n.length >= 2 ? n : null;
}
/** Naziv pozicije bez onoga što ne menja posao: „(all genders)“, „m/w/d“, „remote“, „full-time“, interpunkcija. */
const TITLE_NOISE = /\(?\b(?:all genders|f\s*\/\s*m\s*\/\s*[dxn]|m\s*\/\s*[wf]\s*\/\s*[dxn]|w\s*\/\s*m\s*\/\s*[dxn]|h\s*\/\s*f|m\s*\/\s*[fwz])\b\)?|\b(?:fully|100%)?\s*remote(?:ly)?\b|\bworldwide\b|\b(?:full|part)[\s-]?time\b/giu;
export const normTitle = (title: unknown): string =>
  String(title ?? '').toLowerCase().replace(TITLE_NOISE, ' ').replace(/&/g, ' and ').replace(/(\p{L}{3,})\+/gu, '$1').replace(/[^\p{L}\p{N}+#]+/gu, ' ').trim();
/** Ista osnova: sve reči kraćeg naziva stoje u dužem, a razlika nije u nivou („Project Manager“ i „Senior Project Manager“ su dva posla). */
const LEVEL_WORD = /^(senior|sr|junior|jr|lead|head|principal|staff|intern|director|vp|chief|associate|assistant|mid|middle)$/;
export function similarTitle(a: string, b: string): boolean {
  const [s, l] = [a.split(' '), b.split(' ')].sort((x, y) => x.length - y.length);
  if (s.length < 2) return false;
  const rest = [...l];
  for (const w of s) { const i = rest.indexOf(w); if (i < 0) return false; rest.splice(i, 1); }
  return !rest.some((w) => LEVEL_WORD.test(w));
}
/** Head/Senior 3, Mid 2, Junior 1. With the user's groups, a job's „Grupa: …“ line decides (custom names). */
export function levelRank(level: string | null | undefined, groupOrRisks?: string | null, groups: SearchGroup[] = []): number {
  if (level === 'head') return 3;
  const text = String(groupOrRisks ?? '');
  if (groups.length) {
    const line = /Grupa:\s*([^\n.]+)/i.exec(text)?.[1] ?? (text.includes('\n') ? '' : text);
    const g = line ? findGroup(groups, line) : null;
    if (g) return LEVEL_RANK[g.level];
  }
  return /junior/i.test(text) ? 1 : 2;
}
const RANK_SR = ['', 'Junior ops/admin', 'Mid', 'Head/Senior'];

/** An active application at a higher level in the same company, if any. */
export async function higherActive(db: D1Database, company: string, rank: number) {
  const key = normCompany(company);
  if (!key) return null;
  const groups = await getGroups(db);
  const { results } = await db.prepare("SELECT id, company, title, level, risks, status FROM jobs WHERE status IN ('applied','interview','offer')")
    .all<{ id: number; company: string; title: string; level: string | null; risks: string | null; status: string }>();
  return (results ?? []).find((j) => normCompany(j.company) === key && levelRank(j.level, j.risks, groups) > rank) ?? null;
}

// ---------------------------------------------------------------- CV variant stats (learning)

/** Response rate per CV variant: applications made with it and how many reached a conversation. */
export async function cvStats(db: D1Database) {
  const { results } = await db.prepare(`SELECT variant, count(*) AS sent, sum(reached) AS reached FROM (
      SELECT (SELECT substr(e.body, 13) FROM job_events e WHERE e.job_id = j.id AND e.body LIKE 'CV verzija: %' ORDER BY e.id DESC LIMIT 1) AS variant,
        CASE WHEN j.status IN ('interview','offer') OR (j.stage IS NOT NULL AND j.stage <> 'applied') OR COALESCE(j.process_at, 0) > 0
          OR EXISTS (SELECT 1 FROM rejections r WHERE r.job_id = j.id AND r.stage IN ('interview','final')) THEN 1 ELSE 0 END AS reached
      FROM jobs j WHERE j.applied_at IS NOT NULL) WHERE variant IS NOT NULL GROUP BY variant ORDER BY variant`)
    .all<{ variant: string; sent: number; reached: number }>();
  return (results ?? []).map((r) => ({ ...r, rate: r.sent ? Math.round((100 * r.reached) / r.sent) : 0 }));
}

// ---------------------------------------------------------------- gmail_query

/**
 * The exact Gmail search for this run, so the model never builds dates itself
 * (Gmail ignores "after:2026/12/09 15:47"; it needs a date or epoch seconds).
 * Window: from the last run that really read Gmail, minus a day (overlap is safe: record_email is idempotent), at most 30 days.
 * gmail_query leaves the start in 'gmail_check'; log_run at the end of that run confirms it (gmailChecked). A run that
 * never asked for Gmail, or reported gmail_ok=false, does not move the window.
 */
const CHECK = 'gmail_check';
async function readCheck(db: D1Database): Promise<{ start?: string; ok?: string }> {
  const row = await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(CHECK).first<{ value: string }>();
  try { return JSON.parse(row?.value ?? '{}') ?? {}; } catch { return {}; }
}
const saveCheck = (db: D1Database, v: { start?: string; ok?: string }) =>
  db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(CHECK, JSON.stringify(v)).run();

/**
 * End of a run (log_run): if it asked for Gmail and did not report a failure, its start becomes the new lower bound.
 * A start older than 3 hours belongs to a run that broke off, so a later run must not confirm it.
 */
export async function gmailChecked(db: D1Database, ok: boolean): Promise<void> {
  const c = await readCheck(db);
  if (!c.start) return;
  const mine = Date.now() - Date.parse(c.start) < 3 * 3600e3;
  await saveCheck(db, { ok: ok && mine ? c.start : c.ok });
}

export async function gmailQuery(db: D1Database) {
  const check = await readCheck(db);
  // Before the first confirmed check: the last run of an agent that reads Gmail (a tester's search runs are 'other').
  const last = check.ok
    ? { started_at: check.ok }
    : await db.prepare("SELECT started_at FROM agent_runs WHERE agent IN ('mali', 'cloud', 'macbook') ORDER BY id DESC LIMIT 1").first<{ started_at: string }>();
  await saveCheck(db, { ...check, start: new Date().toISOString() });
  const now = Date.now();
  const raw = String(last?.started_at ?? '').trim();
  // started_at is SQLite UTC ("YYYY-MM-DD HH:MM:SS") or ISO with zone; parse both.
  const lastMs = raw ? Date.parse(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw.replace(' ', 'T') : raw.replace(' ', 'T') + 'Z') : NaN;
  // Gmail (this connector) takes only whole dates: start one Belgrade day before the last run.
  // Cap at 30 days, so a long pause (vacation) does not silently skip mail; 3 days when there is no run yet.
  const from = Math.max(Number.isNaN(lastMs) ? now - 3 * 864e5 : lastMs - 864e5, now - 30 * 864e5);
  const d = belgradeDayOf(new Date(from).toISOString()).replace(/-/g, '/');
  return {
    // No category filters: ATS and recruiter mail often lands in Promotions or Updates.
    query: `after:${d} -in:drafts`,
    last_run_utc: last?.started_at ?? null,
    note: 'Koristi query TAČNO ovako (dolazni i poslati zajedno), pageSize 50, pa pageToken dok ima niti. Preskoči job alertove i newslettere. Za svaku nit pošalji match_email sa message_ids iz pretrage: get_thread samo ako vrati new_ids.',
  };
}

// ---------------------------------------------------------------- check_jobs

export async function checkJobs(db: D1Database) {
  const groups = await getGroups(db);
  const today = todayISO();
  const [active, rejMail] = await Promise.all([
    db.prepare("SELECT id, company, status, stage, next_step, follow_up_on, follow_up_text, todo, todo_due FROM jobs WHERE status IN ('applied','interview','offer')")
      .all<{ id: number; company: string; status: string; stage: string | null; next_step: string | null; follow_up_on: string | null; follow_up_text: string | null; todo: string | null; todo_due: string | null }>(),
    db.prepare(`SELECT DISTINCT j.id, j.company FROM emails e JOIN jobs j ON j.id = e.job_id
      WHERE e.direction = 'in' AND j.status IN ('applied','interview') AND e.sent_at >= COALESCE(date(j.applied_at, '-1 day'), '0')
      AND (lower(e.body) LIKE '%not moving forward%' OR lower(e.body) LIKE '%move forward with other candidates%' OR lower(e.body) LIKE '%decided to proceed with other%'
        OR lower(e.body) LIKE '%unfortunately, we%' OR lower(e.body) LIKE '%regret to inform%' OR lower(e.body) LIKE '%nažalost%')`)
      .all<{ id: number; company: string }>(),
  ]);
  const issues: { job_id: number; company: string; issue: string; fix: string }[] = [];
  const { results: noProc } = await db
    .prepare(`SELECT id, company FROM jobs WHERE status IN ('applied','interview','offer') AND (process IS NULL OR process = '')
      AND (lower(description) LIKE '%hiring process%' OR lower(description) LIKE '%interview process%' OR lower(description) LIKE '%recruitment process%'
        OR lower(description) LIKE '%selection process%' OR lower(description) LIKE '%interview stages%' OR lower(description) LIKE '%proces selekcije%')
      AND NOT EXISTS (SELECT 1 FROM job_events e WHERE e.job_id = jobs.id AND e.body LIKE 'Proces firme nije opisan%')
      LIMIT 10`)
    .all<{ id: number; company: string }>();
  // Lower-level jobs from a company where Alex already applied higher: close them.
  const { results: waiting } = await db.prepare("SELECT id, company, level, risks FROM jobs WHERE status IN ('review','ready')")
    .all<{ id: number; company: string; level: string | null; risks: string | null }>();
  // Read once per call and kept local: a module-level cache would mix the owner's and a tester's jobs when both agents run at once.
  const { results: current } = waiting?.length
    ? await db.prepare("SELECT id, company, title, level, risks FROM jobs WHERE status IN ('applied','interview','offer')").all<{ id: number; company: string; title: string; level: string | null; risks: string | null }>()
    : { results: [] };
  const higher = (current ?? []).map((j) => ({ ...j, key: normCompany(j.company), rank: levelRank(j.level, j.risks, groups) }));
  for (const w of waiting ?? []) {
    const key = normCompany(w.company);
    const rank = levelRank(w.level, w.risks, groups);
    const hi = key ? higher.find((j) => j.key === key && j.rank > rank) : null;
    if (hi) issues.push({ job_id: w.id, company: w.company, issue: `Niža pozicija, a već si prijavljen na višu u istoj firmi (#${hi.id} ${hi.title}).`, fix: `close_job sa razlogom „Već prijavljen na višu poziciju u ovoj firmi (#${hi.id})“.` });
  }
  // ATS faza 1: aktivni oglasi sa tekstom, a bez analize zahteva (najviše 5 po pokretanju).
  const { results: noAn } = await db
    .prepare(`SELECT id, company FROM jobs WHERE status IN ('review','ready','applied','interview') AND length(COALESCE(description, '')) > 300
      AND NOT EXISTS (SELECT 1 FROM job_analysis a WHERE a.job_id = jobs.id) ORDER BY CASE status WHEN 'ready' THEN 0 WHEN 'review' THEN 1 ELSE 2 END, id DESC LIMIT 5`)
    .all<{ id: number; company: string }>()
    .catch(() => ({ results: [] as { id: number; company: string }[] }));
  for (const r of noAn ?? []) issues.push({ job_id: r.id, company: r.company, issue: 'Oglas nema analizu zahteva (izveštaj o rupama).', fix: 'sql: SELECT description FROM jobs WHERE id = <id>, pa analyze_job po opisu alata.' });
  for (const r of noProc ?? []) issues.push({ job_id: r.id, company: r.company, issue: 'Oglas opisuje hiring proces, a kockice procesa nisu upisane.', fix: 'Pročitaj deo description oko tog izraza i upiši korake: update_job process (jedan korak po redu) i process_at (trenutni korak, 0 = Prijava). Ako oglas zapravo ne opisuje korake, upiši sql: INSERT INTO job_events (job_id, actor, body) VALUES (<id>, \'agent\', \'Proces firme nije opisan u oglasu.\'), da se ne proverava ponovo.' });
  for (const r of rejMail.results ?? []) issues.push({ job_id: r.id, company: r.company, issue: 'U prepisci postoji mejl koji liči na odbijenicu, a oglas je aktivan.', fix: 'Pročitaj taj mejl; ako jeste odbijenica, update_job status rejected po Postupku. Ako nije, ignoriši.' });
  for (const j of active.results ?? []) {
    if (j.follow_up_on && j.follow_up_on <= today && !j.follow_up_text) issues.push({ job_id: j.id, company: j.company, issue: `Follow-up je dospeo (${j.follow_up_on}), a poruka nije napisana.`, fix: 'Napiši follow-up po Postupku (update_job follow_up_to/subject/text).' });
    if (j.todo && j.todo_due && j.todo_due < today) issues.push({ job_id: j.id, company: j.company, issue: `Zadatak „${j.todo}“ je prošao rok ${j.todo_due}.`, fix: 'Proveri u Gmail-u da li je urađen (pa obriši todo) i navedi ga u rezimeu.' });
    const lines = (j.next_step ?? '').split('\n').map((l) => l.trim()).filter(Boolean);
    const dup = lines.filter((l, i) => lines.indexOf(l) !== i);
    if (dup.length) issues.push({ job_id: j.id, company: j.company, issue: `Dupli red u Sledećem koraku: „${dup[0].slice(0, 80)}“.`, fix: 'update_job next_step bez duplikata (ostali redovi ostaju isti).' });
  }
  return { count: issues.length, issues, note: issues.length ? 'Ispravi sve što možeš sam, bez pitanja; u rezimeu navedi samo ono što nisi mogao.' : 'Sve je u redu.' };
}
