import type { Context } from 'hono';
import type { SessionUser } from '../types';
import { Layout } from './layout';

/** A 404 inside the app shell, so the menu is still there to get back. */
export function notFoundPage(c: Context, msg = 'Ova stranica ne postoji.', back = '/', backLabel = 'Na početnu') {
  const user = c.get('user') as SessionUser | null;
  if (!user) return c.text(msg, 404);
  return c.html(
    <Layout title="Nema" active="" user={user}>
      <section class="tus nf"><b class="big">404</b><h1>{msg}</h1><a class="btn" href={back}>{backLabel}</a></section>
    </Layout>,
    404,
  );
}
