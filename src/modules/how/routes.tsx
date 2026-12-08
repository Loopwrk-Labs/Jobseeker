/** "Kako radi Jobseeker": an interactive step-by-step map of what happens when, for new users. */
import { Hono } from 'hono';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash } from '../../views/helpers';

type Vars = { user: SessionUser | null };
export const howRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

interface Step { k: string; t: string; when: string; agent: string[]; you: string[]; where: [string, string][]; c: string }

const STEPS: Step[] = [
  { k: 'find', t: 'Agent nađe oglas', when: 'Svako jutro radnim danima', c: '#22b8cf',
    agent: ['Pretražuje platforme po tvojim stubovima (Head/Senior, Mid, Junior ops).', 'Otvara original oglasa i proverava da je živ i legitiman.', 'Izbacuje sve što ne prolazi tvrde filtere (nije remote, ne prima Srbiju, zatvoren…).', 'Daje ocenu 1–10 i upisuje rizike.'],
    you: ['Ništa. Ili dodaš oglas ručno kad nađeš nešto sam.'],
    where: [['Pretraga po stubovima', '/search'], ['Platforme', '/platforms'], ['Dodaj oglas', '/jobs/new']] },
  { k: 'review', t: 'Ti pregledaš', when: 'Kad stigneš, najbolje ujutru', c: '#4f8cff',
    agent: ['Na Danas stranici ti pokaže šta je novo i šta je prvo na redu.', 'Model ukusa označi koliko oglas liči na ono što ti biraš.'],
    you: ['Prevučeš oglas u „Spremno za slanje“ ako ti se sviđa.', 'Izbaciš ga ako ne, po mogućstvu sa razlogom: to uči model.'],
    where: [['Danas', '/'], ['Svi oglasi', '/jobs'], ['Izbačeni', '/excluded']] },
  { k: 'pack', t: 'Paket i prilagođen CV', when: 'Sledeće pokretanje agenta', c: '#a77bff',
    agent: ['Za oglase sa ocenom 7+ (ili kad klikneš „Napravi prilagođen CV“) pravi CV u tvom dizajnu, prilagođen oglasu.', 'Piše cover letter i odgovore na pitanja iz forme, samo iz tvog profila, bez izmišljanja.', 'ATS: proveri koje ključne reči iz oglasa imaš.'],
    you: ['Pročitaš i po potrebi ispraviš.', 'Na kartici trepće zeleno svetlo dok agent radi na CV-u.'],
    where: [['CV i materijali', '/materials'], ['Profil', '/profile']] },
  { k: 'send', t: 'Ti pošalješ', when: 'Kad si spreman', c: '#22a06b',
    agent: ['Ništa. Agent nikad ne šalje prijave, ne klikće Apply i ne popunjava forme.'],
    you: ['Preuzmeš PDF ili pošalješ link sa praćenjem, pa se prijaviš na sajtu firme.', 'Prebaciš oglas u „Poslato“.'],
    where: [['Svi oglasi', '/jobs']] },
  { k: 'mail', t: 'Gmail prati odgovor', when: 'Svako pokretanje', c: '#f5a524',
    agent: ['Čita potvrde, pozive, testove i odbijenice i sam menja status i fazu.', 'Dodaje kontakte, intervjue u kalendar i testove sa rokom.'],
    you: ['Samo čitaš mejl kao i inače.'],
    where: [['Kalendar', '/calendar'], ['Testovi', '/tests'], ['Veze', '/veze']] },
  { k: 'iv', t: 'Test ili intervju', when: 'Kad te pozovu', c: '#e8590c',
    agent: ['Pravi brief o firmi i ljudima sa kojima pričaš.', 'Podseća te na rokove za testove.'],
    you: ['Uradiš test ili intervju.', 'Posle intervjua zapišeš kako je bilo: to ide u statistiku.'],
    where: [['Kalendar', '/calendar'], ['STAR priče', '/materials?tab=stories']] },
  { k: 'follow', t: 'Follow-up', when: '~10 dana bez odgovora', c: '#c2255c',
    agent: ['Napiše follow-up poruku na oglasu, sa kanalom i naslovom.', 'Za odbijenice pripremi Gmail draft odgovora.'],
    you: ['Kopiraš poruku i pošalješ je, pa klikneš „Poslao sam“.'],
    where: [['Danas', '/']] },
  { k: 'end', t: 'Ishod', when: 'Kraj procesa', c: '#2b8a3e',
    agent: ['Upisuje ishod i uči: šta donosi odgovore, koje platforme rade, šta ti se sviđa.'],
    you: ['Ponuda: kalkulator ti pokaže koliko je to neto. Odbijenica: idemo dalje.'],
    where: [['Statistika', '/stats'], ['Kalkulator plate', '/calculator'], ['Model ukusa', '/ml']] },
];

