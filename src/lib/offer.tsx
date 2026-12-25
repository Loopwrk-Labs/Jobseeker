// Ponuda: na tabli nema svoju kolonu, a prvi put kad se vidi pusti se jednokratna animacija (public/ponuda.js).
// Viđene ponude su u app_settings.offers_seen, pa se ne ponavlja ni na drugom uređaju.
import type { JobRow } from '../types';
import { Icon } from '../views/icon';

const KEY = 'offers_seen';
type OfferJob = Pick<JobRow, 'id' | 'company' | 'title' | 'applied_at'>;

export function parseSeen(v: string | null | undefined): number[] {
  try { const a = JSON.parse(v ?? '[]'); return Array.isArray(a) ? a.filter((x): x is number => Number.isInteger(x)) : []; } catch { return []; }
}
const seenOffers = async (db: D1Database) => parseSeen((await db.prepare('SELECT value FROM app_settings WHERE key = ?').bind(KEY).first<{ value: string }>())?.value);

/** Prva ponuda koju korisnik još nije video. Zove se samo kad ponuda postoji, pa bez ponuda nema ni upita. */
export async function unseenOffer<T extends OfferJob>(db: D1Database, offers: T[]): Promise<T | null> {
  if (!offers.length) return null;
  const seen = await seenOffers(db);
  return offers.find((j) => !seen.includes(j.id)) ?? null;
}
export async function markOfferSeen(db: D1Database, id: number): Promise<void> {
  const seen = await seenOffers(db);
  if (seen.includes(id)) return;
  await db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(KEY, JSON.stringify([...seen, id].slice(-200))).run();
}

/** „Od prijave do ponude 23 dana“; bez datuma prijave nema reda. */
export function road(appliedAt: string | null, now = Date.now()): string | null {
  const t = appliedAt ? Date.parse(appliedAt.slice(0, 10) + 'T12:00:00Z') : NaN;
  if (Number.isNaN(t)) return null;
  const d = Math.max(0, Math.round((now - t) / 86400e3));
  return d === 0 ? 'Prijava i ponuda istog dana.' : `Od prijave do ponude ${d} ${d % 10 === 1 && d % 100 !== 11 ? 'dan' : 'dana'}.`;
}

/** Skriveno dok ga ponuda.js ne pusti. `trial` je proba: ništa se ne pamti. */
export function OfferMoment({ j, trial }: { j: OfferJob; trial?: boolean }) {
  const line = trial ? 'Ovo je proba. Prava se pušta jednom, kad ponuda stigne.' : road(j.applied_at);
  return (
    <div class="pon" data-ponuda={trial ? 'proba' : String(j.id)} role="dialog" aria-modal="true" aria-label="Stigla je ponuda" hidden>
      <canvas aria-hidden="true"></canvas>
      <div class="pon-in">
        <div class="pon-m" aria-hidden="true">
          <svg viewBox="0 0 120 120" fill="none" stroke="currentColor"><circle class="pon-r" cx="60" cy="60" r="52" stroke-width="7" pathLength="1" transform="rotate(-90 60 60)" /><circle class="pon-p" cx="60" cy="60" r="18" stroke-width="36" pathLength="1" transform="rotate(-90 60 60)" /></svg>
          <div class="pon-f"><span>Prijava</span><span>Razgovor</span><span>Ponuda</span></div>
        </div>
        <p class="pon-k">Stigla je ponuda</p>
        <h2><span data-pii>{j.company}</span><i class="pon-t"></i></h2>
        <p class="pon-u" data-pii>{j.title}</p>
        {line && <p class="pon-d">{line}</p>}
        <div class="pon-a">
          {!trial && <a href={`/jobs/${j.id}`} class="btn">Otvori oglas</a>}
          <button type="button" class="btn btn-line" data-pon-x><Icon n="x" />Zatvori</button>
        </div>
      </div>
    </div>
  );
}
