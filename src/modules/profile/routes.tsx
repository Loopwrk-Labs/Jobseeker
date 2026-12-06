import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, fmtDateTime } from '../../views/helpers';
import { renderMarkdown } from '../../lib/markdown';
import { getSetting, setSetting } from '../settings/service';

type Vars = { user: SessionUser | null };
export const profileRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const SECTIONS = [
  { key: 'profile', title: 'Profil (iz CV-ja)', hint: 'Agent piše cover lettere i CV bulletе samo iz ovoga. Ništa što ovde ne piše ne sme da izmisli.' },
  { key: 'procedure', title: 'Postupak agenta', hint: 'Kako agent popunjava podatke: risks, plata, paketi, Gmail, odbijenice, STAR, provera legitimnosti, faze. Ovde ništa ne izbacuje oglase.' },
] as const;

const PAGES = {
  profile: { path: '/profile', active: 'profile', title: 'Profil', crumb: <><a href="/profile">Ja</a> / <b>Profil</b></>, sub: 'Ko si: iskustvo, rezultati, alati i sertifikati. Agent pre svakog rada čita profil iz baze i iz njega piše prijave.' },
  procedure: { path: '/procedure', active: 'procedure', title: 'Postupak agenta', crumb: <><a href="/agent">Agent</a> / <b>Postupak</b></>, sub: 'Pravila rada agenta. Šta agent traži i šta ulazi u tracker je u Pretrazi po stubovima.' },
} as const;

function settingPage(key: 'profile' | 'procedure') {
  return async (c: any) => {
    const user = c.get('user') as SessionUser;
    const pg = PAGES[key];
    const sec = SECTIONS.find((x) => x.key === key)!;
    const editing = c.req.query('edit') === key;
    const ok = c.req.query('ok');
    const data = await getSetting(c.env.DB, key);
    return c.html(
      <Layout title={pg.title} active={pg.active} user={user}>
        <Topbar crumb={pg.crumb} />
        <div class="content">
          {ok && <Flash>Sačuvano. Agent koristi novu verziju od sledećeg pokretanja.</Flash>}
          <div class="page-head">
            <div>
              <h1>{pg.title}</h1>
              <div class="sub">{pg.sub}</div>
            </div>
          </div>
          {key === 'procedure' && <a href="/search" class="panel pl-link"><b>Pretraga po stubovima →</b><span class="faint">Head/Senior, Mid, Junior ops/admin i zajednička pravila. Šta agent traži i šta ulazi u tracker.</span></a>}
          {key === 'profile' && raw(`<script>if(location.hash==='#procedure')location.replace('/procedure')</script>`)}
          <div class="panel" id={key}>
            <div class="panel-head">
              <h3>{sec.title}</h3>
              <span class="inline-actions">
                {data && <span class="faint mono" style="font-size:.68rem">izmenjeno {fmtDateTime(data.updated_at)}</span>}
                {!editing && <a href={`${pg.path}?edit=${key}#${key}`} class="btn btn-line btn-sm">Izmeni</a>}
              </span>
            </div>
            <div class="faint" style="font-size:.84rem;margin-bottom:12px">{sec.hint}</div>
            {editing ? (
              <form method="post" action={`/profile/${key}`}>
                <textarea name="value" class="md-edit field" style="padding:12px;background:var(--surface-2);border:1px solid var(--hairline-strong);border-radius:4px;color:var(--ink)">{data?.value ?? ''}</textarea>
                <div class="form-actions">
                  <a href={`${pg.path}#${key}`} class="btn btn-line btn-sm">Otkaži</a>
                  <button type="submit" class="btn btn-solid btn-sm">Sačuvaj</button>
                </div>
              </form>
            ) : data ? (
              <div class="prose" style="padding:0">{raw(renderMarkdown(data.value))}</div>
            ) : (
              <div class="faint">Prazno.</div>
            )}
          </div>
        </div>
      </Layout>,
    );
  };
}

profileRoutes.get('/profile', settingPage('profile'));
profileRoutes.get('/procedure', settingPage('procedure'));

profileRoutes.post('/profile/:key', async (c) => {
  const key = c.req.param('key');
  if (!SECTIONS.some((s) => s.key === key)) return c.text('Nepoznato.', 404);
  const body = await c.req.parseBody();
  await setSetting(c.env.DB, key, String(body.value ?? '').replace(/\r\n/g, '\n'));
  return c.redirect(`${key === 'procedure' ? '/procedure' : '/profile'}?ok=1#${key}`);
});
