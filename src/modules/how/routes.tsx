/** "Kako radi Jobseeker": an interactive step-by-step map of what happens when, for new users. */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash } from '../../views/helpers';

type Vars = { user: SessionUser | null };
export const howRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

/** Small line icons (24×24, stroke) used instead of bullets. */
const IC: Record<string, string> = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/><path d="m9 12 2 2 4-4"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  filter: '<path d="M4 5h16l-6 7v6l-4 2v-8z"/>',
  money: '<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V4.5A2.5 2.5 0 0 0 9 4z"/><path d="M15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="10" rx="1"/><rect x="17" y="4" width="4" height="13" rx="1"/>',
  x: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
  note: '<path d="M5 3h10l4 4v14H5z"/><path d="M9 11h6M9 15h6"/>',
  check: '<path d="M4 12.5 9 17 20 6"/>',
  file: '<path d="M6 2h9l5 5v15H6z"/><path d="M15 2v5h5"/>',
  pen: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  book: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4zM20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  dot: '<circle cx="12" cy="12" r="4"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  ban: '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  send: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
  thread: '<path d="M4 5h16v10H8l-4 4z"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M22 20c0-3-2-5.2-5-5.8"/>',
  flask: '<path d="M9 3h6M10 3v6L4 19a1.5 1.5 0 0 0 1.3 2h13.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21h4"/>',
  brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3"/>',
  chat: '<path d="M4 4h16v12H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  reply: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 6 6v4"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H4a4 4 0 0 0 4 4M16 6h4a4 4 0 0 1-4 4M12 13v4M8 21h8M9 17h6"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  hand: '<path d="M8 13V5a1.5 1.5 0 0 1 3 0v6M11 10V4a1.5 1.5 0 0 1 3 0v6M14 10V5.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7 6 6 0 0 1-5.2-3L3 14.5a1.5 1.5 0 0 1 2.5-1.5L8 15"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.5-7 8-7s8 3 8 7"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
  bot: '<rect x="4" y="8" width="16" height="12" rx="3"/><path d="M12 4v4M9 13h.01M15 13h.01M9 17h6"/>',
  plug: '<path d="M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0zM12 18v3"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  invite: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-7 7-7s7 3 7 7M19 8v6M16 11h6"/>',
  cloud: '<path d="M7 18a4.5 4.5 0 0 1-.6-9A6 6 0 0 1 18 9.5a4 4 0 0 1-.5 8.5z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M16 7l3 3M14 9l2 2"/>',
  db: '<ellipse cx="12" cy="5.5" rx="7" ry="2.5"/><path d="M5 5.5v13c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-13M5 12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>',
  git: '<circle cx="6" cy="5" r="2"/><circle cx="6" cy="19" r="2"/><circle cx="18" cy="8" r="2"/><path d="M6 7v10M18 10c0 4-6 3-11.5 7"/>',
  route: '<circle cx="6" cy="19" r="2"/><circle cx="18" cy="5" r="2"/><path d="M8 19h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>',
};
export const Icon = ({ k }: { k: string }) => raw(`<svg class="hw-ic" viewBox="0 0 24 24" aria-hidden="true">${IC[k] ?? IC.dot}</svg>`);

/** [icon, text] */
type Item = [string, string];
interface Step { k: string; t: string; when: string; agent: Item[]; you: Item[]; where: [string, string][]; c: string }

