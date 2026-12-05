import type { Env } from '../types';

/** Binding names of the testers' databases, one per invited user. 'DB' is the owner's main database. */
export const TENANT_DBS = ['DB_U1', 'DB_U2', 'DB_U3', 'DB_U4'] as const;
export type TenantKey = 'DB' | (typeof TENANT_DBS)[number];

export function isTenantKey(v: unknown): v is TenantKey {
  return v === 'DB' || (TENANT_DBS as readonly string[]).includes(String(v));
}

/** The database for a binding name, or null if this deployment does not have it (never falls back to the owner's). */
export function dbFor(env: Env, key: string): D1Database | null {
  if (key === 'DB') return env.DB;
  if (!isTenantKey(key)) return null;
  return ((env as unknown as Record<string, D1Database | undefined>)[key]) ?? null;
}

/** Every database that exists in this deployment: the owner's first, then the testers'. */
export function allDbs(env: Env): { key: TenantKey; db: D1Database }[] {
  const out: { key: TenantKey; db: D1Database }[] = [{ key: 'DB', db: env.DB }];
  for (const k of TENANT_DBS) {
    const db = dbFor(env, k);
    if (db) out.push({ key: k, db });
  }
  return out;
}
