import { describe, it, expect, vi, afterEach } from 'vitest';
import { addJob, freshDb, job, setting } from './helpers/d1';
import { expireFollowUps, listJobs, setStatus } from '../src/modules/jobs/service';
import { checkJobs, gmailQuery, matchEmail, recordEmail } from '../src/modules/mcp/mail';
import { handleRpc } from '../src/modules/mcp/routes';
import { agentDaysSince } from '../src/lib/agentLive';
import { belgradeDayStartUtc, daysSince } from '../src/lib/format';
import { runNotifications } from '../src/modules/push/service';
import { syncTesterPlatforms } from '../src/lib/testerPlatforms';

afterEach(() => { vi.useRealTimers(); });
const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)); };
const tool = async (db: D1Database, name: string, args: any) => {
  const r: any = await handleRpc(db, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } as any);
  const text = r.result.content[0].text;
  return { error: !!r.result.isError, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() };
};
const names = (l: any[]) => l.map((j) => j.company).sort();
const G = (id: string, name: string, level: string) => ({ id, name, level, color: '#fff' });

describe('grupe pretrage nad bazom', () => {
  it('četvrta grupa ne ulazi u Head i Mid', async () => {
    const db = await freshDb();
    const gs = [G('head', 'Head/Senior', 'head'), G('mid', 'Mid', 'mid'), G('junior', 'Junior ops/admin', 'junior'), G('g1', 'AI transformacija', 'head')];
    await setting(db, 'search_groups', JSON.stringify(gs));
    await addJob(db, { company: 'A', level: 'head', risks: 'Grupa: Head/Senior\nPlata: x' });
    await addJob(db, { company: 'B', level: 'head', risks: 'Grupa: AI transformacija\nPlata: x' });
    await addJob(db, { company: 'C', level: 'mid', risks: 'Grupa: Mid (AI transformacija, grupa 2)' });
    await addJob(db, { company: 'D', level: 'mid', risks: null });
    await addJob(db, { company: 'E', level: 'mid', risks: 'Grupa: Paralelno/Mid (nađeno uz Junior ops/admin)' });
    await addJob(db, { company: 'F', level: 'mid', risks: 'Grupa: Junior ops/admin. Onboarding novih korisnika' });
    const by = async (id: string) => names(await listJobs(db, { group: gs.find((g) => g.id === id)!, light: true }));
    expect(await by('head')).toEqual(['A']);
    expect(await by('g1')).toEqual(['B']);
    expect(await by('mid')).toEqual(['C', 'D', 'E']);
    expect(await by('junior')).toEqual(['F']);
  });
  it('preimenovana Junior grupa i dalje ima svoje oglase', async () => {
    const db = await freshDb();
    const gs = [G('mid', 'Mid', 'mid'), G('junior', 'Support', 'junior')];
    await setting(db, 'search_groups', JSON.stringify(gs));
    await addJob(db, { company: 'A', risks: 'Grupa: Support' });
    await addJob(db, { company: 'B', risks: 'Grupa: Mid' });
    expect(names(await listJobs(db, { group: gs[1] }))).toEqual(['A']);
    expect(names(await listJobs(db, { group: gs[0] }))).toEqual(['B']);
  });
  it('ime koje je početak drugog imena', async () => {
    const db = await freshDb();
    const gs = [G('g1', 'Mid', 'mid'), G('g2', 'Middle office', 'mid'), G('g3', 'Product', 'mid'), G('g4', 'Product Ops', 'mid')];
    await setting(db, 'search_groups', JSON.stringify(gs));
    for (const [c, r] of [['A', 'Mid'], ['B', 'Middle office'], ['C', 'Product'], ['D', 'Product Ops'], ['E', 'Product Ops (hibrid)']]) await addJob(db, { company: c, risks: `Grupa: ${r}\nx` });
    const by = async (i: number) => names(await listJobs(db, { group: gs[i] }));
    expect(await by(0)).toEqual(['A']);
    expect(await by(1)).toEqual(['B']);
    expect(await by(2)).toEqual(['C']);
    expect(await by(3)).toEqual(['D', 'E']);
  });
  it('spisak kolona se ne prenosi iz jedne baze u drugu', async () => {
    vi.resetModules();
    const { listJobs } = await import('../src/modules/jobs/service');
    const a = await freshDb();
    const b = await freshDb();
    await a.prepare('ALTER TABLE jobs ADD COLUMN samo_u_a TEXT').run();
    await addJob(a); await addJob(b);
    expect(await listJobs(a, { light: true })).toHaveLength(1);
    expect(await listJobs(b, { light: true })).toHaveLength(1);
  });
});

