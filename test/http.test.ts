/** Cela aplikacija kroz app.fetch, sa bazama u memoriji: prijava, veze, „Uđi kao“, OAuth i javni linkovi. */
import { beforeEach, describe, it, expect, vi, afterEach } from 'vitest';
import worker from '../src/index';
import { addJob, freshDb, job, setting } from './helpers/d1';
import { isRobotVisit } from '../src/modules/cv/routes';

const O = 'https://jobseeker.test';
const OWNER_TOKEN = 'vlasnikov-tajni-token-0123456789';
const T1 = 'testerov-tajni-token-01234567890';
let env: any;
const ctx = { waitUntil: (p: Promise<unknown>) => { void p.catch(() => null); }, passThroughOnException() {} } as any;
const call = (path: string, o: { s?: string; form?: Record<string, string>; json?: any; headers?: Record<string, string>; method?: string } = {}) =>
  worker.fetch(new Request(O + path, {
    method: o.method ?? (o.form || o.json ? 'POST' : 'GET'),
    headers: { ...(o.s ? { cookie: `js_session=${o.s}` } : {}), ...(o.json ? { 'content-type': 'application/json' } : {}), ...(o.form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}), ...o.headers },
    body: o.form ? new URLSearchParams(o.form).toString() : o.json ? JSON.stringify(o.json) : undefined,
    redirect: 'manual',
  }) as any, env, ctx) as Promise<Response>;
const cookie = (r: Response) => /js_session=([^;]+)/.exec(r.headers.get('set-cookie') ?? '')?.[1] ?? '';
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString();

beforeEach(async () => {
  const DB = await freshDb();
  const DB_U1 = await freshDb();
  const DB_U2 = await freshDb();
  env = { DB, DB_U1, DB_U2 };
  await DB.batch([
    DB.prepare("INSERT INTO users (id, email, name, password_hash, role, db) VALUES (1, 'vlasnik@x.rs', 'Vlasnik', 'x', 'admin', 'DB'), (2, 'mika@x.rs', 'Mika Test', 'x', 'member', 'DB_U1'), (3, 'zika@x.rs', 'Zika Test', 'x', 'member', 'DB_U2'), (4, 'drugi@x.rs', 'Drugi Admin', 'x', 'admin', 'DB')"),
    DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('sv', 1, ?), ('s1', 2, ?), ('s2', 3, ?)").bind(day(1), day(1), day(1)),
  ]);
  await setting(DB, 'mcp_token', OWNER_TOKEN);
  await setting(DB, 'ics_token', 'vlasnikov-kalendar-token');
  await setting(DB_U1, 'mcp_token', T1);
  for (const d of [DB_U1, DB_U2]) await setting(d, 'onboarding_done', '1');
  await addJob(DB, { company: 'VlasnikovaFirma', url: 'https://a.example/1' });
  await addJob(DB_U1, { company: 'MikinaFirma', url: 'https://a.example/2' });
});
afterEach(() => { vi.useRealTimers(); });

describe('svako vidi samo svoje', () => {
  it('strane i MCP link', async () => {
    const own = await (await call('/jobs', { s: 'sv' })).text();
    const mika = await (await call('/jobs', { s: 's1' })).text();
    const zika = await (await call('/jobs', { s: 's2' })).text();
    expect(own).toContain('VlasnikovaFirma'); expect(own).not.toContain('MikinaFirma');
    expect(mika).toContain('MikinaFirma'); expect(mika).not.toContain('VlasnikovaFirma');
    expect(zika).not.toMatch(/VlasnikovaFirma|MikinaFirma/);
    const rpc = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sql', arguments: { query: 'SELECT company FROM jobs' } } };
    expect(await (await call(`/mcp/${T1}`, { json: rpc })).text()).toMatch(/MikinaFirma/);
    expect(await (await call(`/mcp/${T1}`, { json: rpc })).text()).not.toMatch(/VlasnikovaFirma/);
    expect((await call('/mcp/nepoznat-token-0123456789012345', { json: rpc })).status).toBe(401);
    expect((await call('/users', { s: 's1' })).status).not.toBe(200);
  });
  it('bez prijave: samo prijava', async () => {
    for (const p of ['/', '/jobs', '/veze', '/users']) expect((await call(p)).headers.get('location')).toBe('/login');
    expect((await call('/calendar.ics?t=pogresan-token')).status).not.toBe(200);
    expect((await call('/calendar.ics?t=vlasnikov-kalendar-token')).status).toBe(200);
    expect((await call('/fathom/webhook', { json: { x: 1 } })).status).toBeGreaterThanOrEqual(400);
  });
});

