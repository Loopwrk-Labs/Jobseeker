import { Mi, ToneDot } from '../../views/icon';
import { Hono } from 'hono';
import type { Env, SessionUser, PlatformRow } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, safeUrl, hostOf, fmtDate, fmtDateTime } from '../../views/helpers';
import { notFoundPage } from '../../views/notfound';
import {
  KINDS, KIND_LABEL, ACCOUNTS, ACCOUNT_LABEL, ACCOUNT_TONE, LOGINS, LOGIN_LABEL, LOGIN_TONE,
  ACCESSES, ACCESS_LABEL, ACCESS_DESC, ACCESS_TONE, RESULT_LABEL, RESULT_TONE, PRIORITY_LABEL,
  agentCanRead, attention, pick, type Tone,
} from './meta';

type Vars = { user: SessionUser | null };
export const platformRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

type Row = PlatformRow & { found: number; applied: number; iv: number; last_job: string | null };

const FILTERS = [
  ['search', 'U pretrazi'],
  ['attention', 'Traži pažnju'],
  ['account', 'Sa nalogom'],
  ['off', 'Van pretrage'],
  ['all', 'Sve'],
] as const;
type Filter = (typeof FILTERS)[number][0] | 'readable' | 'login';

function Dot({ tone, children, title }: { tone: Tone; children: any; title?: string }) {
  return <span class={`pf-st pf-${tone}`} data-tip={title}><span class="d"></span>{children}</span>;
}

async function loadAll(db: D1Database): Promise<Row[]> {
  const { results } = await db
    .prepare(
      `SELECT p.*, COALESCE(j.found, 0) AS found, COALESCE(j.applied, 0) AS applied, COALESCE(j.iv, 0) AS iv, j.last_job
         FROM platforms p
         LEFT JOIN (
           SELECT platform_id,
                  COUNT(*) AS found,
                  SUM(applied_at IS NOT NULL OR status IN ('applied', 'interview', 'offer')) AS applied,
                  SUM(status IN ('interview', 'offer') OR stage IN ('screen', 'task', 'interview', 'final', 'offer')) AS iv,
                  MAX(found_at) AS last_job
             FROM jobs WHERE platform_id IS NOT NULL GROUP BY platform_id
         ) j ON j.platform_id = p.id
        ORDER BY p.in_search DESC, p.priority, p.name COLLATE NOCASE`,
    )
    .all<Row>();
  return results ?? [];
}

