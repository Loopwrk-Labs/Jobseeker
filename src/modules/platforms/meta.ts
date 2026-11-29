import type { PlatformRow } from '../../types';

type Kind = PlatformRow['kind'];
type Account = PlatformRow['account'];
type Login = PlatformRow['login'];
type Access = PlatformRow['access'];
type Result = NonNullable<PlatformRow['last_result']>;

export const KINDS: Kind[] = ['api', 'board', 'freelance', 'fractional', 'expert', 'community', 'ats'];
export const KIND_LABEL: Record<Kind, string> = {
  api: 'API i feedovi',
  board: 'Job boardovi',
  freelance: 'Freelance platforme',
  fractional: 'Fractional i interim',
  expert: 'Ekspertske mreže',
  community: 'Zajednice',
  ats: 'ATS (provera originala)',
};

export const ACCOUNTS: Account[] = ['active', 'verify', 'pending', 'none', 'excluded'];
export const ACCOUNT_LABEL: Record<Account, string> = {
  active: 'Nalog aktivan',
  verify: 'Treba potvrda',
  pending: 'Prijava u toku',
  none: 'Nema naloga',
  excluded: 'Ne koristi se',
};
export const ACCOUNT_TONE: Record<Account, Tone> = { active: 'ok', verify: 'warn', pending: 'info', none: 'off', excluded: 'bad' };

export const LOGINS: Login[] = ['yes', 'no', 'expired', 'unknown'];
export const LOGIN_LABEL: Record<Login, string> = {
  yes: 'Ulogovan',
  no: 'Nije ulogovan',
  expired: 'Sesija istekla',
  unknown: 'Nepoznato',
};
export const LOGIN_TONE: Record<Login, Tone> = { yes: 'ok', no: 'off', expired: 'warn', unknown: 'off' };

export const ACCESSES: Access[] = ['public', 'api', 'session', 'partial', 'blocked', 'unknown'];
export const ACCESS_LABEL: Record<Access, string> = {
  public: 'Javno',
  api: 'API / feed',
  session: 'Samo uz sesiju',
  partial: 'Delimično',
  blocked: 'Blokirano',
  unknown: 'Nepoznato',
};
export const ACCESS_DESC: Record<Access, string> = {
  public: 'Agent čita oglase bez naloga.',
  api: 'Agent čita preko javnog API-ja ili RSS-a.',
  session: 'Oglasi se vide samo kad si ulogovan u Claude browseru.',
  partial: 'Radi, ali povremeno blokira (Cloudflare, limit) ili pokazuje samo deo.',
  blocked: 'Agent ne može da pristupi.',
  unknown: 'Još nije provereno.',
};
export const ACCESS_TONE: Record<Access, Tone> = { public: 'ok', api: 'ok', session: 'info', partial: 'warn', blocked: 'bad', unknown: 'off' };

export const RESULT_LABEL: Record<Result, string> = { ok: 'OK', empty: 'Bez rezultata', blocked: 'Blokirano', error: 'Greška' };
export const RESULT_TONE: Record<Result, Tone> = { ok: 'ok', empty: 'off', blocked: 'bad', error: 'bad' };

export const PRIORITY_LABEL: Record<number, string> = { 1: 'Glavni', 2: 'Redovan', 3: 'Dopuna' };

export type Tone = 'ok' | 'warn' | 'bad' | 'info' | 'off';

/** Agent can actually read this platform right now. */
export function agentCanRead(p: PlatformRow): 'yes' | 'no' | 'maybe' {
  if (p.account === 'excluded' || p.access === 'blocked') return 'no';
  if (p.access === 'session') return p.login === 'yes' ? 'yes' : 'no';
  if (p.access === 'public' || p.access === 'api') return p.last_result === 'blocked' || p.last_result === 'error' ? 'maybe' : 'yes';
  return 'maybe';
}

const DAY = 86_400_000;

/** Short reasons this platform needs Alex's attention (empty = fine). */
export function attention(p: PlatformRow, now = Date.now()): string[] {
  const out: string[] = [];
  if (p.account === 'excluded') return out;
  if (p.account === 'verify') out.push('Potvrdi nalog (mejl ili aktivacija).');
  if (p.login === 'expired') out.push('Sesija je istekla. Uloguj se ponovo u Claude browseru.');
  if (p.in_search && p.access === 'session' && p.login !== 'yes' && p.login !== 'expired')
    out.push('Agent ne vidi oglase dok nisi ulogovan u Claude browseru.');
  if (p.in_search && p.access === 'blocked') out.push('Agent je blokiran.');
  if (p.in_search && (p.last_result === 'blocked' || p.last_result === 'error'))
    out.push(`Poslednja provera: ${RESULT_LABEL[p.last_result]}${p.last_note ? ` (${p.last_note})` : ''}.`);
  if (p.in_search && p.last_checked_at) {
    const t = Date.parse(p.last_checked_at.replace(' ', 'T') + (p.last_checked_at.endsWith('Z') ? '' : 'Z'));
    if (!Number.isNaN(t) && now - t > 7 * DAY) out.push('Agent nije proverio ovu platformu više od 7 dana.');
  }
  return out;
}

export function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const s = String(v ?? '');
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
}
