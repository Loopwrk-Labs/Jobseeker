import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Door } from '../../views/layout';
import { hashPassword, verifyPassword } from '../../lib/password';
import { createSession, destroySession, setSessionCookie, clearSessionCookie, getSessionCookie } from './session';

type Vars = { user: SessionUser | null };
export const authRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MINUTES = 15;

authRoutes.get('/login', async (c) => {
  const user = c.get('user');
  if (user) return c.redirect('/');

  // First-run: no users yet → send to setup instead of a login that can never work.
  const count = await (c.env.MAIN ?? c.env.DB).prepare('SELECT COUNT(*) as n FROM users').first<{ n: number }>();
  if (!count || count.n === 0) return c.redirect('/setup');

  const error = c.req.query('error');
  return c.html(
    <Door title="Prijava">
      <section class="door-card">
        <h1>Prijava</h1>
        {error && <div class="error-box">{error === 'locked' ? 'Previše pokušaja, probaj ponovo za 15 minuta.' : 'Pogrešan email ili lozinka.'}</div>}
        <form method="post" action="/login">
          <div class="field"><label for="le">Email</label><input id="le" type="email" name="email" required autofocus autocomplete="username" /></div>
          <div class="field"><label for="lp">Lozinka</label><input id="lp" type="password" name="password" required autocomplete="current-password" /></div>
          <button class="btn btn-go" type="submit">Prijavi se</button>
        </form>
      </section>
      <p class="door-note">Nema javne registracije. Nalog se otvara preko pozivnice.</p>
    </Door>,
  );
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.parseBody();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');

  const user = await (c.env.MAIN ?? c.env.DB).prepare('SELECT * FROM users WHERE email = ?').bind(email).first<{
    id: number;
    email: string;
    name: string;
    password_hash: string;
    role: string;
    failed_attempts: number;
    locked_until: string | null;
  }>();

  if (!user) return c.redirect('/login?error=invalid');

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    return c.redirect('/login?error=locked');
  }

  const ok = await verifyPassword(password, user.password_hash);
  if (!ok) {
    // Atomic increment: parallel wrong guesses cannot all read the same old count.
    const row = await (c.env.MAIN ?? c.env.DB).prepare('UPDATE users SET failed_attempts = failed_attempts + 1 WHERE id = ? RETURNING failed_attempts').bind(user.id).first<{ failed_attempts: number }>();
    const attempts = row?.failed_attempts ?? (user.failed_attempts ?? 0) + 1;
    if (attempts >= MAX_FAILED_ATTEMPTS) {
      const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString();
      await (c.env.MAIN ?? c.env.DB).prepare('UPDATE users SET failed_attempts = 0, locked_until = ? WHERE id = ?')
        .bind(lockedUntil, user.id)
        .run();
      return c.redirect('/login?error=locked');
    }
    return c.redirect('/login?error=invalid');
  }

  await (c.env.MAIN ?? c.env.DB).prepare('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = ?').bind(user.id).run();
  const sessionId = await createSession((c.env.MAIN ?? c.env.DB), user.id);
  setSessionCookie(c, sessionId);
  const nextCookie = (c.req.header('cookie') ?? '').match(/(?:^|;\s*)js_next=([^;]+)/);
  if (nextCookie) {
    const to = decodeURIComponent(nextCookie[1]);
    c.header('set-cookie', 'js_next=; Path=/; Max-Age=0; SameSite=Lax; Secure; HttpOnly', { append: true });
    if (to.startsWith('/share?') || to.startsWith('/oauth/authorize?')) return c.redirect(to);
  }
  return c.redirect('/');
});

authRoutes.post('/logout', async (c) => {
  const sessionId = getSessionCookie(c);
  if (sessionId) await destroySession(c.env.MAIN ?? (c.env.MAIN ?? c.env.DB), sessionId);
  clearSessionCookie(c);
  return c.redirect('/login');
});

// First-run setup: only reachable while the users table is empty.
authRoutes.get('/setup', async (c) => {
  const count = await (c.env.MAIN ?? c.env.DB).prepare('SELECT COUNT(*) as n FROM users').first<{ n: number }>();
  if (count && count.n > 0) return c.redirect('/login');

  return c.html(
    <Door title="Podešavanje">
      <section class="door-card">
        <h1>Napravi svoj nalog</h1>
        <form method="post" action="/setup">
          <input type="hidden" name="setup_token" value={c.req.query('token') ?? ''} />
          <div class="field"><label for="sn">Ime</label><input id="sn" type="text" name="name" required autofocus autocomplete="name" /></div>
          <div class="field"><label for="se">Email</label><input id="se" type="email" name="email" required autocomplete="email" /></div>
          <div class="field"><label for="sp">Lozinka (najmanje 10 karaktera)</label><input id="sp" type="password" name="password" minLength={10} required autocomplete="new-password" /></div>
          <button class="btn btn-go" type="submit">Napravi nalog i nastavi</button>
        </form>
      </section>
      <p class="door-note">Ovaj ekran nestaje čim se napravi prvi nalog.</p>
    </Door>,
  );
});

authRoutes.post('/setup', async (c) => {
  const count = await (c.env.MAIN ?? c.env.DB).prepare('SELECT COUNT(*) as n FROM users').first<{ n: number }>();
  if (count && count.n > 0) return c.redirect('/login');

  const body = await c.req.parseBody();
  const name = String(body.name ?? '').trim();
  const email = String(body.email ?? '').trim().toLowerCase();
  const password = String(body.password ?? '');
  if (!name || !email || password.length < 10) {
    return c.text('Potrebni su ime, email i lozinka od najmanje 10 karaktera.', 400);
  }

  // First-run only, and only with the bootstrap secret (wrangler secret put SETUP_TOKEN), so a stranger who
  // finds an empty database cannot claim the owner account. Insert is atomic: a second request inserts nothing.
  const need = (c.env as any).SETUP_TOKEN as string | undefined;
  if (!need || String(body.setup_token ?? c.req.query('token') ?? '') !== need) return c.text('Podešavanje je zaključano.', 403);
  const hash = await hashPassword(password);
  const result = await (c.env.MAIN ?? c.env.DB).prepare(
    "INSERT INTO users (email, name, password_hash, role) SELECT ?, ?, ?, 'admin' WHERE NOT EXISTS (SELECT 1 FROM users)",
  )
    .bind(email, name, hash)
    .run();
  if (!result.meta.changes) return c.redirect('/login');

  const userId = result.meta.last_row_id as number;
  const sessionId = await createSession((c.env.MAIN ?? c.env.DB), userId);
  setSessionCookie(c, sessionId);
  return c.redirect('/');
});