platformRoutes.get('/platforms', async (c) => {
  const user = c.get('user') as SessionUser;
  const all = await loadAll(c.env.DB);
  const f = pick<Filter>(c.req.query('f'), [...FILTERS.map((x) => x[0]), 'readable', 'login'], 'search');
  const now = Date.now();
  const att = new Map(all.map((p) => [p.id, attention(p, now)]));
  const shown = all.filter((p) =>
    f === 'all' ? true
    : f === 'search' ? p.in_search === 1
    : f === 'off' ? p.in_search === 0
    : f === 'account' ? p.account === 'active' || p.account === 'verify'
    : f === 'readable' ? p.in_search === 1 && agentCanRead(p) === 'yes'
    : f === 'login' ? p.login === 'yes'
    : (att.get(p.id) ?? []).length > 0,
  );
  const counts: Record<Filter, number> = {
    search: all.filter((p) => p.in_search).length,
    attention: all.filter((p) => (att.get(p.id) ?? []).length > 0).length,
    account: all.filter((p) => p.account === 'active' || p.account === 'verify').length,
    off: all.filter((p) => !p.in_search).length,
    all: all.length,
    readable: 0,
    login: 0,
  };
  // A tile with exactly one platform opens it directly.
  // Pločice su jedini filter: klik bira, ponovni klik na aktivnu vraća sve.
  const tileHref = (key: Filter, list: typeof all) => (f === key ? '/platforms?f=all' : list.length === 1 ? `/platforms/${list[0].id}` : `/platforms?f=${key}`);
  const attList = all.filter((p) => (att.get(p.id) ?? []).length > 0);
  const readable = all.filter((p) => p.in_search && agentCanRead(p) === 'yes').length;
  const loggedIn = all.filter((p) => p.login === 'yes').length;
  const lastCheck = all.reduce<string | null>((m, p) => (p.last_checked_at && (!m || p.last_checked_at > m) ? p.last_checked_at : m), null);
  const ok = c.req.query('ok');

  return c.html(
    <Layout title="Platforme" active="platforms" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <b>Platforme</b></>} />
      <div class="content">
        {ok === 'added' && <Flash>Platforma dodata.</Flash>}
        {ok === 'saved' && <Flash>Sačuvano.</Flash>}
        {ok === 'deleted' && <Flash>Platforma obrisana.</Flash>}
        {ok === 'dup' && <Flash kind="warn">Platforma sa tim imenom već postoji.</Flash>}
        <div class="page-head">
          <div>
            <h1>Platforme</h1>
            <div class="sub">
              Agent pretražuje samo platforme koje su uključene u pretragu. Nikad se sam ne prijavljuje: gde treba nalog, koristi samo
              sesiju koju si ti otvorio u Claude browseru, i tamo samo čita.
            </div>
          </div>
        </div>

        <div class="pf-kpis">
          <a href={tileHref('search', all.filter((p) => p.in_search))} class={`pf-kpi${f === 'search' ? ' on' : ''}`}><b>{counts.search}</b><span>u pretrazi</span></a>
          <a href={tileHref('readable', all.filter((p) => p.in_search && agentCanRead(p) === 'yes'))} class={`pf-kpi${f === 'readable' ? ' on' : ''}`}><b>{readable}</b><span>agent sigurno čita</span></a>
          <a href={tileHref('login', all.filter((p) => p.login === 'yes'))} class={`pf-kpi${f === 'login' ? ' on' : ''}`}><b>{loggedIn}</b><span>ulogovan u Claude browseru</span></a>
          <a href={tileHref('attention', attList)} class={`pf-kpi${counts.attention ? ' warn' : ''}${f === 'attention' ? ' on' : ''}`}><b>{counts.attention}</b><span>traži pažnju</span></a>
          <a href={tileHref('off', all.filter((p) => !p.in_search))} class={`pf-kpi${f === 'off' ? ' on' : ''}`}><b>{counts.off}</b><span>van pretrage</span></a>
          <a href="/platforms?f=all" class={`pf-kpi${f === 'all' ? ' on' : ''}`}><b>{counts.all}</b><span>sve platforme</span></a>
        </div>
        <div class="faint pf-last">Poslednja provera agenta: {lastCheck ? fmtDateTime(lastCheck) : '—'}{f !== 'all' && <>. <a href="/platforms?f=all">Prikaži sve</a></>}</div>

        {KINDS.map((kind) => {
          const rows = shown.filter((p) => p.kind === kind);
          if (!rows.length) return null;
          return (
            <section class="pf-group">
              <div class="panel">
              <div class="ch"><h2>{KIND_LABEL[kind]}</h2><span class="tag">{rows.length}</span></div>
              <div class="table-wrap">
                <table class="compact pf-table">
                  <thead>
                    <tr>
                      <th>Platforma</th><th>Nalog</th><th>Claude browser</th><th>Pristup agenta</th>
                      <th>Poslednja provera</th><th title="Nađeno / prijavljeno / razgovori">Učinak</th><th>Pretraga</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((p) => {
                      const warn = att.get(p.id) ?? [];
                      const hasAccount = p.account !== 'excluded' && (p.account !== 'none' || p.access === 'session');
                      const can = agentCanRead(p);
                      const href = safeUrl(p.url);
                      return (
                        <tr id={`p-${p.id}`} class={p.in_search ? '' : 'pf-off'}>
                          <td class="pf-name">
                            <a href={`/platforms/${p.id}`} class="job-title">{p.name}</a>
                            {p.priority === 1 && <span class="pf-prio">glavni</span>}
                            {href && <a class="host" href={href} target="_blank" rel="noopener noreferrer">{hostOf(href)}</a>}
                            {p.notes && <div class="faint pf-note">{p.notes}</div>}
                            {warn.map((w) => <div class="pf-alert"><ToneDot t={/ulog|Potvrdi/i.test(w) ? 'wait' : 'warn'} />{w}</div>)}
                          </td>
                          <td><Dot tone={ACCOUNT_TONE[p.account]}>{ACCOUNT_LABEL[p.account]}</Dot></td>
                          <td>
                            {hasAccount ? (
                              <form method="post" action={`/platforms/${p.id}/login`} class="pf-inline">
                                <select name="login" data-autosubmit aria-label={`Sesija za ${p.name}`} class={`pf-sel pf-${LOGIN_TONE[p.login]}`}>
                                  {LOGINS.map((l) => <option value={l} selected={p.login === l}>{LOGIN_LABEL[l]}</option>)}
                                </select>
                                <noscript><button class="btn btn-line btn-sm" type="submit">OK</button></noscript>
                              </form>
                            ) : <span class="faint">—</span>}
                          </td>
                          <td>
                            <Dot tone={ACCESS_TONE[p.access]} title={ACCESS_DESC[p.access]}>{ACCESS_LABEL[p.access]}</Dot>
                            {p.in_search === 1 && (
                              <div class={`pf-can pf-can-${can}`}>
                                {can === 'yes' ? 'agent čita' : can === 'no' ? 'agent ne vidi oglase' : 'nesigurno'}
                              </div>
                            )}
                          </td>
                          <td class="pf-last">
                            {p.last_checked_at ? (
                              <>
                                {p.last_result && <Dot tone={RESULT_TONE[p.last_result]}>{RESULT_LABEL[p.last_result]}</Dot>}
                                <div class="faint">{fmtDateTime(p.last_checked_at)}{p.last_found != null && `, ${p.last_found} oglasa`}</div>
                                {p.last_note && <div class="faint pf-note">{p.last_note}</div>}
                              </>
                            ) : <span class="faint">nikad</span>}
                          </td>
                          <td class="mono pf-perf" data-tip={p.last_job ? `Poslednji oglas: ${fmtDate(p.last_job)}` : undefined}>
                            {p.found ? <a href={`/jobs?platform=${p.id}`}>{p.found} / {p.applied} / {p.iv}</a> : <span class="faint">—</span>}
                          </td>
                          <td>
                            {p.account === 'excluded' ? <span class="faint">isključeno</span> : (
                              <form method="post" action={`/platforms/${p.id}/toggle`}>
                                <button type="submit" class={`pf-toggle${p.in_search ? ' on' : ''}`} aria-pressed={p.in_search ? 'true' : 'false'}
                                  data-tip={p.in_search ? 'Isključi iz pretrage' : 'Uključi u pretragu'}>
                                  <span class="k"></span>{p.in_search ? 'Da' : 'Ne'}
                                </button>
                              </form>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </div>
            </section>
          );
        })}
        {shown.length === 0 && <div class="panel faint">Ovde trenutno nema ničega.</div>}

        <details class="panel more-p" id="dodaj">
          <summary class="fold">Dodaj platformu</summary>
          <PlatformForm action="/platforms" submit="Dodaj" />
        </details>

        <div class="pf-legend">
          <b>Kako se čita:</b> <b>Nalog</b> je tvoj nalog na platformi. <b>Claude browser</b> je da li si ulogovan u browseru koji agent
          koristi; to menjaš ti, a agent stavlja „Sesija istekla“ kad naiđe na login. <b>Pristup agenta</b>: {ACCESSES.map((a) => `${ACCESS_LABEL[a]}: ${ACCESS_DESC[a]}`).join(' ')}
          {' '}<b>Učinak</b> je nađeno / prijavljeno / razgovori za oglase koje je agent vezao za tu platformu.
        </div>
      </div>
    </Layout>,
  );
});

function PlatformForm({ p, action, submit }: { p?: PlatformRow; action: string; submit: string }) {
  return (
    <form method="post" action={action}>
      <div class="form-grid three">
        <div class="field"><label>Naziv *</label><input name="name" required value={p?.name ?? ''} maxlength={80} /></div>
        <div class="field"><label>Sajt</label><input name="url" type="url" value={p?.url ?? ''} placeholder="https://" /></div>
        <div class="field">
          <label>Vrsta</label>
          <select name="kind">{KINDS.map((k) => <option value={k} selected={(p?.kind ?? 'board') === k}>{KIND_LABEL[k]}</option>)}</select>
        </div>
        <div class="field">
          <label>Nalog</label>
          <select name="account">{ACCOUNTS.map((a) => <option value={a} selected={(p?.account ?? 'none') === a}>{ACCOUNT_LABEL[a]}</option>)}</select>
        </div>
        <div class="field">
          <label>Claude browser</label>
          <select name="login">{LOGINS.map((l) => <option value={l} selected={(p?.login ?? 'unknown') === l}>{LOGIN_LABEL[l]}</option>)}</select>
        </div>
        <div class="field">
          <label>Pristup agenta</label>
          <select name="access">{ACCESSES.map((a) => <option value={a} selected={(p?.access ?? 'unknown') === a}>{ACCESS_LABEL[a]}</option>)}</select>
        </div>
        <div class="field">
          <label>Prioritet</label>
          <select name="priority">{[1, 2, 3].map((n) => <option value={String(n)} selected={(p?.priority ?? 2) === n}>{PRIORITY_LABEL[n]}</option>)}</select>
        </div>
        <div class="field">
          <label>U pretrazi</label>
          <select name="in_search"><option value="1" selected={(p?.in_search ?? 1) === 1}>Da</option><option value="0" selected={p?.in_search === 0}>Ne</option></select>
        </div>
      </div>
      <div class="field">
        <label>URL pretrage (agent zamenjuje &lt;upit&gt;)</label>
        <input name="search_url" value={p?.search_url ?? ''} placeholder="https://primer.com/jobs?q=<upit>" />
      </div>
      <div class="field"><label>Beleške</label><textarea name="notes" rows={2}>{p?.notes ?? ''}</textarea></div>
      <div class="form-actions"><button type="submit" class="btn btn-solid btn-sm">{submit}</button></div>
    </form>
  );
}

function readForm(b: Record<string, unknown>) {
  const s = (k: string, max = 500) => String(b[k] ?? '').trim().slice(0, max) || null;
  const url = s('url');
  return {
    name: s('name', 80),
    url: url && safeUrl(url) ? url : null,
    search_url: s('search_url'),
    kind: pick(b.kind, KINDS, 'board'),
    account: pick(b.account, ACCOUNTS, 'none'),
    login: pick(b.login, LOGINS, 'unknown'),
    access: pick(b.access, ACCESSES, 'unknown'),
    priority: Number(pick(b.priority, ['1', '2', '3'] as const, '2')),
    in_search: b.in_search === '0' ? 0 : 1,
    notes: s('notes', 2000),
  };
}

platformRoutes.post('/platforms', async (c) => {
  const v = readForm(await c.req.parseBody());
  if (!v.name) return c.redirect('/platforms');
  const exists = await c.env.DB.prepare('SELECT id FROM platforms WHERE name = ? COLLATE NOCASE').bind(v.name).first();
  if (exists) return c.redirect('/platforms?f=all&ok=dup');
  const r = await c.env.DB
    .prepare('INSERT INTO platforms (name, url, search_url, kind, account, login, access, priority, in_search, notes) VALUES (?,?,?,?,?,?,?,?,?,?) RETURNING id')
    .bind(v.name, v.url, v.search_url, v.kind, v.account, v.login, v.access, v.priority, v.account === 'excluded' ? 0 : v.in_search, v.notes)
    .first<{ id: number }>();
  return c.redirect(`/platforms?f=all&ok=added#p-${r?.id ?? ''}`);
});

platformRoutes.get('/platforms/:id', async (c) => {
  const user = c.get('user') as SessionUser;
  const id = Number(c.req.param('id'));
  const p = await c.env.DB.prepare('SELECT * FROM platforms WHERE id = ?').bind(id).first<PlatformRow>();
  if (!p) return notFoundPage(c, 'Ta platforma ne postoji.', '/platforms', 'Nazad na platforme');
  const { results } = await c.env.DB
    .prepare('SELECT id, company, title, status, found_at FROM jobs WHERE platform_id = ? ORDER BY found_at DESC, id DESC LIMIT 15')
    .bind(id)
    .all<{ id: number; company: string; title: string; status: string; found_at: string }>();
  const warn = attention(p);
  return c.html(
    <Layout title={p.name} active="platforms" user={user}>
      <Topbar crumb={<><a href="/agent">Agent</a> / <a href="/platforms">Platforme</a> / <b>{p.name}</b></>} />
      <div class="content">
        {c.req.query('ok') === 'saved' && <Flash>Sačuvano.</Flash>}
        <div class="page-head">
          <div>
            <h1>{p.name}</h1>
            <div class="sub">
              {safeUrl(p.url) && <a href={safeUrl(p.url)!} target="_blank" rel="noopener noreferrer">{hostOf(p.url)} ↗</a>}
              {' '}{KIND_LABEL[p.kind]}, dodato {fmtDate(p.created_at)}
            </div>
          </div>
        </div>
        {warn.length > 0 && <div class="panel pf-attn">{warn.map((w) => <div class="pf-alert"><ToneDot t={/ulog|Potvrdi/i.test(w) ? 'wait' : 'warn'} />{w}</div>)}</div>}
        <div class="panel">
          <div class="panel-head"><h3>Podešavanja</h3></div>
          <PlatformForm p={p} action={`/platforms/${p.id}`} submit="Sačuvaj" />
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Poslednja provera agenta</h3></div>
          {p.last_checked_at ? (
            <p>
              {p.last_result && <Dot tone={RESULT_TONE[p.last_result]}>{RESULT_LABEL[p.last_result]}</Dot>}{' '}
              <span class="mono">{fmtDateTime(p.last_checked_at)}</span>
              {p.last_found != null && <> · {p.last_found} relevantnih oglasa</>}
              {p.last_note && <><br /><span class="faint">{p.last_note}</span></>}
            </p>
          ) : <p class="faint">Agent još nije zabeležio proveru ove platforme.</p>}
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Oglasi sa ove platforme</h3></div>
          <div class="table-wrap"><table class="tb">
            <tbody>
              {(results ?? []).length === 0 && <tr><td class="faint">Još nema oglasa vezanih za ovu platformu.</td></tr>}
              {(results ?? []).map((j) => (
                <tr><td><a href={`/jobs/${j.id}`} class="job-title">{j.title}</a> <span class="faint" data-pii>{j.company}</span></td><td class="faint">{fmtDate(j.found_at)}</td></tr>
              ))}
            </tbody>
          </table></div>
        </div>
        <form method="post" action={`/platforms/${p.id}/delete`} class="pf-del" data-confirm={`Obrisati ${p.name}? Oglasi ostaju, samo gube vezu sa platformom.`}>
          <button class="btn btn-line btn-sm" type="submit"><Mi n="obrisi" />Obriši platformu</button>
        </form>
      </div>
    </Layout>,
  );
});

platformRoutes.post('/platforms/:id', async (c) => {
  const id = Number(c.req.param('id'));
  const v = readForm(await c.req.parseBody());
  if (!v.name) return c.redirect(`/platforms/${id}`);
  const clash = await c.env.DB.prepare('SELECT id FROM platforms WHERE name = ? COLLATE NOCASE AND id != ?').bind(v.name, id).first();
  if (clash) return c.redirect('/platforms?f=all&ok=dup');
  await c.env.DB
    .prepare(
      `UPDATE platforms SET name=?, url=?, search_url=?, kind=?, account=?, login=?, access=?, priority=?, in_search=?, notes=?, updated_at=datetime('now') WHERE id=?`,
    )
    .bind(v.name, v.url, v.search_url, v.kind, v.account, v.login, v.access, v.priority, v.account === 'excluded' ? 0 : v.in_search, v.notes, id)
    .run();
  return c.redirect(`/platforms/${id}?ok=saved`);
});

platformRoutes.post('/platforms/:id/toggle', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB
    .prepare(`UPDATE platforms SET in_search = 1 - in_search, updated_at = datetime('now') WHERE id = ? AND account != 'excluded'`)
    .bind(id)
    .run();
  return c.redirect(`${backTo(c.req.header('Referer'))}#p-${id}`);
});

platformRoutes.post('/platforms/:id/login', async (c) => {
  const id = Number(c.req.param('id'));
  const b = await c.req.parseBody();
  const login = pick(b.login, LOGINS, 'unknown');
  await c.env.DB.prepare(`UPDATE platforms SET login = ?, updated_at = datetime('now') WHERE id = ?`).bind(login, id).run();
  return c.redirect(`${backTo(c.req.header('Referer'))}#p-${id}`);
});

platformRoutes.post('/platforms/:id/delete', async (c) => {
  const id = Number(c.req.param('id'));
  await c.env.DB.batch([
    c.env.DB.prepare('UPDATE jobs SET platform_id = NULL WHERE platform_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM platforms WHERE id = ?').bind(id),
  ]);
  return c.redirect('/platforms?f=all&ok=deleted');
});

/** Back to the same /platforms list view (keeps the filter tab), never off-site. */
function backTo(ref: string | undefined): string {
  try {
    if (ref) {
      const u = new URL(ref);
      if (u.pathname === '/platforms') {
        const f = u.searchParams.get('f');
        return f ? `/platforms?f=${encodeURIComponent(f)}` : '/platforms';
      }
    }
  } catch { /* ignore */ }
  return '/platforms';
}
