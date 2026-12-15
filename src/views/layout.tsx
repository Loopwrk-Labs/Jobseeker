import type { FC } from 'hono/jsx';
import type { SessionUser } from '../types';
import { BrandLogo } from './logo';
import { initials } from './helpers';
import { Legend, LegendButton } from './legend';
import { ImpBar } from '../modules/auth/impersonate';

/**
 * Navigation: five sections around Alex's day. Each section lists its own pages in the
 * sidebar while it is active, so related pages are always one click apart.
 */
const NAV_ITEMS = [
  { href: '/', key: 'dashboard', label: 'Danas', also: [] as string[], sub: [] as [string, string][] },
  { href: '/jobs', key: 'jobs', label: 'Oglasi', also: ['excluded'], sub: [['/jobs', 'Svi oglasi'], ['/jobs/new', 'Dodaj oglas'], ['/excluded', 'Izbačeni']] as [string, string][] },
  { href: '/calendar', key: 'calendar', label: 'Kalendar', also: ['contacts'], sub: [] as [string, string][] },
  { href: '/profile', key: 'me', label: 'Ja', also: ['profile', 'materials', 'tests', 'calculator', 'stats'], sub: [['/profile', 'Profil'], ['/materials', 'CV i materijali'], ['/tests', 'Testovi'], ['/calculator', 'Kalkulator plate'], ['/stats', 'Statistika']] as [string, string][] },
  { href: '/how', key: 'how', label: 'Kako radi', also: [] as string[], sub: [] as [string, string][] },
  { href: '/agent', key: 'agent', label: 'Agent', also: ['search', 'procedure', 'ml', 'platforms', 'gmail'], sub: [['/agent', 'Pokretanje'], ['/agent/log', 'Dnevnik'], ['/search', 'Grupe pretrage'], ['/procedure', 'Postupak'], ['/platforms', 'Platforme'], ['/veze', 'Veze']] as [string, string][] },
] as const;

function NavIcon({ name }: { name: string }) {
  switch (name) {
    case 'dashboard':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
          <rect x="3" y="3" width="7" height="9" rx="1"></rect>
          <rect x="14" y="3" width="7" height="5" rx="1"></rect>
          <rect x="14" y="12" width="7" height="9" rx="1"></rect>
          <rect x="3" y="16" width="7" height="5" rx="1"></rect>
        </svg>
      );
    case 'jobs':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
          <rect x="3" y="7" width="18" height="13" rx="2"></rect>
          <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"></path>
        </svg>
      );
    case 'me':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <circle cx="12" cy="8" r="4"></circle>
          <path d="M4 21c1-4.2 4.1-6.5 8-6.5s7 2.3 8 6.5"></path>
        </svg>
      );
    case 'how':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="5" cy="6" r="2"></circle><circle cx="19" cy="6" r="2"></circle><circle cx="12" cy="18" r="2"></circle>
          <path d="M7 6h10M6.2 7.7l4.6 8.6M17.8 7.7l-4.6 8.6"></path>
        </svg>
      );
    case 'agent':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <rect x="4" y="8" width="16" height="12" rx="3"></rect>
          <path d="M12 4v4M9 13v1M15 13v1M9.5 17h5"></path>
          <circle cx="12" cy="3.5" r="1"></circle>
        </svg>
      );
    case 'excluded':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M5.6 5.6l12.8 12.8"></path>
        </svg>
      );
    case 'calendar':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
          <path d="M4 5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"></path>
          <path d="M17 9h3a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-4-3h-3"></path>
        </svg>
      );
    case 'contacts':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <circle cx="9" cy="8" r="3.5"></circle>
          <path d="M2.5 20c.8-3.5 3.3-5.5 6.5-5.5s5.7 2 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 7M18 14.8c1.8.8 3 2.5 3.5 5.2"></path>
        </svg>
      );
    case 'materials':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M6 3h9l4 4v14H6z"></path>
          <path d="M14 3v5h5M9 12h7M9 16h7"></path>
        </svg>
      );
    case 'stats':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M4 20V10M10 20V4M16 20v-7M21 20H3"></path>
        </svg>
      );
    case 'calculator':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <rect x="5" y="3" width="14" height="18" rx="2"></rect>
          <path d="M8 7h8M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5h.01M8.5 18h.01M12 18h3.5"></path>
        </svg>
      );
    case 'agent':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <rect x="5" y="8" width="14" height="11" rx="2"></rect>
          <path d="M12 4v4M9 13h.01M15 13h.01M9.5 16.5h5"></path>
        </svg>
      );
    case 'platforms':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"></path>
        </svg>
      );
    case 'settings':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
          <path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"></path>
          <circle cx="16" cy="6" r="2"></circle>
          <circle cx="10" cy="12" r="2"></circle>
          <circle cx="18" cy="18" r="2"></circle>
        </svg>
      );
    case 'profile':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
          <circle cx="12" cy="8" r="3.5"></circle>
          <path d="M5 20c0-3.5 3-6 7-6s7 2.5 7 6"></path>
        </svg>
      );
    default:
      return null;
  }
}