const STEPS: Step[] = [
  { k: 'start', t: 'Prijava i podešavanje', when: 'Jednom, na početku', c: '#64748b',
    agent: [['invite', 'Pozivnica otvara tvoj nalog sa tvojom, odvojenom bazom: niko drugi ne vidi tvoje oglase.'], ['file', 'Iz CV-a koji dodaš izvuče iskustvo, rezultate i veštine i predloži ih u sledećem koraku.'], ['list', 'Iz tvojih odgovora složi profil, pretragu po grupama pretrage i platforme.'], ['bot', 'Kad povežeš AI, sam napravi dva agenta: mali (mejlovi i prijave, dva puta dnevno) i veliki (novi oglasi, radnim danima ujutru).']],
    you: [['user', 'Otvoriš link iz pozivnice, upišeš ime, email i lozinku. Posle se prijavljuješ emailom i lozinkom.'], ['file', 'Uvod u 7 koraka: dodaš CV (PDF ili tekst), proveriš iskustvo i kažeš šta tražiš: 1–5 grupa pretrage (svaka sa svojim imenom, nivoom i ulogama), remote i plata.'], ['globe', 'Izabereš platforme na kojima agent traži.'], ['bot', 'Izabereš svoj AI (Claude ili ChatGPT). Agenti rade u tvom nalogu i troše tvoje tokene.'], ['check', 'Sačuvaš profil.'], ['plug', 'Povežeš AI u tri klika: dodaš link, klikneš „Dozvoli“ i pokreneš agente jednom porukom (Claude ih pravi sam: mali prati mejlove, veliki traži oglase). Status vidiš na stranici Agent.']],
    where: [['Profil', '/profile'], ['Grupe pretrage', '/search'], ['Platforme', '/platforms']] },
  { k: 'find', t: 'Agent nađe oglas', when: 'Svako jutro radnim danima', c: '#22b8cf',
    agent: [['search', 'Pretražuje platforme po tvojim grupama pretrage (1–5, ti ih imenuješ; npr. jedna za Head uloge, druga za Mid). Svaku grupu menjaš na Agent → Grupe pretrage.'], ['shield', 'Otvara original oglasa i proverava da je živ i legitiman. Sumnjive označi kao „Oprez“ ili „Prevara“, sa razlogom.'], ['filter', 'Izbacuje sve što ne prolazi tvrde filtere (nije remote, ne prima Srbiju, zatvoren…) i sve sa liste Izbačeni.'], ['star', 'Daje ocenu 1–10 i upisuje zašto i koje su rizike.'], ['money', 'Upisuje platu iz oglasa ili procenu tržišta, ako je oglas ne navodi.']],
    you: [['link', 'Ništa. Ili oglas koji si sam našao pošalješ iz bilo koje aplikacije preko „Podeli → Jobseeker“ (ili nalepiš link), a aplikacija ga pročita i agent popuni ostalo.']],
    where: [['Grupe pretrage', '/search'], ['Platforme', '/platforms'], ['Dodaj oglas', '/jobs/new']] },
  { k: 'review', t: 'Ti pregledaš', when: 'Kad stigneš, najbolje ujutru', c: '#4f8cff',
    agent: [['sun', 'Na Danas stranici ti pokaže šta je novo i šta je prvo na redu.'], ['brain', 'Model ukusa označi koliko oglas liči na ono što ti biraš.']],
    you: [['board', 'Na tabli (Kanban) prevučeš oglas u „Spremno za slanje“ ako ti se sviđa.'], ['x', 'Izbaciš ga ako ne, po mogućstvu sa razlogom: to uči model. Razloge možeš da dopuniš brzo, tasterima 1–9.'], ['note', 'Dodaš belešku ili zadatak sa rokom na oglas.'], ['target', 'Na kartici vidiš ATS poklapanje sa CV-om i oznaku ako je oglas star ili ponovo objavljen.']],
    where: [['Danas', '/'], ['Svi oglasi', '/jobs'], ['Izbačeni', '/excluded']] },
  { k: 'pack', t: 'Paket i prilagođen CV', when: 'Sledeće pokretanje agenta', c: '#a77bff',
    agent: [['file', 'Za oglase sa ocenom 7+ (ili kad klikneš „Napravi prilagođen CV“) pravi CV u tvom dizajnu, prilagođen oglasu.'], ['pen', 'Piše cover letter i odgovore na pitanja iz forme, samo iz tvog profila, bez izmišljanja.'], ['check', 'ATS: proveri koje ključne reči iz oglasa imaš.'], ['book', 'Čuva dobre odgovore u biblioteku, pa ih ponovo koristi.']],
    you: [['eye', 'Dugme „Pregledaj CV“ daje ti pregled CV-a kao od recruitera.'], ['dot', 'Na kartici trepće zeleno svetlo dok agent čeka da napravi CV.'], ['pen', 'Pročitaš i po potrebi ispraviš.'], ['target', '„Šta tržište traži“ ti pokaže koje tražene veštine imaš, a slabo se vide u CV-u.'], ['mic', 'STAR priče za intervju diktiraš glasom, agent ih sredi.']],
    where: [['CV i materijali', '/materials'], ['Profil', '/profile']] },
  { k: 'send', t: 'Ti pošalješ', when: 'Kad si spreman', c: '#22a06b',
    agent: [['ban', 'Ništa. Agent nikad ne šalje prijave, ne klikće Apply i ne popunjava forme.']],
    you: [['download', 'Preuzmeš PDF ili pošalješ link ka CV-u, pa se prijaviš na sajtu firme.'], ['eye', 'Link ka CV-u beleži svako otvaranje, pa vidiš da li je neko pogledao.'], ['send', 'Prebaciš oglas u „Poslato“.'], ['chart', 'Danas pokazuje nedeljni cilj prijava (npr. 3/5).'], ['users', '„Ko te može preporučiti“: ljudi iz te firme iz tvojih kontakata i prepiske, plus nacrt outreach poruke.']],
    where: [['Svi oglasi', '/jobs']] },
  { k: 'mail', t: 'Gmail prati odgovor', when: 'Svako pokretanje', c: '#f5a524',
    agent: [['mail', 'Čita potvrde, pozive, testove i odbijenice i sam menja status i fazu.'], ['thread', 'Na oglasu čuva celu prepisku sa firmom.'], ['users', 'Dodaje kontakte (recruitere i ljude iz firme).'], ['cal', 'Upisuje intervjue u kalendar, a testove sa rokom u Testove.']],
    you: [['bell', 'Samo čitaš mejl kao i inače. Ako uključiš notifikacije, telefon ti javi šta je novo.']],
    where: [['Kalendar', '/calendar'], ['Testovi', '/tests'], ['Kontakti', '/contacts'], ['Veze', '/veze']] },
  { k: 'iv', t: 'Test ili intervju', when: 'Kad te pozovu', c: '#e8590c',
    agent: [['brief', 'Pravi brief o firmi i ljudima sa kojima pričaš.'], ['clock', 'Podseća te na rokove za testove.'], ['video', 'Ako koristiš Fathom, snimak razgovora se sam veže za intervju.']],
    you: [['mic', 'Vežbaš intervju: dugme „Vežbaj intervju“ otvara Claude koji glumi recruitera te firme, pitanje po pitanje, pa te oceni.'], ['flask', 'Uradiš test ili intervju.'], ['chat', 'Posle intervjua zapišeš kako je bilo: to ide u statistiku.'], ['cal', 'Kalendar možeš da pretplatiš u svom telefonu (.ics link).']],
    where: [['Kalendar', '/calendar'], ['STAR priče', '/materials?tab=stories']] },
  { k: 'follow', t: 'Follow-up', when: '~10 dana bez odgovora', c: '#c2255c',
    agent: [['pen', 'Napiše follow-up poruku na oglasu, sa kanalom i naslovom.'], ['reply', 'Za odbijenice pripremi Gmail draft odgovora, direktan i pristojan.']],
    you: [['send', 'Kopiraš poruku i pošalješ je, pa klikneš „Poslao sam“. Sledeći podsetnik je za 7 dana.']],
    where: [['Danas', '/']] },
  { k: 'end', t: 'Ishod', when: 'Kraj procesa', c: '#2b8a3e',
    agent: [['brain', 'Upisuje ishod i uči: posle svake odbijenice, poziva ili ponude zapiše lekciju, i čita lekcije na početku svakog pokretanja.']],
    you: [['calc', 'Ponuda: kalkulator ti pokaže koliko je to neto.'], ['chart', 'Statistika ti pokaže ceo tok: poslato, odgovori, intervjui, ponude.']],
    where: [['Statistika', '/stats'], ['Kalkulator plate', '/calculator'], ['Model ukusa', '/ml']] },
];