const mail = (id: number, x: any = {}) => ({ job_id: id, gmail_id: 'm1', kind: 'confirmation', step: 'Potvrda prijave', sent_at: '2026-12-20T09:00:00Z', from_email: 'hr@primer.com', ...x });

describe('mejlovi', () => {
  it('isti mejl poslat dvaput u isto vreme: jedan događaj', async () => {
    const db = await freshDb();
    const id = await addJob(db);
    const r = await Promise.all([recordEmail(db, mail(id)), recordEmail(db, mail(id))]);
    expect(r.filter((x: any) => x.recorded)).toHaveLength(1);
    expect(r.filter((x: any) => x.duplicate)).toHaveLength(1);
    expect((await db.prepare('SELECT count(*) AS n FROM job_events').first<any>()).n).toBe(1);
    expect(((await job(db, id)).next_step as string).split('\n')).toHaveLength(1);
  });
  it('potvrda: poslato, faza i podsetnik', async () => {
    const db = await freshDb();
    const id = await addJob(db);
    await recordEmail(db, mail(id));
    expect(await job(db, id)).toMatchObject({ status: 'applied', stage: 'applied', applied_at: '2026-12-20', follow_up_on: '2026-12-30' });
  });
  it('stara odbijenica posle intervjua ne menja status', async () => {
    const db = await freshDb();
    const id = await addJob(db, { status: 'applied' });
    await recordEmail(db, mail(id, { gmail_id: 'iv', kind: 'interview_invite' }));
    await recordEmail(db, mail(id, { gmail_id: 'old', kind: 'rejection', sent_at: '2026-12-10T09:00:00Z' }));
    expect((await job(db, id)).status).toBe('interview');
  });
  it('odbijenica gasi zadatak i podsetnik', async () => {
    const db = await freshDb();
    const id = await addJob(db, { status: 'applied', todo: 'Test', follow_up_on: '2026-12-28' });
    await recordEmail(db, mail(id, { kind: 'rejection' }));
    expect(await job(db, id)).toMatchObject({ status: 'rejected', todo: null, follow_up_on: null });
  });
  it('naknadno upisan stari follow-up ne vraća podsetnik unazad i ne briše novu poruku', async () => {
    const db = await freshDb();
    const id = await addJob(db, { status: 'applied', follow_up_on: '2027-01-05', follow_up_text: 'nova poruka' });
    await recordEmail(db, mail(id, { gmail_id: 'kasniji', kind: 'info', sent_at: '2026-12-22T09:00:00Z' }));
    await recordEmail(db, { ...mail(id, { gmail_id: 'fu', kind: 'followup', sent_at: '2026-12-10T09:00:00Z' }), direction: 'out' });
    expect(await job(db, id)).toMatchObject({ follow_up_on: '2027-01-05', follow_up_text: 'nova poruka' });
  });
  it('svež follow-up pomera podsetnik i briše poslat nacrt; u toku intervjua ga ne pravi', async () => {
    const db = await freshDb();
    const id = await addJob(db, { status: 'applied', follow_up_on: '2026-12-20', follow_up_text: 'nacrt' });
    await recordEmail(db, { ...mail(id, { kind: 'followup' }), direction: 'out' });
    expect(await job(db, id)).toMatchObject({ follow_up_on: '2026-12-27', follow_up_text: null });
    const iv = await addJob(db, { status: 'interview' });
    await recordEmail(db, { ...mail(iv, { gmail_id: 'm2', kind: 'followup' }), direction: 'out' });
    expect((await job(db, iv)).follow_up_on).toBeNull();
  });
  it('match_email: nit, kontakt, i korisnikova druga adresa ne određuje oglas', async () => {
    const db = await freshDb();
    const a = await addJob(db, { company: 'Acme', status: 'applied' });
    const b = await addJob(db, { company: 'Zenit', status: 'applied' });
    await recordEmail(db, { ...mail(a, { gmail_id: 'o1', kind: 'application', thread_id: 't1', from_email: 'druga.adresa@gmail.com', to_emails: 'ana@acme.io' }), direction: 'out' });
    expect(((await matchEmail(db, { thread_id: 't1' })) as any).match.job_id).toBe(a);
    expect(((await matchEmail(db, { from: 'ana@acme.io', to: 'druga.adresa@gmail.com', subject: 'Hello' })) as any).match.job_id).toBe(a);
    const z = (await matchEmail(db, { from: 'hr@zenit.com', to: 'druga.adresa@gmail.com', subject: 'Hi' })) as any;
    expect(z.match?.job_id).toBe(b);
  });
  it('Gmail prozor kreće od poslednje stvarne Gmail provere, ne od agenta koji nije čitao mejl', async () => {
    const db = await freshDb();
    at('2026-12-10T09:00:00Z');
    await gmailQuery(db);
    await tool(db, 'log_run', { summary: 'Brza Gmail provera', agent: 'mali' });
    at('2026-12-18T09:00:00Z');
    await db.prepare("INSERT INTO agent_runs (started_at, summary, agent) VALUES ('2026-12-18 08:00:00', 'Veliki', 'cloud')").run();
    expect((await gmailQuery(db)).query).toBe('after:2026/12/09 -in:drafts');
  });
  it('neuspela Gmail provera ne pomera prozor', async () => {
    const db = await freshDb();
    at('2026-12-10T09:00:00Z');
    await gmailQuery(db);
    await tool(db, 'log_run', { summary: 'ok', agent: 'mali' });
    at('2026-12-15T09:00:00Z');
    await gmailQuery(db);
    await tool(db, 'log_run', { summary: 'Gmail nije povezan – poveži Gmail u podešavanjima svog AI-ja.', agent: 'mali', gmail_ok: false });
    expect((await gmailQuery(db)).query).toBe('after:2026/12/09 -in:drafts');
  });
  it('prekinuta provera: sutrašnji agent bez Gmail-a je ne potvrđuje', async () => {
    const db = await freshDb();
    at('2026-12-10T09:00:00Z');
    await gmailQuery(db);
    await tool(db, 'log_run', { summary: 'ok', agent: 'mali' });
    at('2026-12-15T09:00:00Z');
    await gmailQuery(db); // pokretanje se ovde prekinulo
    at('2026-12-16T06:30:00Z');
    await tool(db, 'log_run', { summary: 'Veliki agent', agent: 'other' });
    expect((await gmailQuery(db)).query).toBe('after:2026/12/09 -in:drafts');
  });
  it('dve baze u isto vreme: check_jobs ne meša tuđe prijave', async () => {
    const a = await freshDb();
    const b = await freshDb();
    for (const db of [a, b]) for (let i = 0; i < 4; i++) await addJob(db, { company: 'Acme', status: 'review', risks: 'Grupa: Mid' });
    await addJob(a, { company: 'Acme', title: 'Tajna Head uloga', level: 'head', status: 'applied' });
    const [, rb] = await Promise.all([checkJobs(a), checkJobs(b)]);
    expect(JSON.stringify(rb)).not.toContain('Tajna');
    const [rb2] = await Promise.all([checkJobs(b), checkJobs(a)]);
    expect(JSON.stringify(rb2)).not.toContain('Tajna');
  });
});