describe('„Uđi kao“', () => {
  const enter = async () => cookie(await call('/users/2/impersonate', { s: 'sv', form: {} }));
  it('tajni linkovi nisu ni na jednoj strani; tester svoj vidi', async () => {
    const s = await enter();
    for (const p of ['/veze', '/agent']) {
      const mine = await (await call(p, { s: 's1' })).text();
      const seen = await (await call(p, { s })).text();
      expect(mine, p).toContain(T1);
      expect(seen, p).toContain('Gledaš kao');
      expect(seen, p).not.toContain(T1);
      expect(seen, p).not.toContain('/agent/mcp/new');
      const ics = (await env.DB_U1.prepare("SELECT value FROM app_settings WHERE key = 'ics_token'").first())?.value;
      if (ics) expect(seen, p).not.toContain(ics);
    }
  });
  it('samo gledanje ne menja ništa', async () => {
    const s = await enter();
    const jid = (await env.DB_U1.prepare('SELECT id FROM jobs').first()).id;
    expect((await call(`/jobs/${jid}/status`, { s, form: { status: 'applied' } })).status).toBe(403);
    expect((await call('/onboarding/skip-cv', { s, form: {} })).status).toBe(403);
    expect((await call('/onboarding/skip-cv', { s })).status).toBe(404);
    await env.DB_U1.prepare('DELETE FROM app_settings WHERE key = ?').bind('onboarding_done').run();
    await call('/onboarding?step=platforme', { s });
    expect(await env.DB_U1.prepare("SELECT 1 AS x FROM app_settings WHERE key = 'onboarding'").first()).toBeNull();
    expect((await job(env.DB_U1, jid)).status).toBe('review');
  });
  it('sa izmenama: posao može, a AI veza, OAuth, Fathom i korisnici nikad', async () => {
    const s = await enter();
    for (const ref of ['nije adresa', 'https://zlo.example/x']) expect((await call('/impersonate/edit', { s, form: {}, headers: { referer: ref } })).headers.get('location')).toBe('/');
    expect((await call('/impersonate/edit', { s, form: {}, headers: { referer: `${O}/materials?tab=answers` } })).headers.get('location')).toBe('/materials?tab=answers');
    const jid = (await env.DB_U1.prepare('SELECT id FROM jobs').first()).id;
    expect((await call(`/jobs/${jid}/status`, { s, form: { status: 'applied' } })).status).toBe(302);
    for (const p of ['/agent/mcp/new', '/fathom/connect', '/fathom/disconnect', '/oauth/authorize', '/users/3/delete', '/push/subscribe']) expect((await call(p, { s, form: {} })).status, p).toBe(403);
    expect((await env.DB_U1.prepare("SELECT value FROM app_settings WHERE key = 'mcp_token'").first()).value).toBe(T1);
  });
  it('ne može u nalog admina, u svoj, ni kad ga traži tester', async () => {
    for (const id of [1, 4, 99]) expect(cookie(await call(`/users/${id}/impersonate`, { s: 'sv', form: {} }))).toBe('');
    expect((await call('/users/3/impersonate', { s: 's1', form: {} })).status).toBe(403);
    expect((await env.DB.prepare('SELECT count(*) AS n FROM admin_access').first()).n).toBe(0);
  });
  it('traje jedan sat, i istog dana', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const s = await enter();
    expect(await (await call('/jobs', { s })).text()).toContain('Gledaš kao');
    await env.DB.prepare("UPDATE sessions SET expires_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 minute') WHERE id = ?").bind(s).run();
    expect((await call('/jobs', { s })).headers.get('location')).toBe('/login');
  });
});

