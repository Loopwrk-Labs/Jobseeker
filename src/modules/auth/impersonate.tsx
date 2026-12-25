// „Uđi kao korisnik“ (15.12.2026): vlasnik otvara sesiju testera radi pomoći i troubleshooting-a.
// - Podrazumevano samo gledanje; izmene se uključuju posebnim klikom u crvenoj traci (do kraja sesije).
// - Nikad (ni sa izmenama): lozinka, novi MCP link, OAuth, okidači agenata, Fathom veza, push na ovom uređaju, Korisnici.
// - Sesija ističe za 1 h; „Izađi“ vraća u vlasnikovu sesiju. Svaki ulazak se beleži u admin_access
//   (vidi samo vlasnik, na stranici Korisnici). Tester to ne vidi (Alex, 15.12.).
import { Icon } from '../../views/icon';
import { Hono, type MiddlewareHandler } from 'hono';
import type { Env, SessionUser } from '../../types';
import { refererPath } from '../../lib/safe';
import { createImpersonation, getSessionCookie, setImpersonationCookie, setSessionCookie, clearSessionCookie } from './session';

type Vars = { user: SessionUser | null };
export const impersonateRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();
const main = (env: Env) => env.MAIN ?? env.DB;
const isOwner = (u: SessionUser | null) => !!u && !u.imp && u.role === 'admin' && (u.db ?? 'DB') === 'DB';

/** Putanje koje su zabranjene dok vlasnik gleda tuđi nalog, čak i sa uključenim izmenama. */
const NEVER = [/^\/agent\/mcp\b/, /^\/agent\/fire\b/, /^\/push\//, /^\/oauth\//, /^\/fathom\//, /^\/setup\b/, /^\/users\b/, /^\/me\/password\b/];

export const impGuard: MiddlewareHandler<{ Bindings: Env; Variables: Vars }> = async (c, next) => {
  const u = c.get('user');
  if (!u?.imp) return next();
  const p = c.req.path;
  const write = !['GET', 'HEAD', 'OPTIONS'].includes(c.req.method);
  if (p === '/logout' && write) return c.redirect('/impersonate/exit', 307);
  if (p.startsWith('/impersonate/')) return next();
  const deny = (msg: string) => {
    if ((c.req.header('accept') ?? '').includes('application/json') || c.req.header('content-type')?.includes('json')) return c.json({ ok: false, error: msg }, 403);
    return c.html(
      `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/jobseeker.css">` +
        `<div class="imp-deny"><h1>Nije dozvoljeno</h1><p>${msg}</p><p><a class="btn btn-line" href="javascript:history.back()">← Nazad</a></p></div>`,
      403,
    );
  };
  if (NEVER.some((rx) => rx.test(p))) return deny(`Dok gledaš nalog korisnika ${u.name}, ovo je zabranjeno (lozinka, AI i Fathom veza, push i slično menja samo korisnik).`);
  if (write && !u.imp.edit) return deny('Samo gledanje: izmene su isključene. Uključi ih u crvenoj traci na vrhu („Uključi izmene“) ako stvarno treba nešto da popraviš.');
  return next();
};

// Ulazak (samo vlasnik, sa stranice Korisnici).
impersonateRoutes.post('/users/:id/impersonate', async (c) => {
  const me = c.get('user');
  if (!isOwner(me)) return c.text('Samo vlasnik.', 403);
  const id = Number(c.req.param('id'));
  const db = main(c.env);
  const target = await db.prepare("SELECT id, role, COALESCE(db, 'DB') AS db FROM users WHERE id = ?").bind(id).first<{ id: number; role: string; db: string }>();
  // Only testers: never another admin, and never an account that shares the owner's database.
  if (!target || target.id === me!.id || target.role === 'admin' || target.db === 'DB') return c.redirect('/users');
  const cur = getSessionCookie(c);
  if (!cur) return c.redirect('/login');
  const sid = await createImpersonation(db, me!.id, target.id, cur);
  setImpersonationCookie(c, sid);
  return c.redirect('/');
});

// Izmene uključene do kraja ove sesije.
impersonateRoutes.post('/impersonate/edit', async (c) => {
  const u = c.get('user');
  if (!u?.imp) return c.redirect('/');
  const db = main(c.env);
  await db.batch([
    db.prepare('UPDATE sessions SET can_edit = 1 WHERE id = ?').bind(u.imp.session),
    db.prepare('UPDATE admin_access SET edits = 1 WHERE session_id = ?').bind(u.imp.session),
  ]);
  return c.redirect(refererPath(c.req.header('referer'), c.req.url, '/'));
});

// Izlaz: nazad u vlasnikovu sesiju (ako je još važeća), inače na prijavu.
impersonateRoutes.on(['GET', 'POST'], '/impersonate/exit', async (c) => {
  const u = c.get('user');
  const db = main(c.env);
  const sid = u?.imp?.session ?? getSessionCookie(c);
  if (!sid) return c.redirect('/login');
  const row = await db.prepare('SELECT return_session, impersonator_id FROM sessions WHERE id = ?').bind(sid).first<{ return_session: string | null; impersonator_id: number | null }>();
  if (!row?.impersonator_id) return c.redirect('/');
  await db.batch([
    db.prepare("UPDATE admin_access SET ended_at = datetime('now') WHERE session_id = ? AND ended_at IS NULL").bind(sid),
    db.prepare('DELETE FROM sessions WHERE id = ?').bind(sid),
  ]);
  const back = row.return_session ? await db.prepare("SELECT id FROM sessions WHERE id = ? AND datetime(expires_at) > datetime('now') AND impersonator_id IS NULL").bind(row.return_session).first() : null;
  if (back) { setSessionCookie(c, row.return_session!); return c.redirect('/users'); }
  clearSessionCookie(c);
  return c.redirect('/login');
});

/** Crvena traka na vrhu svake strane dok vlasnik gleda tuđi nalog. */
export const ImpBar = ({ user }: { user: SessionUser }) =>
  user.imp ? (
    <div class={`imp-bar${user.imp.edit ? ' edit' : ''}`} role="status">
      <span><Icon n="oko" />Gledaš kao <b data-pii>{user.name}</b>, {user.imp.edit ? 'izmene su uključene' : 'samo gledanje'}</span>
      <span class="imp-a">
        {!user.imp.edit && (
          <form method="post" action="/impersonate/edit" data-full onsubmit="return confirm('Uključiti izmene u tuđem nalogu do kraja ove sesije?')">
            <button type="submit" class="imp-btn">Uključi izmene</button>
          </form>
        )}
        <form method="post" action="/impersonate/exit" data-full><button type="submit" class="imp-btn imp-exit">Izađi</button></form>
      </span>
    </div>
  ) : null;
