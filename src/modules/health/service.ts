import { getConfig } from '../fathom/service';
import { sendPush } from '../push/service';

/**
 * Health of the outside connections shown on Agent → Veze.
 * ok = radi, warn = traži pažnju, err = veza je pukla, off = nije podešeno (bez upozorenja).
 */
export type HealthState = 'ok' | 'warn' | 'err' | 'off';
export interface Health { state: HealthState; msg: string; at: string }
export type HealthMap = Record<'gmail' | 'calendar' | 'fathom', Health>;

const KEY = 'conn_health';
const LABEL = { gmail: 'Gmail', calendar: 'Google Calendar', fathom: 'Fathom' } as const;

async function setting(db: D1Database, key: string): Promise<string | null> {
  return (await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
}
async function put(db: D1Database, key: string, value: string) {
  await db
    .prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(key, value)
    .run();
}

async function timed(url: string, init: RequestInit = {}, ms = 8000): Promise<Response> {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: ac.signal, redirect: 'follow' });
  } finally {
    clearTimeout(t);
  }
}

async function checkGmail(db: D1Database, now: string): Promise<Health> {
  let cfg: { url?: string; secret?: string } = {};
  try { cfg = JSON.parse((await setting(db, 'gmail_bridge')) ?? '{}'); } catch { cfg = {}; }
  if (!cfg.url) return { state: 'off', msg: 'Nije podešeno. Bez ovoga dugme „Učitaj mejlove“ na oglasu ne radi.', at: now };
  // A query that matches nothing: cheap, but proves the script runs and the secret is right.
  const url = `${cfg.url}?key=${encodeURIComponent(cfg.secret ?? '')}&q=${encodeURIComponent('from:healthcheck@jobseeker.invalid')}&threads=`;
  try {
    const r = await timed(url);
    const j = (await r.json().catch(() => null)) as { messages?: unknown[]; error?: string } | null;
    if (j && Array.isArray(j.messages)) return { state: 'ok', msg: 'Povezano. Gmail most odgovara.', at: now };
    if (j?.error) return { state: 'err', msg: `Gmail most vraća grešku: ${String(j.error).slice(0, 120)}. Proveri Apps Script i tajni ključ.`, at: now };
    return { state: 'err', msg: `Gmail most ne odgovara kako treba (HTTP ${r.status}). Možda je Apps Script ponovo objavljen pod novim linkom.`, at: now };
  } catch {
    return { state: 'err', msg: 'Gmail most ne odgovara (isteklo vreme ili nema veze). Otvori Gmail vezu i proveri link.', at: now };
  }
}

async function checkCalendar(db: D1Database, now: string): Promise<Health> {
  const last = await setting(db, 'ics_last_fetch');
  if (!last) return { state: 'warn', msg: 'Google još nije povukao kalendar. Dodaj link ispod u Google Calendar (Other calendars → From URL).', at: now };
  const hours = Math.floor((Date.now() - new Date(last).getTime()) / 3600e3);
  if (hours > 72) return { state: 'warn', msg: `Google nije povukao kalendar ${Math.floor(hours / 24)} dana. Proveri da li je link i dalje dodat u Google Calendar.`, at: now };
  return { state: 'ok', msg: `Povezano. Google je poslednji put povukao kalendar pre ${hours < 1 ? 'manje od sat' : `${hours} h`}.`, at: now };
}

async function checkFathom(db: D1Database, now: string): Promise<Health> {
  const cfg = await getConfig(db);
  if (!cfg) return { state: 'off', msg: 'Nije povezano. Opciono: snimci i rezimei intervjua stižu sami kad se poveže.', at: now };
  try {
    const r = await timed('https://api.fathom.ai/external/v1/meetings?limit=1', { headers: { 'X-Api-Key': cfg.apiKey } });
    if (r.ok) return { state: 'ok', msg: 'Povezano. Fathom API prihvata ključ.', at: now };
    if (r.status === 401 || r.status === 403) return { state: 'err', msg: 'Fathom odbija API ključ. Napravi novi ključ u Fathom-u i poveži ponovo.', at: now };
    return { state: 'warn', msg: `Fathom trenutno ne odgovara kako treba (HTTP ${r.status}). Proveravam ponovo za sat.`, at: now };
  } catch {
    return { state: 'warn', msg: 'Fathom trenutno nije dostupan. Proveravam ponovo za sat.', at: now };
  }
}

export async function readHealth(db: D1Database): Promise<Partial<HealthMap>> {
  try { return JSON.parse((await setting(db, KEY)) ?? '{}'); } catch { return {}; }
}

/** Runs all checks, stores them, and pushes a notification when a connection newly needs attention. */
export async function runHealth(db: D1Database, opts: { notify: boolean } = { notify: true }): Promise<HealthMap> {
  const now = new Date().toISOString();
  const [gmail, calendar, fathom] = await Promise.all([checkGmail(db, now), checkCalendar(db, now), checkFathom(db, now)]);
  const next: HealthMap = { gmail, calendar, fathom };
  const prev = await readHealth(db);
  await put(db, KEY, JSON.stringify(next));
  if (opts.notify) {
    for (const k of Object.keys(next) as (keyof HealthMap)[]) {
      const was = prev[k]?.state;
      const is = next[k].state;
      if (was && was !== is && (is === 'warn' || is === 'err')) {
        await sendPush(db, {
          title: `${LABEL[k]}: ${is === 'err' ? 'veza je pukla' : 'traži pažnju'}`,
          body: next[k].msg,
          url: '/veze',
          tag: `health-${k}`,
        }).catch(() => null);
      }
    }
  }
  return next;
}

/** From the 15-minute cron: at most once an hour. */
export async function maybeRunHealth(db: D1Database): Promise<void> {
  const prev = await readHealth(db);
  const last = Object.values(prev).map((h) => h?.at ?? '').sort().pop();
  if (last && Date.now() - new Date(last).getTime() < 55 * 60e3) return;
  await runHealth(db, { notify: true });
}