howRoutes.get('/how', (c) => {
  const user = c.get('user') as SessionUser;
  const owner = user.role === 'admin' && (user.db ?? 'DB') === 'DB';
  const steps = STEPS.map((s) => ({ ...s, where: s.where.filter(([, h]) => owner || h !== '/ml') }));
  return c.html(
    <Layout title="Kako radi" active="how" user={user}>
      <Topbar crumb={<b>Kako radi Jobseeker</b>} />
      <div class="content dz mt">
        {c.req.query('welcome') && <Flash>Dobrodošao! Tvoj Jobseeker je spreman. Prođi kroz korake ispod, pa <a href="/">kreni od Danas →</a></Flash>}
        <header class="dz-hero">
          <div class="dz-hero-t">
            <div class="dz-date">Kako radi</div>
            <h1>Od oglasa do ponude, u 8 koraka</h1>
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
              <div class="hw-col a"><div class="dz-h">Agent</div><ul>{s.agent.map((x) => <li>{x}</li>)}</ul></div>
              <div class="hw-col y"><div class="dz-h">Ti</div><ul>{s.you.map((x) => <li>{x}</li>)}</ul></div>
            </div>
            <div class="hw-where"><span class="faint">Gde je to:</span>{s.where.map(([l, h]) => <a href={h} class="btn btn-line btn-sm">{l} →</a>)}</div>
            <div class="hw-nav">
              {i > 0 && <button type="button" class="btn btn-line btn-sm" data-go={steps[i - 1].k}>← {steps[i - 1].t}</button>}
              {i < steps.length - 1 && <button type="button" class="btn btn-go btn-sm" data-go={steps[i + 1].k} style="margin-left:auto">{steps[i + 1].t} →</button>}
            </div>
          </section>
        ))}
        <p class="faint" style="font-size:.84rem;margin:0">Pravilo koje važi svuda: agent ništa ne šalje u tvoje ime. Sve što ode od tebe, šalješ ti.</p>
      </div>
      {raw(`<script>(function(){function show(k){document.querySelectorAll('.hw-node').forEach(function(b){var on=b.dataset.k===k;b.classList.toggle('on',on);b.setAttribute('aria-selected',on?'true':'false');});document.querySelectorAll('.hw-card').forEach(function(c){c.hidden=c.dataset.k!==k;});try{history.replaceState(null,'','#'+k)}catch(e){}}document.addEventListener('click',function(e){var b=e.target.closest('.hw-node,[data-go]');if(!b)return;show(b.dataset.k||b.dataset.go);});document.addEventListener('keydown',function(e){if(!/Arrow(Left|Right)/.test(e.key)||/INPUT|TEXTAREA/.test(document.activeElement.tagName))return;var n=[].slice.call(document.querySelectorAll('.hw-node'));var i=n.findIndex(function(b){return b.classList.contains('on')});i=Math.max(0,Math.min(n.length-1,i+(e.key==='ArrowRight'?1:-1)));show(n[i].dataset.k);});if(location.hash)show(location.hash.slice(1));})();</script>`)}
    </Layout>,
  );
});