const b64u = (b: ArrayBuffer) => Buffer.from(b).toString('base64url');
describe('OAuth veza za AI', () => {
  const verifier = 'proba-verifier-0123456789-0123456789-0123456789';
  const cb = 'https://claude.ai/api/mcp/auth_callback';
  const params = async (x: Record<string, string> = {}) => ({ response_type: 'code', client_id: 'js_klijent', redirect_uri: cb, state: 'st', code_challenge: b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))), code_challenge_method: 'S256', ...x });
  const consent = async (s: string, x: Record<string, string> = {}) => {
    const html = await (await call(`/oauth/authorize?${new URLSearchParams(await params(x))}`, { s })).text();
    return { html, form: /name="form" value="([^"]+)"/.exec(html)?.[1] ?? '' };
  };
  const code = async (s = 's1') => {
    const r = await call('/oauth/authorize', { s, form: { ...(await params()), form: (await consent(s)).form, decision: 'allow' } });
    return new URL(r.headers.get('location')!).searchParams.get('code')!;
  };
  const token = (form: Record<string, string>, headers = {}) => call('/oauth/token', { form, headers });
  const swap = async (c: string, x: Record<string, string> = {}) => token({ grant_type: 'authorization_code', code: c, code_verifier: verifier, redirect_uri: cb, client_id: 'js_klijent', ...x });
  const refresh = (t: string, x = {}) => token({ grant_type: 'refresh_token', refresh_token: t, client_id: 'js_klijent', ...x });
  const jobs = async (access: string) => {
    const r = await call('/mcp', { json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sql', arguments: { query: 'SELECT company FROM jobs' } } }, headers: { authorization: `Bearer ${access}` } });
    return r.status === 200 ? await r.text() : r.status;
  };

  it('ceo put: dozvola, kod, tokeni, samo svoja baza', async () => {
    const { html } = await consent('s1');
    expect(html).toContain('claude.ai');
    const r = await swap(await code());
    expect(r.status).toBe(200);
    const t: any = await r.json();
    expect(t.expires_in).toBe(86400);
    expect(await jobs(t.access_token)).toMatch(/MikinaFirma/);
    expect(await jobs(t.access_token)).not.toMatch(/VlasnikovaFirma/);
    expect(await jobs(t.refresh_token)).toBe(401);
  });
  it('kod radi jednom, i kad stignu dva zahteva odjednom', async () => {
    const c = await code();
    const st = (await Promise.all([swap(c), swap(c), swap(c)])).map((r) => r.status).sort();
    expect(st).toEqual([200, 400, 400]);
    expect(((await (await swap(c)).json()) as any).error).toBe('invalid_grant');
  });
  it('pogrešan klijent, adresa ili verifier ne prolaze i ne troše kod; adresa sme da izostane (OAuth 2.1)', async () => {
    const c = await code();
    for (const x of [{ client_id: 'drugi' }, { client_id: '' }, { redirect_uri: 'https://claude.ai/drugo' }, { code_verifier: 'pogresan' }, { code_verifier: '' }]) expect((await swap(c, x)).status, JSON.stringify(x)).toBe(400);
    expect((await token({ grant_type: 'authorization_code', code: c, code_verifier: verifier, client_id: 'js_klijent' })).status).toBe(200);
    const c2 = await code();
    expect((await token({ grant_type: 'authorization_code', code: c2, code_verifier: verifier }, { authorization: `Basic ${btoa('js_klijent:')}` })).status).toBe(200);
  });
  it('refresh: svaki daje sledeći, izgubljen odgovor se ponavlja, stari otpada', async () => {
    const t1: any = await (await swap(await code())).json();
    const a: any = await (await refresh(t1.refresh_token)).json();
    const b: any = await (await refresh(t1.refresh_token)).json(); // prvi odgovor je izgubljen
    expect(await jobs(a.access_token)).toMatch(/MikinaFirma/);
    const c: any = await (await refresh(b.refresh_token)).json();
    expect(c.access_token).toBeTruthy();
    const old = await refresh(t1.refresh_token);
    expect(old.status).toBe(400);
    expect(((await old.json()) as any).error).toBe('invalid_grant');
    expect((await refresh(c.refresh_token, { client_id: 'drugi' })).status).toBe(400);
    expect((await refresh(c.refresh_token)).status).toBe(200);
  });
  it('„Napravi novi link“ gasi i stare tokene', async () => {
    const t: any = await (await swap(await code())).json();
    await call('/agent/mcp/new', { s: 's1', form: {} });
    expect(await jobs(t.access_token)).toBe(401);
    expect((await refresh(t.refresh_token)).status).toBe(400);
  });
  it('dozvola važi samo sa naše strane, za istu sesiju i isti zahtev', async () => {
    const { form } = await consent('s1');
    for (const [s, f, x] of [['s1', '', {}], ['s2', form, {}], ['s1', form, { client_id: 'drugi' }]] as const) {
      const r = await call('/oauth/authorize', { s, form: { ...(await params(x)), form: f, decision: 'allow' } });
      expect(r.status).toBe(303);
      expect(r.headers.get('location')).toMatch(/^\/oauth\/authorize\?/);
      expect(r.headers.get('location')).not.toMatch(/[?&]code=/);
    }
  });
  it('kod ide samo na adrese koje Claude i ChatGPT objavljuju', async () => {
    for (const u of [cb, 'https://chatgpt.com/connector/oauth/abc', 'http://localhost:3118/callback']) expect((await call(`/oauth/authorize?${new URLSearchParams(await params({ redirect_uri: u }))}`, { s: 's1' })).status, u).toBe(200);
    for (const u of ['https://x.claude.ai/cb', 'https://docs.anthropic.com/cb', 'https://cdn.openai.com/cb', 'https://claude.ai:8443/cb', 'https://claude.ai@zlo.example/', 'http://localhost.zlo.example/']) expect((await call(`/oauth/authorize?${new URLSearchParams(await params({ redirect_uri: u }))}`, { s: 's1' })).status, u).toBe(400);
  });
  it('sql alat ne vidi ni ključ ni tragove kodova', async () => {
    await swap(await code('sv'));
    const r = await call(`/mcp/${OWNER_TOKEN}`, { json: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'sql', arguments: { query: "SELECT key FROM app_settings WHERE key LIKE 'oa%'" } } } });
    expect(JSON.parse(((await r.json()) as any).result.content[0].text).rows).toEqual([]);
  });
});

