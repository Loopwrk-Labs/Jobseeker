// "Grupe pretrage": the user's 1–5 search groups plus the shared rules.
// Group list in app_settings 'search_groups'; each group's text in 'criteria_<id>' (see src/lib/groups.ts).
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Icon, Mi } from '../../views/icon';
import { Flash, fmtDateTime } from '../../views/helpers';
import { renderMarkdown } from '../../lib/markdown';
import { getSetting, setSetting } from '../settings/service';
import { getGroups, groupKey, groupLine, groupOfJob, LEVEL_NAME, LEVELS, MAX_GROUPS, nextColor, nextGroupId, saveGroups, type GroupLevel, type SearchGroup } from '../../lib/groups';
import commonMd from '../../seed/common.md';
import headMd from '../../seed/head.md';
import midMd from '../../seed/mid.md';
import juniorMd from '../../seed/junior.md';

type Vars = { user: SessionUser | null };
export const searchRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const COMMON = { id: 'common', key: 'criteria', title: 'Zajedničko za sve', color: 'var(--ink-faint)', blurb: 'Važi za sve grupe pretrage: tvrdi filteri, opšta ocena, firme, izvori, protokol protiv blokade i rezime.' };
const SEEDS: Record<string, string> = { head: headMd, mid: midMd, junior: juniorMd };

/** Fresh owner install only: split the old single "criteria" text into the three original groups. */
async function ensureSeeded(db: D1Database) {
  if (await getSetting(db, 'criteria_head')) return;
  if (await getSetting(db, 'search_groups')) return;
  const old = await getSetting(db, 'criteria');
  if (old) return; // a user who already has rules (testers from onboarding): never overwrite with the owner's seeds
  await setSetting(db, 'criteria', commonMd);
  for (const [id, md] of Object.entries(SEEDS)) await setSetting(db, groupKey(id), md);
}

