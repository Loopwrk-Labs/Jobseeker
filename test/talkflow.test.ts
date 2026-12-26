/** Talk track kroz celu aplikaciju: redosled, izmena na licu mesta, snimak → predlog → potvrda. I prepoznavanje ponovo objavljenih oglasa. */
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/index';
import { addJob, freshDb, setting } from './helpers/d1';
import { normTitle, similarTitle } from '../src/modules/mcp/mail';
import { richHtml, richInline, stripRich } from '../src/lib/richText';
import { diffLines, loadProposals, parseTalk, waitingNotes } from '../src/lib/talkTrack';

const T = 'vlasnikov-tajni-token-0123456789', T1 = 'testerov-tajni-token-01234567890';
let env: any;
const ctx = { waitUntil: (p: Promise<unknown>) => { void p.catch(() => null); }, passThroughOnException() {} } as any;
const call = (path: string, json?: unknown, s = 'sv') => worker.fetch(new Request('https://j.test' + path, { method: json === undefined ? 'GET' : 'POST', headers: { cookie: `js_session=${s}`, 'content-type': 'application/json' }, body: json === undefined ? undefined : JSON.stringify(json), redirect: 'manual' }) as any, env, ctx) as Promise<Response>;
const tool = async (name: string, args: unknown, token = T): Promise<any> => {
  const r: any = await (await worker.fetch(new Request(`https://j.test/mcp/${token}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }) }) as any, env, ctx)).json();
  const t = r.result.content[0].text; try { return JSON.parse(t); } catch { return t; }
};
const md = async () => (await env.DB.prepare("SELECT value FROM app_settings WHERE key = 'talk_track'").first())?.value ?? '';
const stories = async () => (await env.DB.prepare('SELECT * FROM stories ORDER BY id').all()).results as any[];

beforeEach(async () => {
  const DB = await freshDb(), DB_U1 = await freshDb(), until = new Date(Date.now() + 864e5).toISOString();
  env = { DB, DB_U1 };
  await DB.batch([
    DB.prepare("INSERT INTO users (id, email, name, password_hash, role, db) VALUES (1, 'v@x.rs', 'Vlasnik', 'x', 'admin', 'DB'), (2, 'm@x.rs', 'Mika', 'x', 'member', 'DB_U1')"),
    DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES ('sv', 1, ?), ('s1', 2, ?)").bind(until, until),
  ]);
  await setting(DB, 'mcp_token', T); await setting(DB_U1, 'mcp_token', T1); await setting(DB_U1, 'onboarding_done', '1');
  await DB.prepare('DELETE FROM stories').run();
  await DB.prepare("INSERT INTO stories (id, title, situation, task, action, result, status) VALUES (3, 'War room', 'Data was not ready.', 'Save it.', 'Ran a war room.', 'No downtime.', 'final')").run();
  await setting(DB, 'talk_track', '## Uvod\n- 12 years in delivery\n- Led 50+ people\n\n## Karijera\n### Head | NCR | 2021 – 2026\n- Cut time by 50%\n\n## Brojke\n- 50% | faster\n\n## Priča 3\n- S: Data not ready\n- R: No downtime\n');
});

describe('strana', () => {
  it('redosled: Uvod, Karijera, Brojke, STAR priče; ceo tekst samo u pop-upu', async () => {
    const h = await (await call('/talk')).text();
    const at = ['data-part="Uvod"', 'data-part="Karijera"', 'data-part="Brojke"', 'STAR priče</h2>'].map((x) => h.indexOf(x));
    expect(at.every((x) => x > 0)).toBe(true); expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(h.replace(/<template[\s\S]*?<\/template>/g, '')).not.toContain('Ran a war room.');
    expect(h).toMatch(/<template data-prica-tpl="3">[\s\S]*Ran a war room\./);
  });
  it('izmena jednog dela čuva podebljano i ne dira ostale', async () => {
    expect(await (await call('/talk/deo', { part: 'Uvod', body: '- **12 years** in SaaS\n- Built [broj] teams' })).json()).toEqual({ ok: true });
    const d = parseTalk(await md());
    expect(d.intro).toEqual(['**12 years** in SaaS', 'Built [broj] teams']); expect(d.roles[0].wins).toEqual(['Cut time by 50%']); expect(d.stories.has(3)).toBe(true);
    const h = await (await call('/talk')).text();
    expect(h).toContain('<b>12 years</b> in SaaS'); expect(h).toContain('<mark class="gap">[broj]</mark>');
    expect((await call('/talk/deo', { part: 'Priča 3', body: 'x' })).status).toBe(400);
  });
  it('tekst korisnika nikad ne postaje HTML', async () => {
    await call('/talk/deo', { part: 'Uvod', body: '- <img src=x onerror=alert(1)> **<script>x</script>**' });
    await call('/talk/prica', { id: 3, title: '<b>x</b>', situation: '<svg onload=alert(1)>', action: '[<em>a</em> praznina]' });
    const h = await (await call('/talk')).text();
    expect(h).not.toMatch(/<img src=x|<script>x|<svg onload|<b>x<\/b>|<em>a<\/em>/);
  });
  it('Karijera: menjaju se samo opisi, sa detaljima i oblikovanjem', async () => {
    const t = '<big>Šta sam vodio</big>\n- <red><b>Cut</b></red> time by 50%\n  - detalj uvučen\n1. prvo\n### lažna pozicija | X | Y';
    expect((await call('/talk/deo', { part: 'Karijera', roles: [t] })).status).toBe(200);
    const [r, ...more] = parseTalk(await md()).roles;
    expect(more).toEqual([]); expect(r).toMatchObject({ title: 'Head', company: 'NCR', period: '2021 – 2026' });
    expect(r.wins).toEqual(['<big>Šta sam vodio</big>', '<red><b>Cut</b></red> time by 50%', 'detalj uvučen', 'prvo', 'lažna pozicija | X | Y']);
    const h = await (await call('/talk')).text();
    expect(h).toContain('<li><font color="#c81e00"><b>Cut</b></font> time by 50%</li><ul><li>detalj uvučen</li></ul>');
    expect((await call('/talk/deo', { part: 'Karijera', roles: ['a', 'b'] })).status).toBe(409);
    expect((await call('/talk/deo', { part: 'Karijera', body: '### Drugo | X | Y' })).status).toBe(400);
    expect(await tool('read_rules', { keys: ['talk_track'] })).toContain('ŠTA JE KORISNIK SAM SREDIO');
  });
  it('priča: izmena, nova, brisanje; nedirani buleti ostaju', async () => {
    await call('/talk/prica', { id: 3, title: 'War room 2', situation: 'Big **chain**.', task: 'T', action: 'A', result: 'R' });
    expect((await stories())[0]).toMatchObject({ title: 'War room 2', situation: 'Big **chain**.' });
    expect(parseTalk(await md()).stories.get(3)?.r).toEqual(['No downtime']);
    const j: any = await (await call('/talk/prica', { title: 'Nova', action: 'Did it', bullets: '- A: Did it' })).json();
    expect(parseTalk(await md()).stories.get(j.id)?.a).toEqual(['Did it']);
    expect((await call('/talk/prica', { title: ' ' })).status).toBe(400);
    expect((await call('/talk/prica', { id: 999, title: 'x' })).status).toBe(404);
    await call(`/talk/prica/${j.id}/obrisi`, {}); expect((await stories()).map((x) => x.id)).toEqual([3]);
  });
});

describe('snimak → predlog → potvrda', () => {
  const rec = async () => ((await (await call('/talk/snimak', { raw: 'Pričam o uvodu i novoj priči.' })).json()) as any).id as number;
  it('AI vidi snimak, šalje predloge, a menja se tek posle potvrde', async () => {
    const n = await rec();
    const rules = await tool('read_rules', { keys: ['talk_track'] });
    expect(rules).toContain('RASPORED SNIMAKA'); expect(rules).toContain(`note_id ${n}`); expect(rules).toContain('Pričam o uvodu');
    const before = await md();
    expect(await tool('update_profile', { section: 'talk_track', note_id: n, title: 'Uvod', content: '- 12 years in delivery\n- Speaks three languages' })).toMatchObject({ proposal: true });
    expect(await tool('update_profile', { section: 'talk_track', note_id: n, title: 'Nova priča', content: '- S: Client angry\n- R: Client stayed', story: { title: 'Saved a client', situation: 'S.', action: 'A.', result: 'R.' } })).toMatchObject({ proposal: true });
    expect(await md()).toBe(before);
    expect(await waitingNotes(env.DB)).toEqual([]); // ne nudi se drugi put dok čeka potvrdu
    const h = await (await call('/talk')).text();
    expect(h).toContain('AI predlaže'); expect(h).toMatch(/is-new">Speaks three languages/); expect(h).toMatch(/is-gone"><s>Led 50\+ people/);
    const [a, b] = await loadProposals(env.DB);
    await call(`/talk/predlog/${a.id}`, { da: true });
    expect(parseTalk(await md()).intro).toEqual(['12 years in delivery', 'Speaks three languages']);
    const j: any = await (await call(`/talk/predlog/${b.id}`, { da: true })).json();
    expect(j.story).toBe(n); // nova priča preuzima red snimka
    expect((await stories()).find((x) => x.id === n)).toMatchObject({ title: 'Saved a client', status: 'final', raw: 'Pričam o uvodu i novoj priči.' });
    expect(parseTalk(await md()).stories.get(n)?.r).toEqual(['Client stayed']);
    expect(await loadProposals(env.DB)).toEqual([]);
  });
  it('odbijen predlog vraća snimak na čekanje; posle delimične potvrde snimak se zatvara', async () => {
    const n = await rec(), send = (title: string, content: string) => tool('update_profile', { section: 'talk_track', note_id: n, title, content });
    await send('Uvod', '- x y z'); await send('Uvod', '- bolji predlog');
    let l = await loadProposals(env.DB); expect(l.map((p) => p.body)).toEqual(['- bolji predlog']);
    await call(`/talk/predlog/${l[0].id}`, { da: false });
    expect((await waitingNotes(env.DB)).map((x) => x.id)).toEqual([n]);
    await send('Uvod', '- prvi'); await send('Brojke', '- 9 | nešto'); l = await loadProposals(env.DB);
    await call(`/talk/predlog/${l[0].id}`, { da: true }); await call(`/talk/predlog/${l[1].id}`, { da: false });
    expect(await waitingNotes(env.DB)).toEqual([]); expect((await stories()).map((x) => x.id)).toEqual([3]);
    expect(parseTalk(await md()).numbers).toEqual([{ n: '50%', l: 'faster' }]);
    expect(await (await call('/talk/predlog/99', { da: true })).json()).toEqual({ ok: false });
  });
  it('pogrešan broj snimka, nova priča bez teksta i tuđ snimak se odbijaju', async () => {
    const n = await rec();
    expect(await tool('update_profile', { section: 'talk_track', note_id: 777, title: 'Uvod', content: '- x' })).toMatch(/ne postoji/);
    expect(await tool('update_profile', { section: 'talk_track', note_id: n, title: 'Nova priča', content: '- S: x' })).toMatch(/story/);
    expect(await tool('update_profile', { section: 'talk_track', title: 'Nova priča', content: '- S: x' })).toMatch(/note_id/);
    expect(await tool('update_profile', { section: 'talk_track', note_id: n, title: 'Uvod', content: '- x' }, T1)).toMatch(/ne postoji/);
    expect(await (await call('/talk/predlozi', undefined, 's1')).json()).toMatchObject({ ids: [] });
  });
  it('više predloga odjednom: nijedan se ne izgubi', async () => {
    const n = await rec();
    await Promise.all(['Uvod', 'Karijera', 'Brojke', 'Priča 3'].map((t) => tool('update_profile', { section: 'talk_track', note_id: n, title: t, content: t === 'Priča 3' ? '- S: x' : '- x' })));
    const l = await loadProposals(env.DB); expect(l.length).toBe(4); expect(new Set(l.map((p) => p.id)).size).toBe(4);
  });
  it('poređenje redova ne zavisi od podebljanog i razmaka', () => expect(diffLines(['50% | faster', 'Led  teams'], '- 50%|faster\n- **Led teams**\n- New').map((x) => x.k)).toEqual(['same', 'same', 'new']));
});

describe('ponovo objavljen oglas', () => {
  const checks = { work_mode: 'remote', serbia: 'allowed', fresh: true, original_verified: true, trust: 'ok' };
  it('nov link i malo drugačiji naziv: već viđen', async () => {
    const id = await addJob(env.DB, { company: 'Vexcash AG', title: 'Freelancer Project Manager / Business Analyst (all genders)', url: 'https://join.com/1', status: 'applied' });
    await addJob(env.DB, { company: 'Muse Group (Hal Leonard)', title: 'Publishing Partnerships Operations Coordinator', url: 'https://mu.se/1', status: 'applied' });
    await env.DB.prepare("INSERT INTO excluded (company, title, reason) VALUES ('W9R', 'Project Manager, AI first venture', 'neozbiljni')").run();
    const r = await tool('is_known', { items: [
      { company: 'Vexcash', title: 'Freelancer Project Manager / Business Analyst', url: 'https://join.com/2' }, { company: 'Muse Group', title: 'Publishing Partnerships Operations Coordinator' },
      { company: 'W9R Limited OÜ', title: 'Project Manager - AI first venture' }, { company: 'W9R', title: 'Project Manager, AI' }, { company: 'Vexcash', title: 'Head of Finance' }, { company: 'Druga', title: 'Project Manager' },
    ] });
    expect(r.map((x: any) => x.known)).toEqual(['tracker', 'tracker', 'excluded', 'similar', 'new', 'new']);
    expect(r[0].job_id).toBe(id);
    const add = (title: string) => tool('add_job', { company: 'Vexcash', title, url: 'https://join.com/9', fit: 7, group: 'Mid', checks });
    expect(await add('Freelancer Project Manager / Business Analyst (m/w/d)')).toMatchObject({ added: false });
    expect(await add('Freelancer Project Manager / Business Analyst Payments')).toMatchObject({ added: true, similar: expect.stringContaining(`#${id}`) });
  });
  it('nivo pravi razliku, a „remote“ i oznake pola ne', () => {
    expect(normTitle('Project Manager (m/w/d) – Remote, Full-time')).toBe('project manager'); expect(normTitle('Project Manager (Berlin)')).toBe('project manager berlin');
    expect(similarTitle('project manager', 'senior project manager')).toBe(false); expect(similarTitle('project manager ai', 'project manager ai first venture')).toBe(true); expect(similarTitle('manager', 'project manager')).toBe(false);
  });
});

describe('oblikovan tekst', () => {
  it('oznake se uvek zatvore, a nepoznate ostaju tekst', () => {
    expect(richInline('<b>a <red>b</b> c')).toBe('<b>a <font color="#c81e00">b</font></b> c');
    expect(richInline('</u>x <script>')).toBe('x &lt;script&gt;');
    expect(richInline('[a](javascript:alert(1)) [b](https://x.rs/?a=1&b=2)')).toBe('[a](javascript:alert(1)) <a href="https://x.rs/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">b</a>');
    expect(richInline('[c](https://x.rs/" onclick="alert(1))')).not.toContain('<a ');
    expect(richHtml('<center>x\n  y')).toBe('<p style="text-align: center;">x</p><blockquote><p>y</p></blockquote>');
    expect(stripRich('<red>**50%**</red>')).toBe('50%');
  });
});
