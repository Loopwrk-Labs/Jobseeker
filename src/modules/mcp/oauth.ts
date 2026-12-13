/**
 * OAuth 2.1 for the MCP connection (13.12.).
 *
 * Why: a tester adds ONE link (…/mcp) in Claude or ChatGPT and clicks „Dozvoli“ in Jobseeker,
 * instead of copying a secret token. Stateless on purpose (no migration, Free plan): codes and
 * tokens are HMAC-signed JSON. A token names the user's database and carries a short hash of that
 * database's mcp_token, so „Novi link“ on the Agent page revokes every OAuth token too.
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

type Claims = { t: 'code' | 'access' | 'refresh'; k: string; v: string; exp: number; cc?: string; ru?: string; cid?: string };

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

/** Only the AI apps we support may receive codes (plus localhost for desktop and CLI clients). */
export function allowedRedirect(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname)) return true;
    if (u.protocol !== 'https:') return false;
    return /(^|\.)(claude\.ai|claude\.com|anthropic\.com|chatgpt\.com|openai\.com)$/.test(u.hostname);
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
  return sign(main, { t: 'code', k: dbKey, v: await fingerprint(db), exp: Math.floor(Date.now() / 1000) + 600, cc: codeChallenge, ru: redirectUri, cid: clientId });
}

const ACCESS_TTL = 30 * 86400;
const REFRESH_TTL = 365 * 86400;

async function pair(main: D1Database, k: string, v: string) {
  const now = Math.floor(Date.now() / 1000);
  return {
    access_token: await sign(main, { t: 'access', k, v, exp: now + ACCESS_TTL }),
    refresh_token: await sign(main, { t: 'refresh', k, v, exp: now + REFRESH_TTL }),
    token_type: 'Bearer',
    expires_in: ACCESS_TTL,
    scope: 'jobseeker',
  };
}

export async function tokenExchange(env: Env, main: D1Database, form: Record<string, string>): Promise<{ status: number; body: Record<string, unknown> }> {
  const bad = (error: string, d?: string) => ({ status: 400, body: { error, ...(d ? { error_description: d } : {}) } });
  if (form.grant_type === 'authorization_code') {
    const c = await verify(main, form.code, 'code');
    if (!c) return bad('invalid_grant', 'Kod je istekao ili nije ispravan.');
    if (form.redirect_uri && form.redirect_uri !== c.ru) return bad('invalid_grant', 'redirect_uri se ne poklapa.');
    const challenge = b64u(await sha256(String(form.code_verifier ?? '')));
    if (!form.code_verifier || challenge !== c.cc) return bad('invalid_grant', 'PKCE provera nije prošla.');
    const db = dbFor(env, c.k);
    if (!db || (await fingerprint(db)) !== c.v) return bad('invalid_grant');
    return { status: 200, body: await pair(main, c.k, c.v) };
  }
  if (form.grant_type === 'refresh_token') {
    const c = await verify(main, form.refresh_token, 'refresh');
    const db = c ? dbFor(env, c.k) : null;
    if (!c || !db || (await fingerprint(db)) !== c.v) return bad('invalid_grant', 'Veza je ugašena; poveži ponovo.');
    return { status: 200, body: await pair(main, c.k, c.v) };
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
