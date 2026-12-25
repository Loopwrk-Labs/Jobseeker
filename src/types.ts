export interface Env {
  /** The signed-in user's database. For the owner this is the main database; for a tester, their own. */
  DB: D1Database;
  /** Always the main database (users, sessions, invites). Set by the tenant middleware. */
  MAIN?: D1Database;
  /** Workers AI kept only for onboarding (CV → profile) when a tester is signed in. */
  AI_ONBOARD?: Ai;
  DB_U1?: D1Database;
  DB_U2?: D1Database;
  DB_U3?: D1Database;
  DB_U4?: D1Database;
  ASSETS: Fetcher;
  AI?: Ai; // Workers AI (free daily allocation): speech-to-text for voice notes
}

export type Role = 'admin' | 'member';
export type Theme = 'auto' | 'light' | 'dark';

export interface SessionUser {
  id: number;
  email: string;
  name: string;
  role: Role;
  theme: Theme;
  leads_view: string | null;
  /** Binding name of this user's database ('DB' = owner). */
  db: string;
  /** Set when the owner is viewing this account („Uđi kao“): who, and whether edits are on. */
  imp?: { by: number; byName: string; edit: boolean; session: string };
  /** The user's search groups (for the sidebar); filled on page requests. */
  groups?: { id: string; name: string }[];
  /** Current page (path, plus ?grp= on the job list) and search text: the header marks the page and keeps the query. */
  at?: string;
  q?: string;
}

export type JobStatus = 'review' | 'ready' | 'applied' | 'interview' | 'offer' | 'rejected';
export type JobLevel = 'head' | 'mid';
export type JobSource = 'agent' | 'manual' | 'gmail' | 'import';

export const STATUSES: JobStatus[] = ['review', 'ready', 'applied', 'interview', 'offer', 'rejected'];
export const STATUS_LABEL: Record<JobStatus, string> = {
  review: 'Za pregled',
  ready: 'Spremno za slanje',
  applied: 'Poslato',
  interview: 'Intervju',
  offer: 'Ponuda',
  rejected: 'Odbijeno',
};
export const STATUS_DESC: Record<JobStatus, string> = {
  review: 'Agent je našao i proverio oglas. Pogledaj da li ti odgovara.',
  ready: 'Paket za prijavu je spreman. Pregledaj ga i pošalji prijavu sam.',
  applied: 'Prijava je poslata. Čeka se odgovor.',
  interview: 'Pozvan si na razgovor ili test.',
  offer: 'Stigla je ponuda.',
  rejected: 'Odbijenica ili si odustao.',
};
/** Reuse Loopforce's stage colour tokens so the palette stays identical. */
export const STATUS_COLOR: Record<JobStatus, string> = {
  review: 'var(--stage-new)',
  ready: 'var(--stage-proposal)',
  applied: 'var(--stage-contacted)',
  interview: 'var(--stage-qualified)',
  offer: 'var(--stage-won)',
  rejected: 'var(--stage-lost)',
};
export const isStatus = (v: unknown): v is JobStatus => typeof v === 'string' && (STATUSES as string[]).includes(v);

export const LEVEL_LABEL: Record<JobLevel, string> = { head: 'Head/Senior', mid: 'Mid' };
export const isLevel = (v: unknown): v is JobLevel => v === 'head' || v === 'mid';

export const SOURCE_LABEL: Record<JobSource, string> = { agent: 'Agent', manual: 'Ručno', gmail: 'Gmail', import: 'Import' };
export const isSource = (v: unknown): v is JobSource => typeof v === 'string' && v in SOURCE_LABEL;

export interface JobRow {
  id: number;
  company: string;
  title: string;
  level: JobLevel;
  fit: number | null;
  status: JobStatus;
  location: string | null;
  contract_type: string | null;
  domain: string | null;
  url: string | null;
  risks: string | null;
  next_step: string | null;
  notes: string | null;
  source: JobSource;
  found_at: string;
  verified_at: string | null;
  applied_at: string | null;
  follow_up_on: string | null;
  follow_up_to?: string | null;
  follow_up_subject?: string | null;
  follow_up_text?: string | null;
  ml_score?: number | null;
  ml_explain?: string | null;
  ats_score?: number | null;
  salary_min: number | null;
  salary_max: number | null;
  salary_currency: string | null; // EUR | USD | GBP | RSD
  salary_period: string | null; // month | year | hour
  salary_kind: string | null; // gross | net
  cv_version_id: number | null;
  created_at: string;
  updated_at: string;
  trust: 'ok' | 'caution' | 'scam' | null;
  trust_notes: string | null;
  trust_checked_at: string | null;
  stage: 'applied' | 'screen' | 'task' | 'interview' | 'final' | 'offer' | null;
  todo: string | null;
  todo_due: string | null;
  platform_id: number | null;
  description: string | null;
  ats_keywords: string | null;
  cv_tailored: string | null;
  cv_tailored_at: string | null;
  cv_requested_at: string | null;
  process: string | null; // real hiring steps of this company, one per line
  process_at: number | null; // index of the current step
}

export interface EventRow {
  id: number;
  job_id: number;
  actor: string;
  body: string;
  created_at: string;
}

export interface PackageRow {
  id: number;
  job_id: number;
  cover_letter: string | null;
  cv_bullets: string | null;
  answers: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExcludedRow {
  id: number;
  company: string;
  title: string | null;
  reason: string | null;
  url: string | null;
  created_at: string;
  found_at: string | null;
  job_json: string | null;
  hidden: number;
  level: string | null;
}

export interface RunRow {
  id: number;
  started_at: string;
  added: number;
  closed: number;
  updated: number;
  drafts: number;
  unverified: string | null;
  summary: string | null;
}

/** Days after applying until a follow-up is suggested. */
export const FOLLOW_UP_DAYS = 10;

export interface PlatformRow {
  id: number;
  name: string;
  url: string | null;
  search_url: string | null;
  kind: 'api' | 'board' | 'freelance' | 'fractional' | 'expert' | 'ats' | 'community';
  account: 'none' | 'active' | 'verify' | 'pending' | 'excluded';
  login: 'yes' | 'no' | 'expired' | 'unknown';
  access: 'public' | 'api' | 'session' | 'partial' | 'blocked' | 'unknown';
  in_search: number;
  priority: number;
  notes: string | null;
  last_checked_at: string | null;
  last_result: 'ok' | 'empty' | 'blocked' | 'error' | null;
  last_found: number | null;
  last_note: string | null;
  created_at: string;
  updated_at: string;
}
