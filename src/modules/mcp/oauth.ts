/**
 * OAuth 2.1 for the MCP connection (13.12.).
 *
 * Why: a tester adds ONE link (…/mcp) in Claude or ChatGPT and clicks „Dozvoli“ in Jobseeker,
 * instead of copying a secret token. Codes and tokens are HMAC-signed JSON, so there is no token table.
 * A token names the user's database and carries a short hash of that database's mcp_token, so „Novi link“
 * on the Agent page revokes every OAuth token too.
 *
 * Two things must be remembered, as rows in the owner's app_settings (25.12.):
 * - oauth_code:<id>   a code that was already exchanged (works once);
 * - oauth_chain:<id>  the newest refresh token used in one connection. Every refresh returns the next token of the
 *   chain and older ones stop working. The current one may be repeated until its successor is used, so a lost
 *   response or two parallel refreshes do not cut the user's agent off.
 */
import type { Env } from '../../types';
import { dbFor } from '../../lib/tenant';

const enc = new TextEncoder();
const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
export const randomToken = (n = 24) => b64u(crypto.getRandomValues(new Uint8Array(n)));

async function sha256(s: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}

/** Signing key, kept in the owner's database (never readable through the sql tool). */
async function signingKey(main: D1Database): Promise<CryptoKey> {
  let row = await main.prepare("SELECT value FROM app_settings WHERE key = 'oauth_key'").first<{ value: string }>();
  if (!row) {
    await main.prepare("INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES ('oauth_key', ?, datetime('now'))").bind(randomToken(32)).run();
    row = await main.prepare("SELECT value FROM app_settings WHERE key = 'oauth_key'").first<{ value: string }>();
  }
  return crypto.subtle.importKey('raw', enc.encode(row!.value), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

/** k = database, v = its fingerprint, id = one-time id of a code or the chain of a refresh token, n = place in that chain. */
type Claims = { t: 'code' | 'access' | 'refresh' | 'form'; k: string; v: string; exp: number; cc?: string; ru?: string; cid?: string; id?: string; n?: number };
const nowS = () => Math.floor(Date.now() / 1000);

async function sign(main: D1Database, c: Claims): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(c)));
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', await signingKey(main), enc.encode(body)));
  return `${body}.${b64u(mac)}`;
}

async function verify(main: D1Database, tok: string, t: Claims['t']): Promise<Claims | null> {
  const [body, mac] = String(tok ?? '').split('.');
  if (!body || !mac) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await signingKey(main), fromB64u(mac), enc.encode(body));
    if (!ok) return null;
    const c = JSON.parse(new TextDecoder().decode(fromB64u(body))) as Claims;
    if (c.t !== t || !(c.exp > Date.now() / 1000)) return null;
    return c;
  } catch {
    return null;
  }
}

/** The database's mcp_token (created if missing) and its short fingerprint. */
export async function ensureMcpToken(db: D1Database): Promise<string> {
  let row = await db.prepare("SELECT value FROM app_settings WHERE key = 'mcp_token'").first<{ value: string }>();
  if (!row) {
    await db.prepare("INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES ('mcp_token', ?, datetime('now'))").bind(randomToken()).run();
    row = await db.prepare("SELECT value FROM app_settings WHERE key = 'mcp_token'").first<{ value: string }>();
  }
  return row!.value;
}
async function fingerprint(db: D1Database): Promise<string> {
  return b64u((await sha256(await ensureMcpToken(db))).slice(0, 9));
}

/**
 * Only the AI apps we support may receive codes, on the exact hosts they document (never any subdomain):
 * Claude claude.ai/api/mcp/auth_callback (claude.com announced), ChatGPT chatgpt.com/connector…, and platform.openai.com.
 * Any port of localhost stays open for programs on the user's own computer (Claude Code).
 */
const REDIRECT_HOSTS = ['claude.ai', 'claude.com', 'chatgpt.com', 'platform.openai.com'];
export const isLocalRedirect = (uri: string) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(uri);
export function allowedRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.username || u.password) return false;
    if (u.protocol === 'http:') return isLocalRedirect(u.href);
    return u.protocol === 'https:' && !u.port && REDIRECT_HOSTS.includes(u.hostname);
  } catch {
    return false;
  }
}

export function metadata(origin: string) {
  return {
    resource: {
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      bearer_methods_supported: ['header'],
      resource_name: 'Jobseeker',
    },
    server: {
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      scopes_supported: ['jobseeker'],
    },
  };
}

/** Code for the signed-in user's database, after „Dozvoli“. */
export async function issueCode(env: Env, main: D1Database, dbKey: string, codeChallenge: string, redirectUri: string, clientId: string): Promise<string> {
  const db = dbFor(env, dbKey);
  if (!db) throw new Error('Baza nije dostupna.');
  return sign(main, { t: 'code', k: dbKey, v: await fingerprint(db), exp: nowS() + 600, cc: codeChallenge, ru: redirectUri, cid: clientId, id: randomToken(12) });
}