describe('statusi i podsetnici', () => {
  it('intervju čuva datum prijave i gasi podsetnik', async () => {
    const db = await freshDb();
    const id = await addJob(db, { status: 'applied', applied_at: '2026-12-01', follow_up_on: '2026-12-11' });
    await setStatus(db, id, 'interview', 'Alex');
    expect(await job(db, id)).toMatchObject({ applied_at: '2026-12-01', follow_up_on: null });
  });
  it('podsetnik koji kasni preko 14 dana se gasi, mlađi ostaje', async () => {
    const db = await freshDb();
    const old = await addJob(db, { status: 'applied', follow_up_on: '2026-12-10' });
    const ok = await addJob(db, { status: 'applied', follow_up_on: '2026-12-11' });
    expect(await expireFollowUps(db, '2026-12-25')).toBe(1);
    expect((await job(db, old)).follow_up_on).toBeNull();
    expect((await job(db, ok)).follow_up_on).toBe('2026-12-11');
  });
});

describe('sql alat nad bazom', () => {
  it('upit koji počinje komentarom vraća redove', async () => {
    const db = await freshDb();
    await addJob(db, { company: 'Acme' });
    for (const q of ['/* ok */ SELECT company FROM jobs', '-- ok\nSELECT company FROM jobs']) expect((await tool(db, 'sql', { query: q })).json.rows).toEqual([{ company: 'Acme' }]);
  });
  it('sqlite_temp_schema je zatvoren', async () => {
    const db = await freshDb();
    expect((await tool(db, 'sql', { query: 'SELECT * FROM sqlite_temp_schema' })).error).toBe(true);
  });
  it('tekst u navodnicima ostaje isti, a tajne ostaju skrivene i kad je tabela pod navodnicima', async () => {
    const db = await freshDb();
    await setting(db, 'mcp_token', 'tajni-token-1234567890');
    await setting(db, 'lessons', 'lekcija');
    expect((await tool(db, 'sql', { query: "SELECT 'tabela app_settings' AS t, value FROM app_settings WHERE key = 'lessons'" })).json.rows).toEqual([{ t: 'tabela app_settings', value: 'lekcija' }]);
    for (const q of [
      "SELECT hex(value) AS v FROM 'app_settings' WHERE key LIKE 'mcp%'",
      "SELECT hex(value) AS v FROM ('app_settings') WHERE key LIKE 'mcp%'",
      'SELECT hex(value) AS v FROM "app_settings" WHERE key LIKE \'mcp%\'',
      "/* x */ SELECT hex(value) AS v FROM main.app_settings WHERE key LIKE 'mcp%'",
      "SELECT hex(value) AS v FROM /* ' */ app_settings WHERE key LIKE 'mcp%' -- '",
      "WITH safe_settings AS (SELECT 1 AS x) SELECT hex(value) AS v FROM app_settings WHERE key LIKE 'mcp%'",
      "SELECT 1 AS v WHERE 'mcp' || '_token' IN (SELECT key FROM app_settings)",
    ]) {
      const r = await tool(db, 'sql', { query: q });
      expect(r.error || r.json.rows.length === 0, `${q} → ${r.text}`).toBe(true);
    }
  });
});

