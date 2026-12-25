import { Mi } from '../../views/icon';
import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Door, Layout } from '../../views/layout';
import { Flash, fmtDateTime } from '../../views/helpers';
import { TENANT_DBS, dbFor, isTenantKey } from '../../lib/tenant';
import { migrate } from '../../lib/migrate';
import { syncTesterPlatforms } from '../../lib/testerPlatforms';
import { hashPassword, randomToken } from '../../lib/password';
import { createSession, setSessionCookie } from '../auth/session';

type Vars = { user: SessionUser | null };
export const userRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

export const isOwner = (u: SessionUser | null | undefined) => !!u && u.role === 'admin' && (u.db ?? 'DB') === 'DB';
const main = (env: Env) => env.MAIN ?? env.DB;

interface InviteRow { token: string; db: string; name: string | null; created_at: string; used_at: string | null; used_by: number | null }
interface UserRow { id: number; name: string; email: string; role: string; db: string; last_seen_at: string | null; created_at: string }

/**
 * Prepares a tester database: schema plus a clean list of job platforms. The migration itself fills in the owner's
 * old list (29.11.), so a database nobody uses yet always gets the current one (src/lib/testerPlatforms.ts);
 * after that the list follows the tester's own answers in onboarding.
 */
export async function prepareTenant(env: Env, key: string): Promise<void> {
  const db = dbFor(env, key);
  if (!db || key === 'DB') return;
  await migrate(db);
  const used = await db.prepare("SELECT (SELECT COUNT(*) FROM jobs) + (SELECT COUNT(*) FROM app_settings WHERE key IN ('onboarding', 'onboarding_done', 'profile')) AS n").first<{ n: number }>();
  const has = await db.prepare('SELECT COUNT(*) AS n FROM platforms').first<{ n: number }>();
  if (!used?.n || !has?.n) await syncTesterPlatforms(main(env), db, {});
}

/** Radna verzija: šta tester dobija i šta se od njega očekuje. Isti tekst na pozivnici i na strani Agent. */
export const TesterNote = () => (
  <div class="tn">
    <b>Ovo je radna verzija</b>
    <p>Aplikacija je pravljena prvo za Alexa i još se menja, pa ponešto neće odmah raditi kako treba. Zato si tu.</p>
    <ol>
      <li>Završi uvod, oko 10 minuta.</li>
      <li>Sa računara poveži svoj AI i pusti agenta da radi.</li>
      <li>Kad nešto ne radi ili te zbuni, pošalji Alexu snimak ekrana i jednu rečenicu.</li>
    </ol>
  </div>
);

// ------------------------------------------------------------------ owner: Korisnici i pozivnice

