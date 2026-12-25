import type { FC } from 'hono/jsx';
import type { SessionUser } from '../types';
import { BrandLogo } from './logo';
import { initials } from './helpers';
import { Icon, type IconName, Mi } from './icon';
import { Legend } from './legend';
import { ImpBar } from '../modules/auth/impersonate';

/**
 * Okvir svake strane (izgled od 25.12.2026): logo, meni-kapsula, alati, pa naslov koji je ujedno i meni
 * podstrana. Na telefonu je meni traka na dnu; „Kako radi“ je tada u meniju naloga.
 */
type Sub = [href: string, label: string];
interface NavItem { href: string; key: string; label: string; icon: IconName; also: string[]; sub: (u: SessionUser, owner: boolean) => Sub[] }

const NAV: NavItem[] = [
  { href: '/', key: 'dashboard', label: 'Danas', icon: 'danas', also: [], sub: () => [] },
  {
    href: '/jobs', key: 'jobs', label: 'Oglasi', icon: 'oglasi', also: ['excluded'],
    sub: (u) => [['/jobs', 'Svi oglasi'], ...(u.groups ?? []).map((g): Sub => [`/jobs?grp=${g.id}`, g.name]), ['/excluded', 'Izbačeni']],
  },
  { href: '/calendar', key: 'calendar', label: 'Kalendar', icon: 'kal', also: ['contacts'], sub: () => [['/calendar', 'Kalendar'], ['/contacts', 'Kontakti']] },
  {
    href: '/talk', key: 'me', label: 'Ja', icon: 'ja', also: ['talk', 'profile', 'materials', 'tests', 'calculator', 'stats'],
    sub: (_u, owner) => [['/talk', 'Talk track'], ['/profile', 'Profil'], ['/materials', 'CV i materijali'], ['/tests', 'Testovi'], ['/calculator', 'Kalkulator'], ['/stats', 'Statistika'], ...(owner ? [['/users', 'Korisnici'] as Sub] : [])],
  },
  {
    href: '/agent', key: 'agent', label: 'Agent', icon: 'agent', also: ['search', 'procedure', 'ml', 'platforms', 'gmail'],
    sub: (_u, owner) => [['/agent', 'Pokretanje'], ['/agent/log', 'Dnevnik'], ['/search', 'Grupe pretrage'], ['/procedure', 'Postupak'], ...(owner ? [['/ml', 'Model ukusa'] as Sub] : []), ['/platforms', 'Platforme'], ['/veze', 'Veze']],
  },
  {
    href: '/how', key: 'how', label: 'Kako radi', icon: 'kako', also: [],
    sub: (_u, owner) => (owner ? [['/how', 'Koraci'], ['/how/tech', 'Tehnički prikaz'], ['/how/spatial', 'Spatial Architecture']] : []),
  },
];

const FONTS = 'https://fonts.googleapis.com/css2?family=Figtree:wght@400..600&family=Outfit:wght@400..600&display=swap';

const Meta: FC<{ title: string }> = ({ title }) => (
  <>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <title>{title} · Jobseeker</title>
    <meta name="theme-color" content="#e3e3e0" media="(prefers-color-scheme: light)" />
    <meta name="theme-color" content="#0a0a0b" media="(prefers-color-scheme: dark)" />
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
    <link rel="stylesheet" href={FONTS} />
    <script dangerouslySetInnerHTML={{ __html: "try{if(localStorage.getItem('js-private')==='1')document.documentElement.setAttribute('data-private','')}catch(e){}document.documentElement.classList.add('js-draw')" }} />
    <link rel="stylesheet" href="/style.css" />
    <link rel="stylesheet" href="/jobseeker.css" />
  </>
);
export const Head: FC<{ title: string }> = ({ title }) => (
  <head>
    <Meta title={title} />
    <script src="/dropdowns.js" defer></script>
    <script src="/ui.js" defer></script>
    <script src="/copy.js" defer></script>
    <script src="/pwa.js" defer></script>
    <script src="/mikro.js" defer></script>
    <script src="/haptika.js" defer></script>
    <script src="/govor.js" defer></script>
    <script src="/dock.js" defer></script>
    <script src="/ponuda.js" defer></script>
    <script src="/seamless.js" defer></script>
  </head>
);

/** Strane van aplikacije (prijava, pozivnica, uvod, dozvola za AI): logo i sadržaj na sredini, bez menija. */
export const Door: FC<{ title: string; theme?: string; right?: any; wide?: boolean; children?: any }> = ({ title, theme, right, wide, children }) => (
  <html lang="sr" data-theme={theme === 'light' || theme === 'dark' ? theme : undefined}>
    <head><Meta title={title} /><script src="/copy.js" defer></script></head>
    <body class="door">
      <main class={`door-in${wide ? ' wide' : ''}`}>
        <header class="door-top"><span class="logo"><BrandLogo size="side" /></span>{right}</header>
        {children}
      </main>
    </body>
  </html>
);