const firstList = (md: string) =>
  (md.match(/^## Upiti[\s\S]*?(?=^## |$(?![\s\S]))/m)?.[0] ?? '').match(/\*\*[^*]+ (\d+):\*\*/g)?.map((x) => Number(x.match(/(\d+):/)![1])).reduce((a, b) => a + b, 0) ?? 0;

const blurbOf = (md: string) => (md.split('\n').find((l) => l.trim() && !/^#/.test(l)) ?? '').replace(/[*_`]/g, '').slice(0, 140);

export function newGroupText(name: string, level: GroupLevel, roles = ''): string {
  return `# Grupa: ${name} (nivo ${LEVEL_NAME[level]})
${LEVELS.find(([k]) => k === level)?.[2] ?? ''}.

## Uloge
${roles || '- [upiši uloge, jedna po redu]'}

## Upiti
Napravi 6–10 upita iz uloga iznad (engleski), uz „remote“ gde platforma to podržava. Najmanje 6 upita po pokretanju.`;
}

searchRoutes.get('/search', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  await ensureSeeded(db);
  const groups = await getGroups(db);
  const texts = await Promise.all([COMMON.key, ...groups.map((g) => groupKey(g.id))].map((k) => getSetting(db, k)));
  const { results } = await db.prepare("SELECT risks, level FROM jobs WHERE status <> 'rejected'").all<{ risks: string | null; level: string }>();
  const active: Record<string, number> = {};
  for (const j of results ?? []) {
    const g = groupOfJob(groups, groupLine(j.risks), j.level);
    if (g) active[g.id] = (active[g.id] ?? 0) + 1;
  }
  const cards = [{ ...COMMON, text: texts[0] }, ...groups.map((g, i) => ({ id: g.id, title: g.name, color: g.color, blurb: [LEVEL_NAME[g.level], blurbOf(texts[i + 1]?.value ?? '')].filter(Boolean).join(': '), text: texts[i + 1] }))];
  return c.html(
    <Layout title="Grupe pretrage" active="search" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <b>Pretraga</b></>} />
      <div class="content">
        {c.req.query('ok') && <Flash>{c.req.query('ok') === 'del' ? 'Grupa je obrisana. Oglasi iz nje ostaju u trackeru.' : 'Sačuvano.'}</Flash>}
        <div class="page-head">
          <div>
            <h1>Grupe pretrage</h1>
            <div class="sub">Svaka grupa je jedna vrsta posla koju tražiš: svoje ime, nivo, uloge i upiti. Možeš imati od 1 do {MAX_GROUPS} grupa. Agent čita sve kartice pre svake pretrage.</div>
          </div>
        </div>
        <div class="pl-grid">
          {cards.map((p) => (
            <a href={`/search/${p.id}`} class={`pl-card${p.id === 'common' ? ' common' : ''}`}>
              <h2>{p.title}</h2>
              <p>{p.blurb}</p>
              <div class="pl-meta">
                {p.id !== 'common' && <span><b>{active[p.id] ?? 0}</b> aktivnih oglasa</span>}
                {p.id !== 'common' && firstList(p.text?.value ?? '') > 0 && <span><b>{firstList(p.text?.value ?? '')}</b> upita po pokretanju</span>}
                {p.text && <span class="faint">izmenjeno {fmtDateTime(p.text.updated_at)}</span>}
              </div>
              <span class="ric"><Icon n="desno" /></span>
            </a>
          ))}
          {groups.length < MAX_GROUPS && (
            <form method="post" action="/search/new" class="pl-card pl-add">
              <h2>Nova grupa</h2>
              <p>Još jedna vrsta posla, npr. drugi nivo ili druga oblast. Ostalo mesta: {MAX_GROUPS - groups.length}.</p>
              <button type="submit" class="btn btn-line btn-sm">Dodaj grupu</button>
            </form>
          )}
        </div>
      </div>
    </Layout>,
  );
});

searchRoutes.post('/search/new', async (c) => {
  const db = c.env.DB;
  const groups = await getGroups(db);
  if (groups.length >= MAX_GROUPS) return c.redirect('/search');
  const g: SearchGroup = { id: nextGroupId(groups), name: `Grupa ${groups.length + 1}`, level: 'mid', color: nextColor(groups) };
  await setSetting(db, groupKey(g.id), newGroupText(g.name, g.level));
  await saveGroups(db, [...groups, g]);
  return c.redirect(`/search/${g.id}?edit=1`);
});

searchRoutes.get('/search/:id', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  await ensureSeeded(db);
  const groups = await getGroups(db);
  const id = c.req.param('id');
  const g = groups.find((x) => x.id === id);
  if (id !== 'common' && !g) return c.redirect('/search');
  const p = g ? { id: g.id, key: groupKey(g.id), title: g.name, color: g.color, blurb: `Nivo: ${LEVEL_NAME[g.level]}` } : COMMON;
  const d = await getSetting(db, p.key);
  const edit = c.req.query('edit') === '1';
  const tabs = [{ id: 'common', title: COMMON.title, color: COMMON.color }, ...groups.map((x) => ({ id: x.id, title: x.name, color: x.color }))];
  return c.html(
    <Layout title={`Pretraga · ${p.title}`} active="search" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <a href="/search">Grupe pretrage</a> / <b>{p.title}</b></>} />
      <div class="content narrow">
        {c.req.query('ok') && <Flash>Sačuvano. Agent koristi novu verziju od sledećeg pokretanja.</Flash>}
        <div class="page-head">
          <div>
            <h1>{p.title}</h1>
            <div class="sub">{p.blurb}</div>
          </div>
          {!edit && <a href={`/search/${p.id}?edit=1`} class="btn btn-go btn-sm"><Mi n="izmeni" />Izmeni</a>}
        </div>
        <nav class="pl-switch">{tabs.map((x) => <a href={`/search/${x.id}`} class={x.id === p.id ? 'on' : ''}>{x.title}</a>)}</nav>
        <div class="panel pl-doc">
          {edit ? (
            <form method="post" action={`/search/${p.id}`}>
              {g && (
                <div class="ob-row" style="margin-bottom:12px">
                  <div class="field"><label>Ime grupe</label><input name="name" value={g.name} maxlength={40} required /></div>
                  <div class="field"><label>Nivo</label><select name="level">{LEVELS.map(([k, t, b]) => <option value={k} selected={g.level === k}>{t} – {b}</option>)}</select></div>
                </div>
              )}
              <textarea name="value" class="md-edit" rows={24}>{d?.value ?? ''}</textarea>
              <div class="form-actions">
                <a href={`/search/${p.id}`} class="btn btn-line btn-sm">Otkaži</a>
                <button type="submit" class="btn btn-go btn-sm">Sačuvaj</button>
              </div>
            </form>
          ) : (
            <div class="prose" style="padding:0">{raw(renderMarkdown(d?.value ?? ''))}</div>
          )}
        </div>
        {g && edit && groups.length > 1 && (
          <form method="post" action={`/search/${g.id}/delete`} style="margin-top:12px" onsubmit="return confirm('Obrisati ovu grupu? Oglasi iz nje ostaju u trackeru.')">
            <button type="submit" class="btn btn-line btn-sm"><Mi n="obrisi" />Obriši grupu</button>
          </form>
        )}
      </div>
    </Layout>,
  );
});

