// "Pretraga po stubovima": three pillars (Head/Senior, Mid, Junior ops) plus the
// shared rules. Each lives in its own app_settings key; the agent reads criteria%.
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, fmtDateTime } from '../../views/helpers';
import { renderMarkdown } from '../../lib/markdown';
import { getSetting, setSetting } from '../settings/service';
import { parseRisks } from '../jobs/facts';
import commonMd from '../../seed/common.md';
import headMd from '../../seed/head.md';
import midMd from '../../seed/mid.md';
import juniorMd from '../../seed/junior.md';

type Vars = { user: SessionUser | null };
export const searchRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const PILLARS = [
  { id: 'common', key: 'criteria', title: 'Zajedničko za sve', color: 'var(--ink-faint)', blurb: 'Važi za sva tri stuba: tvrdi filteri, opšta ocena, firme, izvori, protokol protiv blokade i rezime.', seed: commonMd },
  { id: 'head', key: 'criteria_head', title: 'Head/Senior', color: '#4f8cff', blurb: 'Head i Director uloge, AI transformacija, fractional i interim.', seed: headMd },
  { id: 'mid', key: 'criteria_mid', title: 'Mid', color: 'var(--go)', blurb: 'PM, delivery, implementation, Quickbase/low-code, Upwork.', seed: midMd },
  { id: 'junior', key: 'criteria_junior', title: 'Junior ops/admin', color: '#f5a524', blurb: 'Operations i admin uloge, CRM, data, paralelni prihod.', seed: juniorMd },
] as const;
type Pillar = (typeof PILLARS)[number];

/** First run: split the old single "criteria" text into pillars. */
async function ensureSeeded(db: D1Database) {
  if (await getSetting(db, 'criteria_head')) return;
  const old = await getSetting(db, 'criteria');
  if (old) await setSetting(db, 'criteria_legacy', old.value);
  for (const p of PILLARS) await setSetting(db, p.key, p.seed);
}

const firstList = (md: string) =>
  (md.match(/^## Upiti[\s\S]*?(?=^## |$(?![\s\S]))/m)?.[0] ?? '').match(/\*\*[^*]+ (\d+):\*\*/g)?.map((x) => Number(x.match(/(\d+):/)![1])).reduce((a, b) => a + b, 0) ?? 0;

function pillarOf(risks: string | null, level: string): Pillar['id'] {
  const g = (parseRisks(risks).facts.find((f) => f.key === 'group')?.head ?? '').toLowerCase();
  if (g.includes('junior')) return 'junior';
  if (g.includes('head') || g.includes('senior') || g.includes('fraction') || g.includes('interim')) return 'head';
  return level === 'head' ? 'head' : 'mid';
}

searchRoutes.get('/search', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  await ensureSeeded(db);
  const data = await Promise.all(PILLARS.map((p) => getSetting(db, p.key)));
  const { results } = await db.prepare("SELECT risks, level, status FROM jobs WHERE status <> 'rejected'").all<{ risks: string | null; level: string; status: string }>();
  const active: Record<string, number> = { head: 0, mid: 0, junior: 0 };
  for (const j of results ?? []) active[pillarOf(j.risks, j.level)]++;
  return c.html(
    <Layout title="Pretraga po stubovima" active="search" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <b>Pretraga</b></>} />
      <div class="content" style="max-width:1100px">
        <div class="page-head">
          <div>
            <h1>Pretraga po stubovima</h1>
            <div class="sub">Svaki stub ima svoje uloge, ocenu, upite i izvore. Agent čita sve četiri kartice pre svake pretrage.</div>
          </div>
        </div>
        <div class="pl-grid">
          {PILLARS.map((p, i) => (
            <a href={`/search/${p.id}`} class={`pl-card${p.id === 'common' ? ' common' : ''}`} style={`--pc:${p.color}`}>
              <div class="pl-top"><span class="pl-dot"></span><b>{p.title}</b></div>
              <div class="pl-blurb">{p.blurb}</div>
              <div class="pl-meta">
                {p.id !== 'common' && <span><b>{active[p.id]}</b> aktivnih oglasa</span>}
                {p.id !== 'common' && <span><b>{firstList(data[i]?.value ?? '')}</b> upita po pokretanju</span>}
                {data[i] && <span class="faint">izmenjeno {fmtDateTime(data[i]!.updated_at)}</span>}
              </div>
              <span class="pl-open">Otvori →</span>
            </a>
          ))}
        </div>
      </div>
    </Layout>,
  );
});

searchRoutes.get('/search/:id', async (c) => {
  const user = c.get('user') as SessionUser;
  const p = PILLARS.find((x) => x.id === c.req.param('id'));
  if (!p) return c.redirect('/search');
  await ensureSeeded(c.env.DB);
  const d = await getSetting(c.env.DB, p.key);
  const edit = c.req.query('edit') === '1';
  return c.html(
    <Layout title={`Pretraga · ${p.title}`} active="search" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <a href="/search">Pretraga</a> / <b>{p.title}</b></>} />
      <div class="content" style="max-width:920px">
        {c.req.query('ok') && <Flash>Sačuvano. Agent koristi novu verziju od sledećeg pokretanja.</Flash>}
        <div class="page-head">
          <div>
            <div class="eyebrow" style={`color:${p.color}`}>Stub</div>
            <h1>{p.title}</h1>
            <div class="sub">{p.blurb}</div>
          </div>
          {!edit && <a href={`/search/${p.id}?edit=1`} class="btn btn-go btn-sm">Izmeni</a>}
        </div>
        <nav class="pl-switch">{PILLARS.map((x) => <a href={`/search/${x.id}`} class={x.id === p.id ? 'on' : ''} style={`--pc:${x.color}`}><span class="pl-dot"></span>{x.title}</a>)}</nav>
        <div class="panel pl-doc" style={`--pc:${p.color}`}>
          {edit ? (
            <form method="post" action={`/search/${p.id}`}>
              <textarea name="value" class="md-edit" rows={28}>{d?.value ?? ''}</textarea>
              <div class="form-actions">
                <a href={`/search/${p.id}`} class="btn btn-line btn-sm">Otkaži</a>
                <button type="submit" class="btn btn-go btn-sm">Sačuvaj</button>
              </div>
            </form>
          ) : (
            <div class="prose" style="padding:0">{raw(renderMarkdown(d?.value ?? ''))}</div>
          )}
        </div>
      </div>
    </Layout>,
  );
});

searchRoutes.post('/search/:id', async (c) => {
  const p = PILLARS.find((x) => x.id === c.req.param('id'));
  if (!p) return c.redirect('/search');
  const body = await c.req.parseBody();
  await setSetting(c.env.DB, p.key, String(body.value ?? '').replace(/\r\n/g, '\n'));
  return c.redirect(`/search/${p.id}?ok=1`);
});