describe('oglasi kroz strane', () => {
  it('korak procesa gasi podsetnik i upisuje datum prijave', async () => {
    const id = await addJob(env.DB, { status: 'applied', process: 'Prijava\nRazgovor\nPonuda', process_at: 0, follow_up_on: '2026-12-28' });
    await call(`/jobs/${id}/process-step`, { s: 'sv', form: { at: '1' } });
    const j = await job(env.DB, id);
    expect(j).toMatchObject({ status: 'interview', process_at: 1, follow_up_on: null });
    expect(j.applied_at).toBeTruthy();
    const rej = await addJob(env.DB, { status: 'rejected', process: 'Prijava\nRazgovor\nPonuda', applied_at: null });
    await call(`/jobs/${rej}/process-step`, { s: 'sv', form: { at: '1' } });
    expect(await job(env.DB, rej)).toMatchObject({ status: 'rejected', applied_at: null });
  });
  it('„Poslao sam follow-up“ radi isto sa Danas i sa strane posla', async () => {
    const x = { status: 'applied', follow_up_on: '2026-12-20', follow_up_text: 'nacrt', next_step: 'ranije' };
    const a = await addJob(env.DB, x), b = await addJob(env.DB, x);
    await call(`/jobs/${a}/follow-up`, { s: 'sv', form: { sent: '1' } });
    await call('/danas/done', { s: 'sv', form: { key: `follow:${b}` } });
    const [ja, jb] = [await job(env.DB, a), await job(env.DB, b)];
    expect(ja.next_step).toMatch(/^ranije\n\d\d\.\d\d\. \(\d\d:\d\d\): Follow-up poslat/);
    expect([ja.follow_up_on, ja.follow_up_text]).toEqual([jb.follow_up_on, jb.follow_up_text]);
    expect(jb.next_step).toMatch(/^ranije\n.*Follow-up poslat/);
  });
  it('ručno dodata poslata prijava ima fazu', async () => {
    await call('/jobs/new', { s: 'sv', form: { company: 'Ručna', title: 'PM', level: 'mid', already_applied: '1', applied_on: '2026-12-20' } });
    expect(await env.DB.prepare("SELECT status, stage, applied_at, follow_up_on FROM jobs WHERE company = 'Ručna'").first()).toEqual({ status: 'applied', stage: 'applied', applied_at: '2026-12-20', follow_up_on: '2026-12-30' });
  });
  it('preimenovanje grupe i novi nivo prate postojeći oglasi', async () => {
    await setting(env.DB, 'search_groups', JSON.stringify([{ id: 'mid', name: 'Mid', level: 'mid', color: '#1' }, { id: 'g1', name: 'Mid tim', level: 'mid', color: '#2' }]));
    const a = await addJob(env.DB, { risks: 'Grupa: Mid (AI, grupa 2)\n- Grupa: Mid\nPlata: x' });
    const b = await addJob(env.DB, { risks: 'Grupa: Mid tim\nPlata: x' });
    await call('/search/mid', { s: 'sv', form: { name: 'Vođenje', level: 'head', value: 'tekst' } });
    expect(await job(env.DB, a)).toMatchObject({ level: 'head', risks: 'Grupa: Vođenje (AI, grupa 2)\n- Grupa: Vođenje\nPlata: x' });
    expect(await job(env.DB, b)).toMatchObject({ level: 'mid', risks: 'Grupa: Mid tim\nPlata: x' });
  });
  it('statistika i dnevnik se otvaraju; grupa testera zadržava svoje ime', async () => {
    await setting(env.DB_U1, 'search_groups', JSON.stringify([{ id: 'g1', name: 'Senior Operations', level: 'mid', color: '#1' }]));
    await addJob(env.DB_U1, { status: 'applied', applied_at: '2026-12-20', risks: 'Grupa: Senior Operations' });
    const html = await (await call('/stats?tab=grafikoni', { s: 's1' })).text() + await (await call('/stats', { s: 's1' })).text();
    expect(html).toContain('Senior Operations');
    expect((await call('/stats/agents?group=Senior+Operations', { s: 's1' })).status).toBe(200);
  });
});