/** Renamed group or changed level: updates its existing jobs. `groups` is the list before the change, so membership is decided by the old name. */
async function moveGroupJobs(db: D1Database, groups: SearchGroup[], g: SearchGroup, name: string, level: GroupLevel): Promise<void> {
  const { results } = await db.prepare('SELECT id, level, risks FROM jobs').all<{ id: number; level: string; risks: string | null }>();
  const rx = new RegExp(`^([ \\t]*[-•*]?[ \\t]*Grupa\\s*:\\s*)${g.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gimu');
  const lv = level === 'head' ? 'head' : 'mid';
  const changed = (results ?? [])
    .filter((j) => groupOfJob(groups, groupLine(j.risks), j.level)?.id === g.id)
    .map((j) => ({ id: j.id, level: level === g.level ? j.level : lv, risks: j.risks && j.risks.replace(rx, (_m, p: string) => p + name), old: j }))
    .filter((j) => j.level !== j.old.level || j.risks !== j.old.risks)
    .map(({ id, level, risks }) => ({ id, level, risks }));
  if (!changed.length) return;
  await db
    .prepare("UPDATE jobs SET level = u.value ->> 'level', risks = u.value ->> 'risks' FROM json_each(?) AS u WHERE jobs.id = u.value ->> 'id'")
    .bind(JSON.stringify(changed))
    .run();
}

searchRoutes.post('/search/:id', async (c) => {
  const db = c.env.DB;
  const id = c.req.param('id');
  const body = await c.req.parseBody();
  const value = String(body.value ?? '').replace(/\r\n/g, '\n');
  if (id === 'common') {
    await setSetting(db, COMMON.key, value);
    return c.redirect('/search/common?ok=1');
  }
  const groups = await getGroups(db);
  const g = groups.find((x) => x.id === id);
  if (!g) return c.redirect('/search');
  let name = String(body.name ?? '').trim().replace(/[\r\n]+/g, ' ').slice(0, 40) || g.name;
  // Names must stay unique: the agent and the „Grupa: …“ lines tell groups apart by name.
  if (groups.some((x) => x.id !== g.id && x.name.toLowerCase() === name.toLowerCase())) name = g.name;
  const level = (['head', 'mid', 'junior'] as const).find((x) => x === body.level) ?? g.level;
  await setSetting(db, groupKey(g.id), value);
  await saveGroups(db, groups.map((x) => (x.id === g.id ? { ...x, name, level } : x)));
  // The jobs already in this group stay in it: new name in their „Grupa: …“ line, new level in jobs.level.
  if (name !== g.name || level !== g.level) await moveGroupJobs(db, groups, g, name, level);
  return c.redirect(`/search/${g.id}?ok=1`);
});

searchRoutes.post('/search/:id/delete', async (c) => {
  const db = c.env.DB;
  const groups = await getGroups(db);
  const id = c.req.param('id');
  if (groups.length <= 1 || !groups.some((g) => g.id === id)) return c.redirect('/search');
  await saveGroups(db, groups.filter((g) => g.id !== id));
  await db.prepare('DELETE FROM app_settings WHERE key = ?').bind(groupKey(id)).run();
  return c.redirect('/search?ok=del');
});