describe('platforme testera u bazi', () => {
  it('ako upis padne, stari spisak ostaje', async () => {
    const main = await freshDb();
    const db = await freshDb();
    const before = (await db.prepare('SELECT count(*) AS n FROM platforms').first<any>()).n;
    expect(before).toBeGreaterThan(0);
    await db.prepare("CREATE TRIGGER pad BEFORE INSERT ON platforms BEGIN SELECT RAISE(ABORT, 'pad'); END").run();
    await expect(syncTesterPlatforms(main, db, {})).rejects.toThrow();
    expect((await db.prepare('SELECT count(*) AS n FROM platforms').first<any>()).n).toBe(before);
    await db.prepare('DROP TRIGGER pad').run();
    expect(await syncTesterPlatforms(main, db, {})).toBeGreaterThan(0);
  });
});

describe('vreme po Beogradu', () => {
  it('početak dana na dan pomeranja sata', () => {
    expect(belgradeDayStartUtc('2027-03-28')).toBe('2027-03-27 23:00:00'); // sat se pomera u 02:00, dan počinje zimski
    expect(belgradeDayStartUtc('2027-03-29')).toBe('2027-03-28 22:00:00');
    expect(belgradeDayStartUtc('2027-10-31')).toBe('2027-10-30 22:00:00');
    expect(belgradeDayStartUtc('2027-11-01')).toBe('2027-10-31 23:00:00');
  });
  it('dani rada agenta, leti i zimi', async () => {
    const db = await freshDb();
    await db.prepare("INSERT INTO agent_runs (started_at, summary) VALUES ('2027-07-04 22:30:00', 'x'), ('2027-07-05 05:20:00', 'x'), ('2027-07-04 21:30:00', 'x')").run();
    expect(await agentDaysSince(db, '2027-07-05')).toEqual(['2027-07-05']);
  });
  it('broj dana je broj ponoći po Beogradu', () => {
    expect(daysSince('2026-12-20', '2026-12-25')).toBe(5);
    expect(daysSince('2026-12-24 23:30:00', '2026-12-25')).toBe(0); // 00:30 u Beogradu
    expect(daysSince('2026-12-30', '2026-12-25')).toBe(0);
    expect(daysSince(null)).toBe(0);
  });
  it('jutarnji pregled ne kreće pre 8:00, ni zimi ni leti', async () => {
    vi.stubGlobal('fetch', async () => { throw new Error('bez mreže'); });
    try {
      const db = await freshDb();
      await db.prepare("INSERT INTO push_subscriptions (endpoint, p256dh, auth) VALUES ('https://push.example/1', 'x', 'y')").run();
      const digest = async (t: string) => { at(t); await runNotifications(db); return (await db.prepare("SELECT value FROM app_settings WHERE key = 'push_digest_day'").first<any>())?.value ?? null; };
      expect(await digest('2026-12-25T06:59:00Z')).toBeNull(); // 07:59
      expect(await digest('2026-12-25T07:00:00Z')).toBe('2026-12-25'); // 08:00
      expect(await digest('2026-12-25T23:30:00Z')).toBe('2026-12-25'); // 00:30 sutradan, još nije 8
      expect(await digest('2027-07-01T05:59:00Z')).toBe('2026-12-25');
      expect(await digest('2027-07-01T06:00:00Z')).toBe('2027-07-01');
    } finally { vi.unstubAllGlobals(); }
  });
});
