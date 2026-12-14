// Legenda (14.12.2026, #9): dugme „?“ gore desno. Objašnjava svaku oznaku i funkciju aplikacije
// na jednom mestu. Kartica i izveštaj o rupama se crtaju iz istih definicija (CARD_LEGEND, STATE, KO),
// pa legenda ne može da zastari kad se oznaka promeni.
import { CARD_LEGEND } from '../modules/jobs/card';
import { STATE, KO } from '../modules/jobs/gapsView';

type Row = readonly [string, string, string];
const Sec = ({ icon, title, rows, id }: { icon: string; title: string; rows: readonly Row[]; id: string }) => (
  <details class="lg-sec" id={`lg-${id}`} open={id === 'kartica'}>
    <summary><span>{icon}</span>{title}</summary>
    <dl>{rows.map(([i, t, d]) => <><dt><span class="lg-i">{i.startsWith('traka-') ? <i class={`lg-stripe ${i}`}></i> : i}</span>{t}</dt><dd>{d}</dd></>)}</dl>
  </details>
);

const OGLAS: Row[] = [
  ['🔟', 'Fit 8/10', 'Koliko ti oglas odgovara po proceni agenta (uloga, nivo, domen, lokacija). U tracker ulazi samo 5 i više.'],
  ['🎯', 'Obavezno 7/9', 'Izveštaj o rupama: koliko obaveznih zahteva iz oglasa pokriva tvoj CV. Detalji su na oglasu, kartica Prijava.'],
  [STATE.cv[0], 'Piše u CV-u', 'Zahtev iz oglasa se vidi u CV-u koji šalješ.'],
  [STATE.profile[0], 'U profilu, ne u CV-u', 'Imaš to iskustvo (piše u profilu), ali ga CV ne pominje. Najlakša popravka: prilagođen CV.'],
  [STATE.none[0], 'Nemaš', 'Ne piše ni u CV-u ni u profilu. Dodaj samo ako stvarno imaš.'],
  [KO.risk[0], 'Knockout rizik', 'Uslov koji automatski izbacuje (lokacija, dozvola, jezik, plata, ugovor) možda ne prolazi prema tvojim uslovima iz profila.'],
  [KO.unknown[0], 'Proveri', 'Oglas ima uslov, a u profilu fali podatak ili ne može sigurno da se uporedi. Aplikacija ne pogađa.'],
  ['🆕', 'Svež oglas', 'Objavljen pre manje od 3 dana. Prijave u prvim danima imaju najbolje šanse.'],
  ['♥', 'Model ukusa', 'Koliko oglas liči na one na koje se stvarno prijavljuješ (uči iz tvojih odluka).'],
  ['👥', 'Poznanici u firmi', 'Ljudi iz te firme iz tvojih kontakata ili prepiske: mogući preporučioci.'],
  ['🛡️', 'Legitimnost', 'Provera da li je oglas i firma stvarna (ok / oprez / prevara).'],
  ['📄', 'Prilagođen CV', 'CV napravljen baš za ovaj oglas, samo iz tvog profila. Dugme „Napravi prilagođen CV“ šalje zahtev agentu.'],
  ['📦', 'Paket prijave', 'Cover letter i odgovori na pitanja iz forme, spremni za kopiranje.'],
];

const AGENT: Row[] = [
  ['🔎', 'Veliki agent (oglasi)', 'Pretražuje platforme po tvojim grupama pretrage, proverava oglase i upisuje dobre u „Za pregled“. Za svaki napravi analizu zahteva.'],
  ['📬', 'Mali agent (mejlovi)', 'Čita mejlove o prijavama i sam menja status: potvrda, poziv na razgovor, test, odbijenica, ponuda.'],
  ['🗒️', 'Dnevnik', 'Šta je agent uradio u svakom pokretanju (Agent → Dnevnik).'],
  ['✋', 'Šta agent nikad ne radi', 'Ne šalje mejlove ni prijave, ne klikće Apply, ne pravi naloge i ne izmišlja iskustvo. Sve šalješ ti.'],
  ['🔗', 'Tvoj AI', 'Agent radi u tvom Claude ili ChatGPT nalogu i vidi samo tvoje podatke (Agent → Poveži svoj AI).'],
];

const PROFIL: Row[] = [
  ['👤', 'Profil', 'Sve što agent zna o tebi. Prijave i CV-evi se pišu samo iz ovoga.'],
  ['⭐', 'Rezultati', 'Prepisuju se doslovno u CV, cover letter i odgovore. Sa brojevima.'],
  ['🚧', 'Uslovi', 'Lokacija, dozvola, jezici, plata, ugovor: koriste se za knockout proveru i kao odgovori u formama.'],
  ['🎙️', 'Pričaj', 'Ispričaš glasom, a tvoj AI (Claude ili ChatGPT) upiše u taj deo profila. Ide preko tvog naloga.'],
  ['🧭', 'Grupe pretrage', 'Vrste posla koje tražiš (1–5), svaka sa nivoom i ulogama. Agent za svaku pravi posebne pretrage.'],
];

const GORE: Row[] = [
  ['👁️', 'Sakrij podatke', 'Zamagljuje firme, imena, mejlove i plate, za deljenje ekrana.'],
  ['🌓', 'Tema', 'Automatski (kao sistem), svetla ili tamna.'],
  ['🌐', 'SR / EN', 'Jezik interfejsa.'],
  ['🔔', 'Notifikacije', 'Obaveštenja na ovom uređaju: razgovori, odbijenice, ponude, novi oglasi, jutarnji pregled.'],
  ['❓', 'Legenda', 'Ova lista.'],
];

const PRECICE: Row[] = [
  ['⌨️', '/', 'Pretraga'],
  ['⌨️', 'n', 'Novi oglas'],
  ['⌨️', '?', 'Otvori ili zatvori legendu'],
  ['⌨️', 'g pa d / j / b / x / p / a', 'Idi na Danas / Oglasi / Tabla / Izbačeni / Profil / Agent'],
];

export const Legend = () => (
  <dialog class="app-legend" id="legend" aria-label="Legenda">
    <header class="lg-head"><h2>Legenda</h2><span class="faint">Šta znači svaka oznaka i šta koji deo radi</span><button type="button" class="sp-x" data-close aria-label="Zatvori">✕</button></header>
    <div class="lg-body">
      <Sec id="kartica" icon="🗂️" title="Kanban kartica" rows={[...CARD_LEGEND.stripe, ...CARD_LEGEND.next, ...CARD_LEGEND.warn]} />
      <Sec id="oglas" icon="📄" title="Oglas i izveštaj o rupama" rows={OGLAS} />
      <Sec id="agent" icon="🤖" title="Automatska pretraga (agent)" rows={AGENT} />
      <Sec id="profil" icon="👤" title="Profil i pretraga" rows={PROFIL} />
      <Sec id="gore" icon="↗️" title="Ikonice gore desno" rows={GORE} />
      <Sec id="precice" icon="⌨️" title="Prečice na tastaturi" rows={PRECICE} />
    </div>
  </dialog>
);

export const LegendButton = () => (
  <button type="button" class="lg-btn" data-legend-open data-tip="Legenda: šta znači svaka oznaka" aria-label="Legenda">?</button>
);
