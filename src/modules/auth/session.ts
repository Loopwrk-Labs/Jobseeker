import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Env, SessionUser } from '../../types';
import { randomToken } from '../../lib/password';

const COOKIE_NAME = 'js_session';
const SESSION_DAYS = 14;

export async function createSession(db: D1Database, userId: number): Promise<string> {
  const id = randomToken(32);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare('INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)').bind(id, userId, expiresAt).run();
  return id;
}

export async function destroySession(db: D1Database, sessionId: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE id = ?').bind(sessionId).run();
}

/** expires_at is ISO („…T10:00:00.000Z“), so it goes through datetime(): compared as text it was valid until midnight UTC. */
export async function loadSessionUser(db: D1Database, sessionId: string): Promise<SessionUser | null> {
  const row = await db
    .prepare(
      `SELECT u.id, u.email, u.name, u.role, u.theme, u.leads_view, COALESCE(u.db, 'DB') AS db,
              s.impersonator_id AS imp_by, s.can_edit AS imp_edit, o.name AS imp_name
       FROM sessions s JOIN users u ON u.id = s.user_id LEFT JOIN users o ON o.id = s.impersonator_id
       WHERE s.id = ? AND datetime(s.expires_at) > datetime('now')`,
    )
    .bind(sessionId)
    .first<SessionUser & { imp_by: number | null; imp_edit: number | null; imp_name: string | null }>()
    .catch(async () =>
      // Pre migracije 0024 kolone ne postoje: stari upit.
      db.prepare(`SELECT u.id, u.email, u.name, u.role, u.theme, u.leads_view, COALESCE(u.db, 'DB') AS db FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND datetime(s.expires_at) > datetime('now')`).bind(sessionId).first<SessionUser & { imp_by: null; imp_edit: null; imp_name: null }>(),
    );
  if (!row) return null;
  const { imp_by, imp_edit, imp_name, ...user } = row;
  if (imp_by) user.imp = { by: imp_by, byName: imp_name ?? 'vlasnik', edit: !!imp_edit, session: sessionId };
  return user;
}

const IMP_MINUTES = 60;

/** „Uđi kao“: nova sesija za korisnika, sa oznakom ko gleda i povratnom sesijom vlasnika. */
export async function createImpersonation(db: D1Database, ownerId: number, userId: number, returnSession: string): Promise<string> {
  const id = randomToken(32);
  const expiresAt = new Date(Date.now() + IMP_MINUTES * 60 * 1000).toISOString();
  await db.batch([
    db.prepare('INSERT INTO sessions (id, user_id, expires_at, impersonator_id, can_edit, return_session) VALUES (?, ?, ?, ?, 0, ?)').bind(id, userId, expiresAt, ownerId, returnSession),
    db.prepare('INSERT INTO admin_access (owner_id, user_id, session_id) VALUES (?, ?, ?)').bind(ownerId, userId, id),
  ]);
  return id;
}

export function setImpersonationCookie(c: Context, sessionId: string) {
  setCookie(c, COOKIE_NAME, sessionId, { httpOnly: true, secure: true, sameSite: 'Lax', path: '/', maxAge: IMP_MINUTES * 60 });
}

export function setSessionCookie(c: Context, sessionId: string) {
  setCookie(c, COOKIE_NAME, sessionId, {
    httpOnly: true,
    secure: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

export function clearSessionCookie(c: Context) {
  deleteCookie(c, COOKIE_NAME, { path: '/' });
}

export function getSessionCookie(c: Context): string | undefined {
  return getCookie(c, COOKIE_NAME);
}
