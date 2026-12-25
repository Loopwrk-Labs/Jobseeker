// Belgrade wall-clock <-> UTC for <input type="datetime-local"> fields.
const TZ = 'Europe/Belgrade';

function offsetMinutes(utc: Date): number {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, number> = {};
  for (const x of f.formatToParts(utc)) if (x.type !== 'literal') p[x.type] = Number(x.value);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second);
  return Math.round((asUtc - utc.getTime()) / 60000);
}

/** "2026-12-02T15:00" (Belgrade) → "2026-12-02T14:00:00Z", or null. */
export function localToUtc(local: string): string | null {
  const m = String(local ?? '').match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const guess = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  // Two passes: the offset at the guessed instant can differ from the offset at the real one around DST switches.
  const off1 = offsetMinutes(guess);
  const off = offsetMinutes(new Date(guess.getTime() - off1 * 60000));
  const d = new Date(guess.getTime() - off * 60000);
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** "2026-12-02T14:00:00Z" → "2026-12-02T15:00" (Belgrade). */
export function utcToLocal(utc: string | null | undefined): string {
  if (!utc) return '';
  const d = new Date(utc);
  if (Number.isNaN(d.getTime())) return '';
  const l = new Date(d.getTime() + offsetMinutes(d) * 60000);
  return l.toISOString().slice(0, 16);
}

/** "sre 02.12. 15:00" */
export function fmtWhen(utc: string): string {
  const d = new Date(utc);
  if (Number.isNaN(d.getTime())) return utc;
  const f = new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: TZ, weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  return f.format(d).replace(/\s+/g, ' ');
}

const IN_DAY = ['u nedelju', 'u ponedeljak', 'u utorak', 'u sredu', 'u četvrtak', 'u petak', 'u subotu'];
const dayOf = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const clock = (d: Date) => new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(d);
/** „Sutra u 13:00“, „U sredu u 11:00“. */
export function saidWhen(iso: string, now = new Date()): string {
  const d = new Date(iso), days = Math.round((Date.parse(dayOf(d)) - Date.parse(dayOf(now))) / 86400e3);
  const day = days === 0 ? 'Danas' : days === 1 ? 'Sutra' : IN_DAY[new Date(dayOf(d) + 'T12:00:00Z').getUTCDay()].replace(/^u/, 'U');
  return `${day} u ${clock(d)}`;
}