export const Head: FC<{ title: string }> = ({ title }) => (
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>{title} · Jobseeker</title>
    <meta name="theme-color" content="#070708" />
    <meta name="robots" content="noindex, nofollow" />
    <link rel="manifest" href="/manifest.webmanifest" />
    <link rel="icon" href="/favicon.ico" sizes="32x32" />
    <link rel="icon" href="/favicon-64.png" type="image/png" sizes="64x64" />
    <link rel="icon" href="/icon-192.png" type="image/png" sizes="192x192" />
    <link rel="apple-touch-icon" href="/icon-180.png" />
    <meta name="apple-mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-title" content="Jobseeker" />
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
    <link
      rel="stylesheet"
      href="https://fonts.googleapis.com/css2?family=Archivo:wght@700;800;900&family=IBM+Plex+Sans:wght@400;500;600&family=IBM+Plex+Mono:wght@400;500&display=swap"
    />
    <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('js-private')==='1')document.documentElement.setAttribute('data-private','')}catch(e){}" }} />
    <link rel="stylesheet" href="/style.css" />
    <link rel="stylesheet" href="/jobseeker.css" />
    <script src="/page-icons.js" defer></script>
    <script src="/dropdowns.js" defer></script>
    <script src="/ui.js" defer></script>
    <script src="/copy.js" defer></script>
    <script src="/pwa.js" defer></script>
    <script src="/seamless.js" defer></script>
  </head>
);

export const Layout: FC<{ title: string; active: string; user: SessionUser; children?: any }> = ({ title, active, user, children }) => (
  <html lang="sr" data-theme={user.theme === 'light' || user.theme === 'dark' ? user.theme : undefined}>
    <Head title={title} />
    <body class={user.imp ? 'imp' : undefined}>
      <ImpBar user={user} />
      <a href="#main" class="skip-link">
        Preskoči na sadržaj
      </a>
      <div class="app">
        <div class="nav-scrim" onclick="document.body.classList.remove('nav-open')"></div>
        <aside class="sidebar">
          <a href="/" class="wordmark" aria-label="Jobseeker početna">
            <BrandLogo size="side" />
          </a>
          <nav class="nav" aria-label="Glavni meni">
            {NAV_ITEMS.map((item) => {
              const on = active === item.key || (item.also as readonly string[]).includes(active);
              const owner = user.role === 'admin' && (user.db ?? 'DB') === 'DB';
              const sub = item.key === 'jobs' ? [item.sub[0], ...(user?.groups ?? []).map((g) => [`/jobs?grp=${g.id}`, g.name] as [string, string]), ...item.sub.slice(1)] : item.key === 'me' && owner ? [...item.sub, ['/users', 'Korisnici'] as [string, string]] : item.key === 'agent' && owner ? [...item.sub.slice(0, 4), ['/ml', 'Model ukusa'] as [string, string], ...item.sub.slice(4)] : item.key === 'how' && owner ? [['/how', 'Onboarding'], ['/how/tech', 'Tehnički prikaz'], ['/how/spatial', 'Spatial Architecture']] as [string, string][] : item.sub;
              return (
                <>
                  <a href={item.href} class={on ? (sub.length ? 'active open' : 'active') : ''} data-has-sub={sub.length > 0 ? '1' : undefined}>
                    <NavIcon name={item.key} />
                    {item.label}
                    {sub.length > 0 && <span class="nav-caret" aria-hidden="true"></span>}
                  </a>
                  {sub.length > 0 && (
                    <div class={`subnav${on ? ' sub-on' : ''}`}>
                      {sub.map(([href, label]) => <a href={href} data-sub={href} class={href.includes('?') ? 'sub2' : undefined}>{label}</a>)}
                    </div>
                  )}
                </>
              );
            })}
          </nav>
          <button type="button" class="kbd-hint" data-legend-open>
            ❓ Legenda · pritisni ?
          </button>
          <div class="sidebar-foot">
            <span class="avatar">{initials(user.name)}</span>
            <div>
              <div class="who">{user.name}</div>
              <div class="role">vlasnik</div>
            </div>
            <a href="/settings" class="foot-gear" data-tip="Sve stranice" aria-label="Sve stranice">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="3" width="7" height="7" rx="1.5"></rect><rect x="14" y="3" width="7" height="7" rx="1.5"></rect><rect x="3" y="14" width="7" height="7" rx="1.5"></rect><rect x="14" y="14" width="7" height="7" rx="1.5"></rect></svg>
            </a>
            <form method="post" action="/logout">
              <button class="linklike" type="submit">
                Odjava
              </button>
            </form>
          </div>
        </aside>
        <main class="main" id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <Legend />
    </body>
  </html>
);

