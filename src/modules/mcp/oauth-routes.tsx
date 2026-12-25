import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Door } from '../../views/layout';
import { getSessionCookie } from '../auth/session';
import { allowedRedirect, consentToken, consentValid, isLocalRedirect, issueCode, metadata, randomToken, tokenExchange } from './oauth';

type Vars = { user: SessionUser | null };
export const oauthRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version', 'access-control-allow-methods': 'GET, POST, OPTIONS' };
const origin = (url: string) => new URL(url).origin;

oauthRoutes.options('/oauth/*', (c) => c.body(null, 204, cors));
oauthRoutes.options('/.well-known/*', (c) => c.body(null, 204, cors));

for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
  oauthRoutes.get(p, (c) => c.json(metadata(origin(c.req.url)).resource, 200, cors));
}
for (const p of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/mcp', '/.well-known/openid-configuration']) {
  oauthRoutes.get(p, (c) => c.json(metadata(origin(c.req.url)).server, 200, cors));
}

// Dynamic client registration: stateless, every AI app gets its own client_id; redirect URIs are checked at /authorize.
oauthRoutes.post('/oauth/register', async (c) => {
  let b: Record<string, unknown> = {};
  try { b = await c.req.json(); } catch { /* empty body */ }
  const uris = Array.isArray(b.redirect_uris) ? (b.redirect_uris as unknown[]).map(String) : [];
  if (!uris.length || !uris.every(allowedRedirect)) return c.json({ error: 'invalid_redirect_uri', error_description: 'Podržani su Claude i ChatGPT.' }, 400, cors);
  return c.json({
    client_id: `js_${randomToken(12)}`,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: String(b.client_name ?? 'AI'),
    redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }, 201, cors);
});

function appName(redirect: string): string {
  const h = new URL(redirect).hostname;
  if (/claude|anthropic/.test(h)) return 'Claude';
  if (/chatgpt|openai/.test(h)) return 'ChatGPT';
  return isLocalRedirect(redirect) ? 'Program na ovom računaru' : 'Tvoj AI';
}

const Page = ({ title, children }: { title: string; children?: any }) => <Door title={title}><section class="door-card">{children}</section></Door>;

function readParams(q: (k: string) => string | undefined) {
  return {
    response_type: q('response_type') ?? '',
    client_id: q('client_id') ?? '',
    redirect_uri: q('redirect_uri') ?? '',
    state: q('state') ?? '',
    code_challenge: q('code_challenge') ?? '',
    code_challenge_method: q('code_challenge_method') ?? '',
  };
}
function checkParams(p: ReturnType<typeof readParams>): string | null {
  if (!allowedRedirect(p.redirect_uri)) return 'Ova aplikacija nije podržana (dozvoljeni su Claude i ChatGPT).';
  if (p.response_type !== 'code') return 'Neispravan zahtev (response_type).';
  if (!p.code_challenge || p.code_challenge_method !== 'S256') return 'Neispravan zahtev (PKCE).';
  return null;
}

oauthRoutes.get('/oauth/authorize', async (c) => {
  const user = c.get('user');
  if (!user) {
    // Come back here after sign-in.
    const back = c.req.path + '?' + new URL(c.req.url).searchParams.toString();
    c.header('set-cookie', `js_next=${encodeURIComponent(back)}; Path=/; Max-Age=900; SameSite=Lax; Secure; HttpOnly`);
    return c.redirect('/login');
  }
  const p = readParams((k) => c.req.query(k));
  const err = checkParams(p);
  if (err) return c.html('<!doctype html>' + <Page title="Veza"><div class="error-box">{err}</div></Page>, 400);
  const app = appName(p.redirect_uri);
  const form = await consentToken(c.env.MAIN ?? c.env.DB, getSessionCookie(c) ?? '', p);
  return c.html(
    '<!doctype html>' +
      (
        <Page title="Dozvoli vezu">
          <h1>{app} traži pristup tvom Jobseekeru</h1>
          <p class="lead">
            Prijavljen si kao <b>{user.name}</b>. {app} će moći da čita tvoja pravila pretrage i profil, upisuje nove oglase i ažurira prijave iz mejlova. Ne može da šalje mejlove ni prijave i ne vidi tuđe podatke.
          </p>
          <p class="faint">
            Posle „Dozvoli“ vraćaš se na <b>{new URL(p.redirect_uri).hostname}</b>.{isLocalRedirect(p.redirect_uri) ? ' Dozvoli samo ako si upravo ti pokrenuo povezivanje na ovom računaru.' : ''}
          </p>
          <form method="post" action="/oauth/authorize">
            {Object.entries({ ...p, form }).map(([k, v]) => <input type="hidden" name={k} value={v} />)}
            <button type="submit" name="decision" value="allow" class="btn btn-go">Dozvoli</button>
            <button type="submit" name="decision" value="deny" class="btn">Odbij</button>
          </form>
        </Page>
      ),
  );
});

oauthRoutes.post('/oauth/authorize', async (c) => {
  const user = c.get('user');
  if (!user) return c.redirect('/login');
  const b = (await c.req.parseBody()) as Record<string, string>;
  const p = readParams((k) => (typeof b[k] === 'string' ? b[k] : undefined));
  const err = checkParams(p);
  if (err) return c.text(err, 400);
  // Not from our page, from another session, or left open for over an hour: show the question again.
  if (!(await consentValid(c.env.MAIN ?? c.env.DB, String(b.form ?? ''), getSessionCookie(c) ?? '', p))) return c.redirect(`/oauth/authorize?${new URLSearchParams(p)}`, 303);
  const to = new URL(p.redirect_uri);
  if (p.state) to.searchParams.set('state', p.state);
  if (b.decision !== 'allow') {
    to.searchParams.set('error', 'access_denied');
    return c.redirect(to.toString());
  }
  const main = c.env.MAIN ?? c.env.DB;
  const code = await issueCode(c.env, main, user.db || 'DB', p.code_challenge, p.redirect_uri, p.client_id);
  to.searchParams.set('code', code);
  await c.env.DB.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('ai_connected_at', datetime('now'), datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").run();
  await c.env.DB.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('ai_app', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(appName(p.redirect_uri)).run();
  return c.redirect(to.toString());
});

oauthRoutes.post('/oauth/token', async (c) => {
  let form: Record<string, string> = {};
  const ct = c.req.header('content-type') ?? '';
  try {
    form = ct.includes('json') ? await c.req.json() : (Object.fromEntries(Object.entries(await c.req.parseBody()).map(([k, v]) => [k, String(v)])) as Record<string, string>);
  } catch { /* empty */ }
  // A client may name itself in the Basic header instead of the form (RFC 6749, section 2.3.1).
  const basic = /^Basic\s+(\S+)$/i.exec(c.req.header('authorization') ?? '');
  if (basic && !form.client_id) { try { form.client_id = decodeURIComponent(atob(basic[1]).split(':')[0]); } catch { /* not ours */ } }
  const r = await tokenExchange(c.env, c.env.MAIN ?? c.env.DB, form); // signing key lives in the owner's DB, whoever calls
  return c.json(r.body, r.status as 200 | 400, { ...cors, 'cache-control': 'no-store' });
});