/** Everything around the flow: setup and tools. [icon, title, text, href, ownerOnly] */
const TOOLS: [string, string, string, string, boolean?][] = [
  ['send', 'Podeli → Jobseeker', 'Jednom podesiš na telefonu, pa oglas šalješ iz bilo koje aplikacije.', '/share/setup'],
  ['user', 'Profil', 'Tvoje iskustvo i rezultati. Agent piše samo iz ovoga.', '/profile'],
  ['list', 'Postupak', 'Pravila koja agent prati svako jutro.', '/procedure'],
  ['layers', 'Grupe pretrage', 'Koje uloge traži i šta je tvrdi filter.', '/search'],
  ['globe', 'Platforme', 'Gde agent traži i koje su uključene.', '/platforms'],
  ['bot', 'Agent', 'Pokreni ga ručno i vidi šta je radio, dan po dan.', '/agent'],
  ['plug', 'Veze', 'Google Calendar, Fathom i veza za AI.', '/veze'],
  ['bell', 'Notifikacije', 'Zvonce gore desno: intervju, odbijenica, ponuda, novi oglasi i jutarnji pregled u 8h.', '#'],
  ['gear', 'Tema i jezik', 'Gore desno: svetla, tamna ili automatska tema i SR/EN.', '#'],
  ['route', 'Sve strane', 'Mapa svih delova aplikacije.', '/settings'],
  ['invite', 'Pozovi testera', 'Svaki tester dobija svoju, odvojenu bazu.', '/users', true],
];
howRoutes.get('/how', (c) => {
  const user = c.get('user') as SessionUser;
  const owner = user.role === 'admin' && (user.db ?? 'DB') === 'DB';
  const steps = STEPS.map((s) => ({ ...s, where: s.where.filter(([, h]) => owner || h !== '/ml') }));
  const tools = TOOLS.filter((t) => owner || !t[4]);
  return c.html(
    <Layout title="Kako radi" active="how" user={user}>
      <Topbar crumb={<b>Kako radi Jobseeker</b>} />
      <div class="content dz mt">
        {c.req.query('welcome') && <Flash>Dobrodošao! Tvoj Jobseeker je spreman. Prođi kroz korake ispod, pa <a href="/">kreni od Danas →</a></Flash>}
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Kako radi</div>
            <h1>Od prijave do ponude, u 9 koraka</h1>
            <p class="dz-lede">Agent radi ono što se ponavlja: traži, proverava, piše i prati mejl. Ti odlučuješ i šalješ. Klikni na korak da vidiš ko šta radi i gde je to u aplikaciji.</p>
          </div>
        </header>
        <div class="hw-legend"><span><i class="a"></i>radi agent</span><span><i class="y"></i>radiš ti</span></div>
        <ol class="hw-flow" role="tablist">
          {steps.map((s, i) => (
            <li>
              <button type="button" class={`hw-node${i === 0 ? ' on' : ''}`} data-k={s.k} style={`--c:${s.c}`} role="tab" aria-selected={i === 0 ? 'true' : 'false'}>
                <span class="hw-n">{i + 1}</span>
                <span class="hw-t">{s.t}</span>
                <span class="hw-w">{s.when}</span>
              </button>
            </li>
          ))}
        </ol>
        {steps.map((s, i) => (
          <section class="hw-card" data-k={s.k} hidden={i !== 0} style={`--c:${s.c}`} role="tabpanel">
            <div class="hw-head"><span class="hw-n">{i + 1}</span><h2>{s.t}</h2><span class="faint">{s.when}</span></div>
            <div class="hw-cols">
              <div class="hw-col a"><div class="dz-h">Agent</div><ul class="hw-ul">{s.agent.map(([i, x]) => <li><Icon k={i} /><span>{x}</span></li>)}</ul></div>
              <div class="hw-col y"><div class="dz-h">Ti</div><ul class="hw-ul">{s.you.map(([i, x]) => <li><Icon k={i} /><span>{x}</span></li>)}</ul></div>
            </div>
            <div class="hw-where"><span class="faint">Gde je to:</span>{s.where.map(([l, h]) => <a href={h} class="btn btn-line btn-sm">{l} →</a>)}</div>
            <div class="hw-nav">
              {i > 0 && <button type="button" class="btn btn-line btn-sm" data-go={steps[i - 1].k}>← {steps[i - 1].t}</button>}
              {i < steps.length - 1 && <button type="button" class="btn btn-go btn-sm" data-go={steps[i + 1].k} style="margin-left:auto">{steps[i + 1].t} →</button>}
            </div>
          </section>
        ))}
        <div class="mt-sec-h"><h2>Oko toga</h2><span class="faint">podešavanja i alati koje koristiš povremeno</span></div>
        <div class="hw-tools">
          {tools.map(([i, t, d, h]) => h === '#' ? <div class="hw-tool"><Icon k={i} /><b>{t}</b><span class="faint">{d}</span></div> : <a href={h} class="hw-tool"><Icon k={i} /><b>{t}</b><span class="faint">{d}</span></a>)}
        </div>
        <p class="faint" style="font-size:.84rem;margin:0">Pravilo koje važi svuda: agent ništa ne šalje u tvoje ime. Sve što ode od tebe, šalješ ti.</p>
      </div>
      {raw(`<script>(function(){function show(k){document.querySelectorAll('.hw-node').forEach(function(b){var on=b.dataset.k===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',on?'true':'false');});document.querySelectorAll('.hw-card').forEach(function(c){c.hidden=c.dataset.k!==k;});try{history.replaceState(null,'','#'+k)}catch(e){}}document.addEventListener('click',function(e){var b=e.target.closest('.hw-node,[data-go]');if(!b)return;show(b.dataset.k||b.dataset.go);});document.addEventListener('keydown',function(e){if(!/Arrow(Left|Right)/.test(e.key)||/INPUT|TEXTAREA/.test(document.activeElement.tagName))return;var n=[].slice.call(document.querySelectorAll('.hw-node'));var i=n.findIndex(function(b){return b.classList.contains('on')});i=Math.max(0,Math.min(n.length-1,i+(e.key==='ArrowRight'?1:-1)));show(n[i].dataset.k);});if(location.hash)show(location.hash.slice(1));})();</script>`)}
    </Layout>,
  );
});