export const Layout: FC<{ title: string; active: string; user: SessionUser; children?: any }> = ({ title, active, user, children }) => {
  const owner = user.role === 'admin' && (user.db ?? 'DB') === 'DB';
  const section = NAV.find((n) => n.key === active || n.also.includes(active));
  const subs = section?.sub(user, owner) ?? [];
  const cur = subs.find(([h]) => h === user.at);
  const link = (n: NavItem) => (
    <a href={n.href} class={n === section ? 'on' : undefined} aria-current={n === section ? 'page' : undefined}>
      <Icon n={n.icon} />
      <span>{n.label}</span>
    </a>
  );
  return (
    <html lang="sr" data-theme={user.theme === 'light' || user.theme === 'dark' ? user.theme : undefined}>
      <Head title={title} />
      <body class={user.imp ? 'imp' : undefined} data-govor={(user.db ?? 'DB') === 'DB' ? 'srv' : undefined}>
        <ImpBar user={user} />
        <a href="#main" class="skip-link">Preskoči na sadržaj</a>
        <div class="app">
          <header class="top">
            <a href="/" class="logo" aria-label="Jobseeker, početna"><BrandLogo size="side" /></a>
            <nav class="caps" aria-label="Glavni meni">{NAV.map(link)}</nav>
            <Tools user={user} />
          </header>
          <main class={`main${cur ? ' has-subs' : ''}`} id="main" tabIndex={-1}>
            {cur && subs.length > 1 && (
              <nav class="subs" aria-label="Podstrane">
                {subs.map(([h, l]) => <a href={h} data-sub={h} class={h === cur[0] ? 'on' : undefined} aria-current={h === cur[0] ? 'page' : undefined}>{l}</a>)}
              </nav>
            )}
            {children}
          </main>
          <nav class="bnav" aria-label="Glavni meni, telefon">{NAV.filter((n) => n.key !== 'how').map(link)}</nav>
        </div>
        <Legend />
      </body>
    </html>
  );
};

function Tools({ user }: { user: SessionUser }) {
  return (
    <div class="tools">
      <form class={`find${user.q ? ' has' : ''}`} method="get" action="/jobs" role="search">
        <Icon n="traz" />
        <input type="search" name="q" value={user.q ?? ''} placeholder="Firma ili pozicija" aria-label="Traži firmu ili poziciju" />
      </form>
      <form method="post" action="/me/theme" class="theme-one" data-full>
        <button type="submit" name="theme" value="dark" class="rnd to-d" aria-label="Tamna tema" data-tip="Tamna tema"><Icon n="mesec" /></button>
        <button type="submit" name="theme" value="light" class="rnd to-l" aria-label="Svetla tema" data-tip="Svetla tema"><Icon n="sunce" /></button>
      </form>
      <details class="pop notif-pop" id="pushBox">
        <summary class="rnd" aria-label="Notifikacije" data-tip="Notifikacije"><Mi n="zvono" /></summary>
        <div class="pop-card notif-card">
          <b>Notifikacije na ovom uređaju</b>
          <div class="faint">Intervju, odbijenica, ponuda, novi oglasi, 1 h pre intervjua i jutarnji pregled u 8h. Na iPhone-u prvo dodaj Jobseeker na početni ekran (Safari → Share → Add to Home Screen).</div>
          <div class="inline-actions">
            <button type="button" class="btn btn-go btn-sm" id="pushBtn">Uključi na ovom uređaju</button>
            <button type="button" class="btn btn-line btn-sm" id="pushTest" hidden>Pošalji probnu</button>
          </div>
          <div class="faint" id="pushMsg"></div>
        </div>
      </details>
      <details class="pop me-pop">
        <summary class="rnd me" aria-label={`${user.name}, nalog i podešavanja`}>{initials(user.name)}</summary>
        <div class="pop-card">
          <div class="me-who"><b data-pii>{user.name}</b><span data-pii>{user.email}</span></div>
          <button type="button" data-priv-toggle aria-pressed="false" data-tip="Zamagljuje firme, imena, mejlove i plate, za deljenje ekrana"><Icon n="oko" /><span>Sakrij osetljive podatke</span><em class="priv-st"></em></button>
          <div class="me-row"><Icon n="sunce" /><span>Tema</span>
            <form method="post" action="/me/theme" class="theme-tg seg2" aria-label="Tema" data-full>
              <button type="submit" name="theme" value="auto" data-tip="Kao na sistemu">Auto</button>
              <button type="submit" name="theme" value="light">Svetla</button>
              <button type="submit" name="theme" value="dark">Tamna</button>
            </form>
          </div>
          <div class="me-row"><Icon n="jezik" /><span>Jezik</span>
            <span class="lang-tg seg2" aria-label="Jezik / Language"><a href="/lang/sr" data-l="sr">SR</a><a href="/lang/en" data-l="en">EN</a></span>
          </div>
          <button type="button" data-legend-open><Icon n="upit" /><span>Legenda</span><em>?</em></button>
          <a href="/how"><Icon n="kako" />Kako radi</a>
          <a href="/settings"><Icon n="mreza" />Sve stranice</a>
          <form method="post" action="/logout"><button type="submit"><Mi n="izlaz" />Odjava</button></form>
        </div>
      </details>
    </div>
  );
}

/** Red iznad sadržaja: putanja nazad na stranama sa detaljima i dugmad strane (desno od naslova). */
export const Topbar: FC<{ crumb?: any; right?: any; q?: string }> = ({ crumb, right }) =>
  crumb || right ? (
    <div class="topbar">
      {crumb && <div class="crumb">{crumb}</div>}
      {crumb && right && <div class="spacer"></div>}
      {right}
    </div>
  ) : null;