/** „Dozvoli“ works only from the page we showed to this session, for exactly this request. */
export interface ConsentRequest { client_id: string; redirect_uri: string; state: string; code_challenge: string }
const consentHash = async (p: ConsentRequest) => b64u(await sha256(JSON.stringify([p.client_id, p.redirect_uri, p.state, p.code_challenge])));
export async function consentToken(main: D1Database, session: string, p: ConsentRequest): Promise<string> {
  return sign(main, { t: 'form', k: b64u(await sha256(session)), v: await consentHash(p), exp: nowS() + 3600 });
}
export async function consentValid(main: D1Database, token: string, session: string, p: ConsentRequest): Promise<boolean> {
  const c = await verify(main, token, 'form');
  return !!c && c.k === b64u(await sha256(session)) && c.v === (await consentHash(p));
}

/** True only for the first exchange of a code. */
async function claimCode(main: D1Database, id: string): Promise<boolean> {
  const [r] = await main.batch([
    main.prepare("INSERT OR IGNORE INTO app_settings (key, value, updated_at) VALUES (?, '1', datetime('now'))").bind(`oauth_code:${id}`),
    main.prepare("DELETE FROM app_settings WHERE (key GLOB 'oauth_code:*' AND updated_at < datetime('now', '-1 hour')) OR (key GLOB 'oauth_chain:*' AND updated_at < datetime('now', '-366 days'))"),
  ]);
  return r.meta.changes === 1;
}
/** Marks the n-th refresh token of a chain as used; false when a newer one was already used. */
async function useRefresh(main: D1Database, id: string, n: number): Promise<boolean> {
  const r = await main
    .prepare(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      WHERE CAST(app_settings.value AS INTEGER) <= CAST(excluded.value AS INTEGER)`)
    .bind(`oauth_chain:${id}`, String(n))
    .run();
  return r.meta.changes === 1;
}

const ACCESS_TTL = 86400; // the AI app renews it by itself with the refresh token
const REFRESH_TTL = 365 * 86400;

async function pair(main: D1Database, { k, v, cid, id }: Claims, n: number) {
  const now = nowS();
  return {
    access_token: await sign(main, { t: 'access', k, v, exp: now + ACCESS_TTL }),
    refresh_token: await sign(main, { t: 'refresh', k, v, exp: now + REFRESH_TTL, cid, id, n }),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL,
    scope: 'jobseeker',
  };
}

export async function tokenExchange(env: Env, main: D1Database, form: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
  const bad = (error: string, d?: string) => ({ status: 400, body: { error, ...(d ? { error_description: d } : {}) } });
  if (form.grant_type === 'authorization_code') {
    const c = await verify(main, form.code, 'code');
    if (!c?.id) return bad('invalid_grant', 'Kod je istekao ili nije ispravan.');
    if (c.cid && form.client_id !== c.cid) return bad(form.client_id ? 'invalid_grant' : 'invalid_request', form.client_id ? 'Kod je izdat drugoj aplikaciji.' : 'Fali client_id.');
    // Checked when sent. OAuth 2.1 (section 10.2) dropped it from this request, so a client may leave it out; PKCE does the job.
    if (form.redirect_uri && form.redirect_uri !== c.ru) return bad('invalid_grant', 'redirect_uri se ne poklapa.');
    const challenge = b64u(await sha256(String(form.code_verifier ?? '')));
    if (!form.code_verifier || challenge !== c.cc) return bad('invalid_grant', 'PKCE provera nije prošla.');
    const db = dbFor(env, c.k);
    if (!db || (await fingerprint(db)) !== c.v) return bad('invalid_grant');
    if (!(await claimCode(main, c.id))) return bad('invalid_grant', 'Kod je već iskorišćen; poveži ponovo.');
    return { status: 200, body: await pair(main, c, 1) };
  }
  if (form.grant_type === 'refresh_token') {
    const c = await verify(main, form.refresh_token, 'refresh');
    const db = c ? dbFor(env, c.k) : null;
    if (!c?.id || !c.n || !db || (await fingerprint(db)) !== c.v) return bad('invalid_grant', 'Veza je ugašena; poveži ponovo.');
    if (c.cid && form.client_id && form.client_id !== c.cid) return bad('invalid_grant', 'Token je izdat drugoj aplikaciji.');
    if (!(await useRefresh(main, c.id, c.n))) return bad('invalid_grant', 'Token je već zamenjen novijim; poveži ponovo.');
    return { status: 200, body: await pair(main, c, c.n + 1) };
  }
  return bad('unsupported_grant_type');
}

/** Database for a Bearer access token, or null. */
export async function dbForBearer(env: Env, header: string | undefined): Promise<{ key: string; db: D1Database } | null> {
  const m = String(header ?? '').match(/^Bearer\s+(\S+)$/i);
  if (!m) return null;
  const c = await verify(env.MAIN ?? env.DB, m[1], 'access');
  const db = c ? dbFor(env, c.k) : null;
  if (!c || !db || (await fingerprint(db)) !== c.v) return null;
  return { key: c.k, db };
}