export const Topbar: FC<{ crumb?: any; right?: any; q?: string }> = ({ crumb, right, q }) => (
  <div class="topbar">
    <button type="button" class="menu-btn" aria-label="Meni" onclick="document.body.classList.toggle('nav-open')">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
        <path d="M4 7h16M4 12h16M4 17h16"></path>
      </svg>
    </button>
    {crumb ? (
      <div class="crumb">{crumb}</div>
    ) : (
      <form class="search" method="get" action="/jobs">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <circle cx="11" cy="11" r="7"></circle>
          <path d="M20 20l-3.5-3.5"></path>
        </svg>
        <input type="search" name="q" value={q ?? ''} placeholder="Traži firmu ili poziciju…" />
      </form>
    )}
    <div class="spacer"></div>
    {right}
    <button type="button" class="priv-tg" data-priv-toggle aria-pressed="false" data-tip="Sakrij osetljive podatke (firme, imena, mejlove, plate) za deljenje ekrana" aria-label="Sakrij osetljive podatke">
      <svg class="priv-on" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"></path><circle cx="12" cy="12" r="3"></circle></svg>
      <svg class="priv-off" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9.9 5.2A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.6 9.6 0 0 0 5.4-1.6"></path><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"></path><path d="M3 3l18 18"></path></svg>
    </button>
    <form method="post" action="/me/theme" class="theme-tg" aria-label="Tema" data-full>
      <button type="submit" name="theme" value="auto" data-tip="Tema: automatski, kao sistem" aria-label="Automatska tema">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"></circle><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor" stroke="none"></path></svg>
      </button>
      <button type="submit" name="theme" value="light" data-tip="Svetla tema" aria-label="Svetla tema">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"></circle><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"></path></svg>
      </button>
      <button type="submit" name="theme" value="dark" data-tip="Tamna tema" aria-label="Tamna tema">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"></path></svg>
      </button>
    </form>
    <span class="lang-tg" aria-label="Jezik / Language">
      <a href="/lang/sr" data-l="sr">SR</a>
      <a href="/lang/en" data-l="en">EN</a>
    </span>
    <LegendButton />
    <details class="notif-pop" id="pushBox">
      <summary aria-label="Notifikacije" title="Notifikacije na ovom uređaju">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8"></path><path d="M10.3 20a1.9 1.9 0 0 0 3.4 0"></path></svg>
      </summary>
      <div class="notif-card">
        <b>Notifikacije na ovom uređaju</b>
        <div class="faint">Intervju, odbijenica, ponuda, novi oglasi, 1 h pre intervjua i jutarnji pregled u 8h. Na iPhone-u prvo dodaj Jobseeker na početni ekran (Safari → Share → Add to Home Screen).</div>
        <div class="inline-actions">
          <button type="button" class="btn btn-go btn-sm" id="pushBtn">Uključi na ovom uređaju</button>
          <button type="button" class="btn btn-line btn-sm" id="pushTest" hidden>Pošalji probnu</button>
        </div>
        <div class="faint" id="pushMsg"></div>
      </div>
    </details>
  </div>
);
