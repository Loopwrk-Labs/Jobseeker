import { Hono } from 'hono';
import type { Env, SessionUser, ExcludedRow } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Icon, Mi } from '../../views/icon';
import { Flash, safeUrl, hostOf, fmtDate } from '../../views/helpers';

type Vars = { user: SessionUser | null };
export const excludedRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

excludedRoutes.get('/excluded', async (c) => {
  const user = c.get('user') as SessionUser;
  const { results } = await c.env.DB.prepare('SELECT * FROM excluded WHERE COALESCE(hidden, 0) = 0 ORDER BY created_at DESC, id DESC').all<ExcludedRow>();
  const rows = results ?? [];
  const ok = c.req.query('ok');
  return c.html(
    <Layout title="Izbačeni" active="excluded" user={user}>
      <Topbar crumb={<><a href="/jobs">Oglasi</a> / <b>Izbačeni</b></>} />
      <div class="content ex-page">
        {ok === 'added' && <Flash>Dodato na listu.</Flash>}
        {ok === 'removed' && <Flash>Uklonjeno sa liste. Agent može ponovo da nađe ovaj oglas.</Flash>}
        {ok === 'restored' && <Flash>Oglas je vraćen u „Za pregled“.</Flash>}
        {ok === 'purged' && <Flash>Obrisano sa liste. Agent ga i dalje preskače.</Flash>}
        <div class="page-head">
          <div>
            <h1>Izbačeni</h1>
            <div class="sub">{rows.length} na listi. Agent čita ovu listu pre svakog upisa i preskače sve što je ovde.</div>
          </div>
          {rows.some((r) => r.title && !(r.reason ?? '').trim()) && <a href="/excluded/reasons" class="btn btn-line btn-sm">Dopuni razloge ({rows.filter((r) => r.title && !(r.reason ?? '').trim()).length})</a>}
        </div>
        <details class="panel more-p" open={rows.length === 0}>
          <summary class="fold">Dodaj firmu ili poziciju ručno</summary>
        <form method="post" action="/excluded">
          <div class="form-grid four">
            <div class="field"><label>Firma *</label><input name="company" required /></div>
            <div class="field"><label>Pozicija (prazno = cela firma)</label><input name="title" /></div>
            <div class="field"><label>Razlog</label><input name="reason" /></div>
            <div class="field"><label>Nivo</label><input name="level" list="xgLevels" placeholder="Head/Senior, Mid…" /></div>
          </div>
          <div class="form-actions"><button type="submit" class="btn btn-solid btn-sm">Dodaj na listu</button></div>
        </form>
        </details>
        <div class="xg-bar">
          <span class="faint" id="xgCount">{rows.length} redova</span>
          <button type="button" class="btn btn-line btn-sm" id="xgClear" hidden>Poništi filtere</button>
          <span class="faint xg-hint">Klikni na ćeliju da je izmeniš, čuva se sama. Znak pored naziva kolone filtrira kao u Excelu.</span>
        </div>
        <div class="panel flush table-wrap">
          <table class="compact xg" id="xg">
            <thead><tr>
              <th data-col="company">Firma <button type="button" class="xg-f" aria-label="Filter Firma"><Icon n="filter" /></button></th>
              <th data-col="title">Pozicija <button type="button" class="xg-f" aria-label="Filter Pozicija"><Icon n="filter" /></button></th>
              <th data-col="level">Nivo <button type="button" class="xg-f" aria-label="Filter Nivo"><Icon n="filter" /></button></th>
              <th data-col="reason">Razlog <button type="button" class="xg-f" aria-label="Filter Razlog"><Icon n="filter" /></button></th>
              <th>Link</th><th>Nađen</th><th>Izbačen</th><th></th>
            </tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colspan={8} class="faint">Lista je prazna.</td></tr>}
              {rows.map((r) => (
                <tr data-id={r.id}>
                  <td><input class="xg-c strong" data-field="company" value={r.company} required aria-label="Firma" /></td>
                  <td><input class="xg-c" data-field="title" value={r.title ?? ''} placeholder="cela firma" aria-label="Pozicija" /></td>
                  <td><input class="xg-c xg-lvl" data-field="level" value={r.level ?? ''} list="xgLevels" placeholder="—" aria-label="Nivo" /></td>
                  <td><input class="xg-c" data-field="reason" value={r.reason ?? ''} placeholder="dodaj razlog" aria-label="Razlog" /></td>
                  <td>{safeUrl(r.url) ? <a class="host" href={safeUrl(r.url)!} target="_blank" rel="noopener noreferrer">{hostOf(r.url)}</a> : '—'}</td>
                  <td>{r.found_at ? fmtDate(r.found_at) : <span class="faint">—</span>}</td>
                  <td>{fmtDate(r.created_at)}</td>
                  <td>
                    <div class="ex-acts">
                      <form method="post" action={`/excluded/${r.id}/restore`}>
                        <button class="btn btn-sm" type="submit" data-tip={r.job_json ? 'Vraća oglas u „Za pregled“ i skida ga sa ove liste.' : 'Skida sa liste. Oglas je izbačen pre nego što smo čuvali kopiju, pa se ne vraća, ali agent može ponovo da ga nađe.'}>Vrati</button>
                      </form>
                      <form method="post" action={`/excluded/${r.id}/purge`}>
                        <button class="btn btn-sm" type="submit" data-confirm="Sigurno? Klikni ponovo" data-tip="Briše sa liste zauvek. Agent ga i dalje preskače i neće ga vratiti."><Mi n="obrisi" />Obriši trajno</button>
                      </form>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id="xgLevels"><option value="Head/Senior" /><option value="Mid" /><option value="Junior" /></datalist>
        </div>
        <script src="/exgrid.js"></script>
      </div>
    </Layout>,
  );
});

excludedRoutes.post('/excluded', async (c) => {
  const b = await c.req.parseBody();
  const company = String(b.company ?? '').trim();
  if (company) {
    const t = String(b.title ?? '').trim() || null;
    const r = String(b.reason ?? '').trim() || null;
    const l = String(b.level ?? '').trim() || null;
    await c.env.DB.prepare('INSERT INTO excluded (company, title, reason, level) VALUES (?, ?, ?, ?)').bind(company, t, r, l).run();
  }
  return c.redirect('/excluded?ok=added');
});

// Inline edit from the grid: one cell at a time, autosaved.
const EDITABLE = new Set(['company', 'title', 'level', 'reason']);
excludedRoutes.post('/excluded/:id/field', async (c) => {
  const id = Number(c.req.param('id'));
  const b = (await c.req.json().catch(() => ({}))) as { field?: string; value?: string };
  const field = String(b.field ?? '');
  if (!id || !EDITABLE.has(field)) return c.json({ ok: false, error: 'Nepoznato polje.' }, 400);
  const value = String(b.value ?? '').trim().slice(0, 500);
  if (field === 'company' && !value) return c.json({ ok: false, error: 'Firma ne sme biti prazna.' }, 400);
  await c.env.DB.prepare(`UPDATE excluded SET ${field} = ? WHERE id = ?`).bind(value || null, id).run();
  return c.json({ ok: true, value });
});

// Vrati: ako imamo kopiju oglasa, vrati ga u 'review'; u svakom slučaju skini sa liste.
excludedRoutes.post('/excluded/:id/restore', async (c) => {
  const db = c.env.DB;
  const id = Number(c.req.param('id'));
  const row = await db.prepare('SELECT * FROM excluded WHERE id = ?').bind(id).first<ExcludedRow>();
  if (!row) return c.redirect('/excluded');
  let restored = false;
  if (row.job_json) {
    try {
      const job = JSON.parse(row.job_json) as Record<string, unknown>;
      const { results } = await db.prepare("SELECT name FROM pragma_table_info('jobs')").all<{ name: string }>();
      const cols = (results ?? []).map((r) => r.name).filter((n) => n in job && n !== 'id');
      const taken = await db.prepare('SELECT 1 FROM jobs WHERE id = ?').bind(job.id as number).first();
      const useId = !taken && typeof job.id === 'number';
      const names = [...(useId ? ['id'] : []), ...cols];
      const vals = [...(useId ? [job.id] : []), ...cols.map((n) => (n === 'status' ? 'review' : n === 'updated_at' ? new Date().toISOString().replace('T', ' ').slice(0, 19) : job[n] ?? null))];
      await db.prepare(`INSERT INTO jobs (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).bind(...(vals as (string | number | null)[])).run();
      restored = true;
    } catch {
      restored = false;
    }
  }
  await db.prepare('DELETE FROM excluded WHERE id = ?').bind(id).run();
  return c.redirect(`/excluded?ok=${restored ? 'restored' : 'removed'}`);
});

// Obriši trajno: nestaje sa liste, ali red ostaje skriven da ga agent i dalje preskače.
excludedRoutes.post('/excluded/:id/purge', async (c) => {
  await c.env.DB.prepare('UPDATE excluded SET hidden = 1, job_json = NULL WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/excluded?ok=purged');
});

excludedRoutes.post('/excluded/:id/delete', async (c) => {
  await c.env.DB.prepare('DELETE FROM excluded WHERE id = ?').bind(Number(c.req.param('id'))).run();
  return c.redirect('/excluded?ok=removed');
});
