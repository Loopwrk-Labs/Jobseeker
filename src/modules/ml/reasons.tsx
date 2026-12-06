/** Quick review: give a reason to every dismissed job that has none. Feeds the taste model (src/lib/ml.ts). */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { safeUrl, fmtDate } from '../../views/helpers';

type Vars = { user: SessionUser | null };
export const reasonRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

/** Taste reasons teach the model; hard reasons are skipped by it (see NOT_TASTE in lib/ml.ts). */
const TASTE = ['Previše junior', 'Previše senior', 'Sales / prodaja', 'Pogrešan domen', 'Kripto / gambling', 'Previše tehnički (dev)', 'Plata premala', 'Loša firma', 'Ne zanima me'];
const HARD = ['Oglas zatvoren', 'Nije remote', 'Hibrid / relokacija', 'Ne prima Srbiju', 'Sumnja na prevaru'];
const Q = "FROM excluded WHERE title IS NOT NULL AND title <> '' AND (reason IS NULL OR trim(reason) = '')";

reasonRoutes.get('/excluded/reasons', async (c) => {
  const user = c.get('user') as SessionUser;
  const skip = (c.req.query('skip') ?? '').split(',').map(Number).filter(Boolean);
  const [left, row] = await Promise.all([
    c.env.DB.prepare(`SELECT COUNT(*) n ${Q}`).first<{ n: number }>(),
    c.env.DB.prepare(`SELECT id, company, title, url, created_at, job_json ${Q} ${skip.length ? `AND id NOT IN (${skip.map(() => '?').join(',')})` : ''} ORDER BY id DESC LIMIT 1`).bind(...skip).first<{ id: number; company: string; title: string; url: string | null; created_at: string; job_json: string | null }>(),
  ]);
  let desc = '';
  try { desc = row?.job_json ? String(JSON.parse(row.job_json).description ?? '').slice(0, 600) : ''; } catch { /* ignore */ }
  const url = row?.url && safeUrl(row.url);
  const nextSkip = row ? [...skip, row.id].join(',') : '';
  return c.html(
    <Layout title="Razlozi izbacivanja" active="ml" user={user}>
      <Topbar crumb={<><a href="/ml">Model ukusa</a> / <b>Razlozi izbacivanja</b></>} />
      <div class="content">
        <div class="page-head">
          <div>
            <h1>Zašto si izbacio?</h1>
            <div class="sub">Još {left?.n ?? 0} izbačenih oglasa bez razloga. Razlog „ukusa“ uči model šta ti se ne sviđa; tvrdi razlozi (zatvoren, nije remote…) se ne uče. Brojevi na tastaturi biraju razlog.</div>
          </div>
        </div>
        {!row ? (
          <div class="panel"><b>Gotovo.</b> Svi izbačeni oglasi imaju razlog. <a href="/ml">Nazad na Model ukusa →</a></div>
        ) : (
          <div class="panel rs-card">
            <div class="rs-job">
              <div class="rs-title">{row.title}</div>
              <div class="rs-co">{row.company}{row.created_at ? <span class="faint"> · izbačen {fmtDate(row.created_at)}</span> : null}{url ? <> · <a href={url} target="_blank" rel="noopener noreferrer">oglas ↗</a></> : null}</div>
              {desc && <div class="rs-desc">{desc}…</div>}
            </div>
            <form method="post" action={`/excluded/reasons/${row.id}`} class="rs-form" data-full>
              <input type="hidden" name="skip" value={skip.join(',')} />
              <div class="rs-h">Ukus</div>
              <div class="rs-chips">{TASTE.map((r, i) => <button type="submit" name="reason" value={r} class="rs-chip" data-key={String(i + 1)}><kbd>{i + 1}</kbd>{r}</button>)}</div>
              <div class="rs-h">Tvrdi razlog</div>
              <div class="rs-chips">{HARD.map((r) => <button type="submit" name="reason" value={r} class="rs-chip hard">{r}</button>)}</div>
              <div class="rs-own">
                <input name="own" placeholder="Svoj razlog, npr. „previše putovanja“" />
                <button type="submit" class="btn btn-line btn-sm">Sačuvaj</button>
                <a href={`/excluded/reasons?skip=${nextSkip}`} class="btn btn-line btn-sm" style="margin-left:auto">Preskoči →</a>
              </div>
            </form>
          </div>
        )}
      </div>
      {raw(`<script>document.addEventListener('keydown',function(e){if(/INPUT|TEXTAREA/.test(document.activeElement.tagName)||e.metaKey||e.ctrlKey)return;var b=document.querySelector('.rs-chip[data-key="'+e.key+'"]');if(b){e.preventDefault();b.click();}});</script>`)}
    </Layout>,
  );
});

reasonRoutes.post('/excluded/reasons/:id', async (c) => {
  const b = await c.req.parseBody();
  const own = String(b.own ?? '').trim().slice(0, 200);
  const reason = own || String(b.reason ?? '').trim().slice(0, 200);
  const skip = String(b.skip ?? '').replace(/[^\d,]/g, '');
  if (reason) await c.env.DB.prepare('UPDATE excluded SET reason = ? WHERE id = ?').bind(`Alex: ${reason}`, Number(c.req.param('id'))).run();
  return c.redirect(`/excluded/reasons${skip ? `?skip=${skip}` : ''}`);
});