userRoutes.get('/users', async (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.redirect('/');
  const db = main(c.env);
  const [{ results: users }, { results: invites }, { results: access }] = await Promise.all([
    db.prepare("SELECT id, name, email, role, COALESCE(db, 'DB') AS db, last_seen_at, created_at FROM users ORDER BY id").all<UserRow>(),
    db.prepare('SELECT * FROM invites WHERE used_at IS NULL ORDER BY created_at DESC').all<InviteRow>(),
    db.prepare('SELECT a.started_at, a.ended_at, a.edits, u.name FROM admin_access a JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 10')
      .all<{ started_at: string; ended_at: string | null; edits: number; name: string }>()
      .catch(() => ({ results: [] as { started_at: string; ended_at: string | null; edits: number; name: string }[] })),
  ]);
  const taken = new Set([...(users ?? []).map((u) => u.db), ...(invites ?? []).map((i) => i.db)]);
  const free = TENANT_DBS.filter((k) => !taken.has(k) && dbFor(c.env, k));
  const origin = new URL(c.req.url).origin;
  const ok = c.req.query('ok');
  return c.html(
    <Layout title="Korisnici" active="profile" user={user}>
      <div class="content narrow">
        {ok === 'inv' && <Flash>Pozivnica je napravljena. Kopiraj link i pošalji ga prijatelju.</Flash>}
        {ok === 'rev' && <Flash>Pozivnica je povučena.</Flash>}
        {ok === 'del' && <Flash>Nalog je obrisan, sa svim podacima. Mesto je ponovo slobodno.</Flash>}
        {ok === 'full' && <Flash kind="err">Nema slobodnih mesta. Svaki tester ima svoju bazu, a na besplatnom Cloudflare planu ima mesta za 4.</Flash>}
        <div class="page-head">
          <div>
            <h1>Korisnici</h1>
            <div class="sub">Svaki tester ima svoju zasebnu bazu i vidi samo svoje podatke. Slobodnih mesta: {free.length} od {TENANT_DBS.length}.</div>
          </div>
          <form method="post" action="/users/invite" class="us-inv" data-full>
            <input name="name" placeholder="Ime prijatelja (opciono)" aria-label="Ime prijatelja" />
            <button type="submit" class="btn btn-go btn-sm" disabled={free.length === 0}>Napravi pozivnicu</button>
          </form>
        </div>

        {(invites ?? []).length > 0 && (
          <div class="panel">
            <div class="panel-head"><h3>Pozivnice na čekanju</h3></div>
            {(invites ?? []).map((i) => {
              const link = `${origin}/invite/${i.token}`;
              return (
                <div class="us-row">
                  <div class="us-who"><b>{i.name ?? 'Bez imena'}</b><span class="faint">napravljena {fmtDateTime(i.created_at)}, mesto {i.db.replace('DB_U', '')}</span></div>
                  <input readonly value={link} onclick="this.select()" class="us-link" />
                  <button type="button" class="btn btn-solid btn-sm" data-copy-text={link}><Mi n="kopiraj" />Kopiraj</button>
                  <form method="post" action={`/users/invite/${i.token}/revoke`} data-full><button type="submit" class="btn btn-sm " data-confirm="Sigurno?">Povuci</button></form>
                </div>
              );
            })}
          </div>
        )}

        <div class="panel">
        <p class="lead">Ime i email menjaš klikom na ćeliju, čuva se samo. Email je adresa za prijavu.</p>
        <div class="table-wrap">
          <table class="compact xg" id="ug">
            <thead><tr><th>Ime</th><th>Email</th><th>Uloga</th><th>Baza</th><th>Poslednja poseta</th><th></th></tr></thead>
            <tbody>
              {(users ?? []).map((u) => (
                <tr data-id={u.id}>
                  <td data-pii><input class="xg-c strong" data-field="name" value={u.name} required maxlength={80} aria-label="Ime" /></td>
                  <td data-pii><input class="xg-c" data-field="email" type="email" value={u.email} required aria-label="Email" /></td>
                  <td>{u.db === 'DB' ? 'vlasnik' : 'tester'}</td>
                  <td>{u.db === 'DB' ? 'glavna' : `mesto ${u.db.replace('DB_U', '')}`}</td>
                  <td>{u.last_seen_at ? fmtDateTime(u.last_seen_at) : '—'}</td>
                  <td style="text-align:right;white-space:nowrap">
                    {u.db !== 'DB' && (
                      <form method="post" action={`/users/${u.id}/impersonate`} data-full style="display:inline">
                        <button type="submit" class="btn btn-line btn-sm" title="Otvara njegov nalog u režimu samo gledanja (1 sat). Izmene se uključuju posebno.">Uđi kao</button>
                      </form>
                    )}{' '}
                    {u.db !== 'DB' && (
                      <form method="post" action={`/users/${u.id}/delete`} data-full style="display:inline">
                        <button type="submit" class="btn btn-sm " data-confirm="Obriši nalog i sve podatke?" title="Briše nalog, sesije i celu bazu ovog testera. Ne može da se vrati."><Mi n="obrisi" />Obriši</button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </div>
        {(access ?? []).length > 0 && (
          <div class="panel">
            <div class="panel-head"><h3>Tvoji pristupi tuđim nalozima</h3><span class="faint" style="font-size:.9rem">vidiš samo ti</span></div>
            <div class="table-wrap"><table class="tb txt">
              <thead><tr><th>Korisnik</th><th>Početak</th><th>Kraj</th><th>Izmene</th></tr></thead>
              <tbody>{(access ?? []).map((a) => <tr><td data-pii>{a.name}</td><td>{fmtDateTime(a.started_at)}</td><td>{a.ended_at ? fmtDateTime(a.ended_at) : 'isteklo ili otvoreno'}</td><td>{a.edits ? 'uključene' : 'samo gledanje'}</td></tr>)}</tbody>
            </table></div>
          </div>
        )}
        <script src="/usersgrid.js" defer></script>
      </div>
    </Layout>,
  );
});

// Grid izmena (#5): ime i email korisnika. Samo vlasnik. Ime se menja samo na listi i u meniju,
// a profil (koji agent čita) korisnik menja sam.
userRoutes.post('/users/:id/field', async (c) => {
  if (!isOwner(c.get('user'))) return c.json({ ok: false, error: 'Samo vlasnik.' }, 403);
  const id = Number(c.req.param('id'));
  let b: { field?: string; value?: string } = {};
  try { b = await c.req.json(); } catch { /* empty */ }
  const v = String(b.value ?? '').trim();
  const db = main(c.env);
  if (b.field === 'name') {
    if (!v || v.length > 80) return c.json({ ok: false, error: 'Ime mora imati 1–80 znakova.' }, 400);
    await db.prepare('UPDATE users SET name = ? WHERE id = ?').bind(v, id).run();
    return c.json({ ok: true });
  }
  if (b.field === 'email') {
    const e = v.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) || e.length > 200) return c.json({ ok: false, error: 'Neispravan email.' }, 400);
    const taken = await db.prepare('SELECT id FROM users WHERE lower(email) = ? AND id <> ?').bind(e, id).first();
    if (taken) return c.json({ ok: false, error: 'Taj email već koristi drugi nalog.' }, 409);
    await db.prepare('UPDATE users SET email = ? WHERE id = ?').bind(e, id).run();
    return c.json({ ok: true });
  }
  return c.json({ ok: false, error: 'Ovo polje ne može da se menja.' }, 400);
});

userRoutes.post('/users/invite', async (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.redirect('/');
  const db = main(c.env);
  const name = String((await c.req.parseBody()).name ?? '').trim().slice(0, 80) || null;
  const [{ results: users }, { results: invites }] = await Promise.all([
    db.prepare("SELECT COALESCE(db, 'DB') AS db FROM users").all<{ db: string }>(),
    db.prepare('SELECT db FROM invites WHERE used_at IS NULL').all<{ db: string }>(),
  ]);
  const taken = new Set([...(users ?? []).map((u) => u.db), ...(invites ?? []).map((i) => i.db)]);
  const slot = TENANT_DBS.find((k) => !taken.has(k) && dbFor(c.env, k));
  if (!slot) return c.redirect('/users?ok=full');
  await prepareTenant(c.env, slot);
  await db.prepare('INSERT INTO invites (token, db, name) VALUES (?, ?, ?)').bind(randomToken(24), slot, name).run();
  return c.redirect('/users?ok=inv');
});

/** Empties a tester's database completely, so the slot can be handed out fresh. */
async function wipeTenant(env: Env, key: string): Promise<void> {
  const db = dbFor(env, key);
  if (!db || key === 'DB' || !isTenantKey(key)) return;
  const { results } = await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'").all<{ name: string }>();
  const names = (results ?? []).map((r) => r.name);
  if (names.length) await db.batch([db.prepare('PRAGMA defer_foreign_keys = on'), ...names.map((n) => db.prepare(`DROP TABLE IF EXISTS "${n.replace(/"/g, '')}"`))]);
}

userRoutes.post('/users/:id/delete', async (c) => {
  if (!isOwner(c.get('user'))) return c.redirect('/');
  const db = main(c.env);
  const u = await db.prepare('SELECT id, db FROM users WHERE id = ?').bind(Number(c.req.param('id'))).first<{ id: number; db: string | null }>();
  if (!u || !u.db || u.db === 'DB' || !isTenantKey(u.db)) return c.redirect('/users');
  await wipeTenant(c.env, u.db);
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(u.id),
    db.prepare('DELETE FROM invites WHERE used_by = ? OR (db = ? AND used_at IS NULL)').bind(u.id, u.db),
    db.prepare('DELETE FROM users WHERE id = ?').bind(u.id),
  ]);
  return c.redirect('/users?ok=del');
});

userRoutes.post('/users/invite/:token/revoke', async (c) => {
  if (!isOwner(c.get('user'))) return c.redirect('/');
  await main(c.env).prepare('DELETE FROM invites WHERE token = ? AND used_at IS NULL').bind(c.req.param('token')).run();
  return c.redirect('/users?ok=rev');
});

// ------------------------------------------------------------------ public: prihvatanje pozivnice

function InvitePage({ inv, err }: { inv: InviteRow; err?: string }) {
  return (
    <Door title="Pozivnica">
      <section class="door-card">
        <h1>Zdravo{inv.name ? `, ${inv.name}` : ''}.</h1>
        <p class="lead">Alex te poziva da probaš Jobseeker: lični tracker za traženje posla sa agentom koji traži oglase umesto tebe. Napravi nalog, pa za par minuta podešavaš svoj profil.</p>
        <TesterNote />
        {err && <div class="error-box">{err}</div>}
        <form method="post">
          <div class="field"><label for="in">Ime i prezime</label><input id="in" name="name" required value={inv.name ?? ''} autocomplete="name" /></div>
          <div class="field"><label for="ie">Email</label><input id="ie" name="email" type="email" required autocomplete="email" /></div>
          <div class="field"><label for="ip">Lozinka (najmanje 10 karaktera)</label><input id="ip" name="password" type="password" required minlength={10} autocomplete="new-password" /></div>
          <button type="submit" class="btn btn-go">Napravi nalog</button>
        </form>
      </section>
      <p class="door-note">Tvoji podaci su u tvojoj zasebnoj bazi i drugi testeri ih ne vide. Alex može da uđe u tvoj nalog kad treba nešto da proveri ili popravi.</p>
    </Door>
  );
}

userRoutes.get('/invite/:token', async (c) => {
  const inv = await main(c.env).prepare('SELECT * FROM invites WHERE token = ? AND used_at IS NULL').bind(c.req.param('token')).first<InviteRow>();
  if (!inv) return c.text('Pozivnica ne postoji ili je već iskorišćena.', 404);
  return c.html(<InvitePage inv={inv} />);
});

userRoutes.post('/invite/:token', async (c) => {
  const db = main(c.env);
  const inv = await db.prepare('SELECT * FROM invites WHERE token = ? AND used_at IS NULL').bind(c.req.param('token')).first<InviteRow>();
  if (!inv) return c.text('Pozivnica ne postoji ili je već iskorišćena.', 404);
  const b = await c.req.parseBody();
  const name = String(b.name ?? '').trim().slice(0, 80);
  const email = String(b.email ?? '').trim().toLowerCase();
  const password = String(b.password ?? '');
  if (!name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || password.length < 10) {
    return c.html(<InvitePage inv={inv} err="Upiši ime, ispravan email i lozinku od najmanje 10 karaktera." />, 400);
  }
  const exists = await db.prepare('SELECT 1 AS x FROM users WHERE email = ?').bind(email).first();
  if (exists) return c.html(<InvitePage inv={inv} err="Nalog sa tim emailom već postoji." />, 400);
  if (!dbFor(c.env, inv.db)) return c.text('Mesto za ovaj nalog trenutno nije dostupno. Javi Alexu.', 503);
  // Claim the invite first, atomically: only one of two parallel requests gets it.
  const claimed = await db.prepare("UPDATE invites SET used_at = datetime('now') WHERE token = ? AND used_at IS NULL RETURNING token").bind(inv.token).first();
  if (!claimed) return c.text('Pozivnica ne postoji ili je već iskorišćena.', 404);
  await prepareTenant(c.env, inv.db);
  const r = await db
    .prepare("INSERT INTO users (email, name, password_hash, role, db) VALUES (?, ?, ?, 'member', ?)")
    .bind(email, name, await hashPassword(password), inv.db)
    .run();
  const userId = r.meta.last_row_id as number;
  await db.prepare('UPDATE invites SET used_by = ? WHERE token = ?').bind(userId, inv.token).run();
  setSessionCookie(c, await createSession(db, userId));
  return c.redirect('/onboarding');
});