describe('dani po Beogradu', () => {
  it('dnevnik: pokretanje posle ponoći pripada novom danu, zimi i leti', async () => {
    await env.DB.prepare("INSERT INTO agent_runs (started_at, summary) VALUES ('2026-12-10 23:30:00', 'ZIMSKO'), ('2026-07-10 22:30:00', 'LETNJE')").run();
    const log = async (d: string) => (await call(`/agent/log?od=${d}&do=${d}`, { s: 'sv' })).text();
    expect(await log('2026-12-11')).toContain('ZIMSKO');
    expect(await log('2026-12-10')).not.toContain('ZIMSKO');
    expect(await log('2026-07-11')).toContain('LETNJE');
    expect(await log('2026-07-10')).not.toContain('LETNJE');
  });
  it('zadatak čiji je rok istekao u ponoć po Beogradu kasni odmah', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2027-07-01T22:30:00Z')); // 2. jul, 00:30 u Beogradu
    await env.DB.prepare('UPDATE sessions SET expires_at = ?').bind('2030-01-01T00:00:00.000Z').run();
    await addJob(env.DB, { status: 'interview', todo: 'Pošalji zadatak', todo_due: '2027-07-01' });
    expect(await (await call('/', { s: 'sv' })).text()).toContain('kasni, rok je bio');
  });
});

describe('javni CV link', () => {
  const H = { 'user-agent': 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/143.0 Safari/537.36' };
  const views = async () => env.DB.prepare('SELECT views, notified_at FROM cv_links').first();
  beforeEach(async () => {
    const id = await addJob(env.DB, { status: 'applied', cv_tailored: '# Ana Test\n\nProgram Manager' });
    await env.DB.prepare("INSERT INTO cv_links (token, job_id) VALUES ('javni-cv-token-0123456789', ?)").bind(id).run();
  });
  it('broji ljude: osvežavanje i roboti se ne broje', async () => {
    const p = '/cv/javni-cv-token-0123456789';
    for (const ua of ['Slackbot-LinkExpanding 1.0', 'LinkedInBot/1.0', 'WhatsApp/2.23', 'curl/8.1']) expect((await call(p, { headers: { 'user-agent': ua } })).status).toBe(200);
    await call(p, { headers: { ...H, 'sec-purpose': 'prefetch;prerender' } });
    expect((await views()).views).toBe(0);
    expect(await (await call(p, { headers: H })).text()).toContain('Ana Test');
    await call(p, { headers: H });
    expect((await views()).views).toBe(1);
    expect((await views()).notified_at).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect((await env.DB.prepare("SELECT count(*) AS n FROM job_events WHERE body LIKE 'CV link otvoren%'").first()).n).toBe(1);
    await env.DB.prepare("UPDATE cv_views SET at = datetime('now', '-40 minutes')").run();
    await call(p, { headers: H });
    expect((await views()).views).toBe(2);
    await env.DB.prepare('UPDATE cv_links SET active = 0').run();
    expect((await call(p, { headers: H })).status).toBe(404);
  });
  it('telefon i aplikacije koje ljudi koriste nisu roboti', () => {
    for (const ua of ['Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1', 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/143 Mobile Safari/537.36 [LinkedInApp]/4.1', 'Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Teams/1.7 Chrome/120 Safari/537.36']) expect(isRobotVisit((n) => (n === 'user-agent' ? ua : undefined)), ua).toBe(false);
  });
});

describe('prvi nalog', () => {
  it('/setup ne pravi drugog admina', async () => {
    await call('/setup', { form: { name: 'Zlo', email: 'zlo@x.rs', password: 'dugacka-lozinka-123', password2: 'dugacka-lozinka-123' } });
    expect((await env.DB.prepare("SELECT count(*) AS n FROM users WHERE email = 'zlo@x.rs'").first()).n).toBe(0);
  });
});
