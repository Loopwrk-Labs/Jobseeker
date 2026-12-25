// "Plan pokretanja": which platforms the next search run checks. Checking all 60+ every time is not possible, so
// the main ones and the ones that brought a job recently are searched every run, and the rest take turns,
// the ones checked longest ago first. It is part of read_rules 'groups', so every agent gets it.

export interface PlanPlatform {
  name: string;
  priority: number;
  access: string;
  account: string;
  login: string;
  notes: string | null;
  last_checked_at: string | null;
  last_job: string | null;
}

export const RECENT_DAYS = 21;
export const ROTATE_ALL = 6; // taking turns, readable by every agent
export const ROTATE_SIGNED_IN = 3; // taking turns, readable only with the signed-in browser

/** Needs the browser the user is signed in to (the MacBook agent): the cloud agent skips these. */
export const signedInOnly = (p: Pick<PlanPlatform, 'access' | 'login' | 'notes'>) =>
  p.access === 'session' || p.login === 'yes' || p.login === 'expired' || /^\s*SAMO MacBook/i.test(p.notes ?? '');

const readable = (p: PlanPlatform) =>
  p.account !== 'excluded' && p.access !== 'blocked' && !(p.access === 'session' && p.login !== 'yes');

export function buildRunPlan(rows: PlanPlatform[], now = new Date()) {
  const cut = new Date(now.getTime() - RECENT_DAYS * 86400000).toISOString().slice(0, 19).replace('T', ' ');
  const can = rows.filter(readable);
  const isCore = (p: PlanPlatform) => p.priority === 1 || (p.last_job ?? '') >= cut;
  const core = can.filter(isCore);
  const rest = can
    .filter((p) => !isCore(p))
    .sort((a, b) => (a.last_checked_at ?? '').localeCompare(b.last_checked_at ?? '') || a.priority - b.priority || a.name.localeCompare(b.name));
  return {
    core: core.filter((p) => !signedInOnly(p)),
    next: rest.filter((p) => !signedInOnly(p)).slice(0, ROTATE_ALL),
    coreSignedIn: core.filter(signedInOnly),
    nextSignedIn: rest.filter(signedInOnly).slice(0, ROTATE_SIGNED_IN),
    /** signed-in platforms that cannot be read until the user logs in again */
    needsLogin: rows.filter((p) => p.account !== 'excluded' && p.access === 'session' && p.login !== 'yes'),
  };
}

const names = (l: PlanPlatform[]) => (l.length ? l.map((p) => p.name).join(', ') : '—');

export function runPlanText(rows: PlanPlatform[], now = new Date()): string {
  if (!rows.length) return '';
  const p = buildRunPlan(rows, now);
  return [
    '===== Plan pokretanja =====',
    'Ovde piše KOJE platforme proveravaš u ovom pokretanju. Ima prednost nad tekstom zadatka i starijim pravilima („sve platforme sa last_result ok/empty“, „samo ponedeljkom“). Broj upita piše u karticama grupa. Ostale platforme ovaj put preskoči; to nije greška.',
    '',
    'Svi agenti:',
    `- Stalne: ${names(p.core)}`,
    `- Na redu: ${names(p.next)}`,
    ...(p.coreSignedIn.length || p.nextSignedIn.length
      ? [
          '',
          'Samo agent sa browserom u kome je korisnik prijavljen (MacBook). Agent bez njega ih ne otvara i ne zove platform_checked za njih:',
          `- Stalne: ${names(p.coreSignedIn)}`,
          `- Na redu: ${names(p.nextSignedIn)}`,
        ]
      : []),
    ...(p.needsLogin.length ? ['', `Čekaju prijavu korisnika (preskoči, navedi u rezimeu): ${names(p.needsLogin)}`] : []),
    '',
    'Za svaku proverenu platformu pozovi platform_checked (i kad je blokirana), da sledeći plan ide na sledeće.',
  ].join('\n');
}
