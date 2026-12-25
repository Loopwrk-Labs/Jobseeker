// Legenda (14.12.2026, izgled od 25.12.): objašnjava svaku oznaku i funkciju aplikacije na jednom mestu.
// Kartica se crta iz iste definicije (CARD_LEGEND), pa legenda ne može da zastari kad se oznaka promeni.
import { CARD_LEGEND } from '../modules/jobs/card';
import { STATUS_DESC, STATUS_LABEL, type JobStatus } from '../types';
import { FitRing, Icon, StageMark, ToneDot, type IconName } from './icon';

type Mark = IconName | 'dot' | 'dotw' | 'dotg' | 'ring' | 'pill' | 'ink' | 'hatch' | 'hollow' | `key:${string}` | `stage:${JobStatus}`;
type Row = readonly [Mark, string, string];
const M = ({ m }: { m: Mark }) =>
  m === 'dot' ? <ToneDot t="wait" />
  : m === 'dotw' ? <ToneDot t="warn" />
  : m === 'dotg' ? <ToneDot t="good" />
  : m === 'ring' ? <FitRing fit={9} />
  : m === 'pill' ? <span class="lg-pill"></span>
  : m === 'ink' || m === 'hatch' || m === 'hollow' ? <i class={`sw ${m}`}></i>
  : m.startsWith('key:') ? <kbd>{m.slice(4)}</kbd>
  : m.startsWith('stage:') ? <StageMark s={m.slice(6) as JobStatus} />
  : <Icon n={m as IconName} />;
const Sec = ({ title, rows, id }: { title: string; rows: readonly Row[]; id: string }) => (
  <details class="lg-sec" id={`lg-${id}`} open={id === 'kartica'}>
    <summary>{title}<Icon n="dole" /></summary>
    <dl>{rows.map(([m, t, d]) => <><dt><span class="lg-i"><M m={m} /></span>{t}</dt><dd>{d}</dd></>)}</dl>
  </details>
);

const FAZE: Row[] = (['review', 'ready', 'applied', 'interview', 'offer', 'rejected'] as const).map((s): Row => [`stage:${s}`, STATUS_LABEL[s], STATUS_DESC[s]]);

const OGLAS: Row[] = [
  ['ring', 'Ocena 8 od 10', 'Koliko ti oglas odgovara po proceni agenta (uloga, nivo, domen, lokacija). U tracker ulazi samo 5 i više.'],
  ['meta', 'Obavezno 7 od 9', 'Izveštaj o rupama: koliko obaveznih zahteva iz oglasa pokriva tvoj CV. Detalji su na oglasu, kartica Prijava.'],
  ['ink', 'Piše u CV-u', 'Zahtev iz oglasa se vidi u CV-u koji šalješ.'],
  ['hatch', 'U profilu, ne u CV-u', 'Imaš to iskustvo (piše u profilu), ali ga CV ne pominje. Najlakša popravka: prilagođen CV.'],
  ['hollow', 'Nemaš', 'Ne piše ni u CV-u ni u profilu. Dodaj samo ako stvarno imaš.'],
  ['upozorenje', 'Uslov koji izbacuje', 'Uslov koji automatski odbija prijavu (lokacija, dozvola, jezik, plata, ugovor) možda ne prolazi prema tvojim uslovima iz profila.'],
  ['upit', 'Proveri', 'Oglas ima uslov, a u profilu fali podatak ili ne može sigurno da se uporedi. Aplikacija ne pogađa.'],
  ['novi', 'Svež oglas', 'Objavljen pre manje od 3 dana. Prijave u prvim danima imaju najbolje šanse.'],
  ['srce', 'Model ukusa', 'Koliko oglas liči na one na koje se stvarno prijavljuješ (uči iz tvojih odluka).'],
  ['ljudi', 'Poznanici u firmi', 'Ljudi iz te firme iz tvojih kontakata ili prepiske: mogući preporučioci.'],
  ['stit', 'Legitimnost', 'Provera da li je oglas i firma stvarna (ok / oprez / prevara).'],
  ['cv', 'Prilagođen CV', 'CV napravljen baš za ovaj oglas, samo iz tvog profila. Dugme „Napravi prilagođen CV“ šalje zahtev agentu.'],
  ['paket', 'Paket prijave', 'Cover letter i odgovori na pitanja iz forme, spremni za kopiranje.'],
];

const AGENT: Row[] = [
  ['traz', 'Veliki agent (oglasi)', 'Pretražuje platforme po tvojim grupama pretrage, proverava oglase i upisuje dobre u „Za pregled“. Za svaki napravi analizu zahteva.'],
  ['mejl', 'Mali agent (mejlovi)', 'Čita mejlove o prijavama i sam menja status: potvrda, poziv na razgovor, test, odbijenica, ponuda.'],
  ['zad', 'Dnevnik', 'Šta je agent uradio u svakom pokretanju (Agent → Dnevnik).'],
  ['x', 'Šta agent nikad ne radi', 'Ne šalje mejlove ni prijave, ne klikće Apply, ne pravi naloge i ne izmišlja iskustvo. Sve šalješ ti.'],
  ['link', 'Tvoj AI', 'Agent radi u tvom Claude ili ChatGPT nalogu i vidi samo tvoje podatke (Agent → Poveži svoj AI).'],
];

const PROFIL: Row[] = [
  ['ja', 'Profil', 'Sve što agent zna o tebi. Prijave i CV-evi se pišu samo iz ovoga.'],
  ['ok', 'Rezultati', 'Prepisuju se doslovno u CV, cover letter i odgovore. Sa brojevima.'],
  ['stit', 'Uslovi', 'Lokacija, dozvola, jezici, plata, ugovor: koriste se za knockout proveru i kao odgovori u formama.'],
  ['mikrofon', 'Pričaj', 'Ispričaš glasom, a tvoj AI (Claude ili ChatGPT) upiše u taj deo profila. Ide preko tvog naloga.'],
  ['traz', 'Grupe pretrage', 'Vrste posla koje tražiš (1–5), svaka sa nivoom i ulogama. Agent za svaku pravi posebne pretrage.'],
];

const GORE: Row[] = [
  ['oko', 'Sakrij podatke', 'Zamagljuje firme, imena, mejlove i plate, za deljenje ekrana.'],
  ['mesec', 'Tema', 'Automatski (kao sistem), svetla ili tamna.'],
  ['jezik', 'SR / EN', 'Jezik interfejsa.'],
  ['zvono', 'Notifikacije', 'Obaveštenja na ovom uređaju: razgovori, odbijenice, ponude, novi oglasi, jutarnji pregled.'],
  ['upit', 'Legenda', 'Ova lista.'],
];

const PRECICE: Row[] = [
  ['key:/', 'Pretraga', 'Stavlja kursor u polje za pretragu.'],
  ['key:n', 'Novi oglas', 'Otvara formu za dodavanje.'],
  ['key:?', 'Legenda', 'Otvara ili zatvara ovu listu.'],
  ['key:g', 'pa d, j, b, x, p ili a', 'Idi na Danas, Oglase, Tablu, Izbačene, Profil ili Agent.'],
];

export const Legend = () => (
  <dialog class="app-legend" id="legend" aria-label="Legenda">
    <header class="lg-head"><div><h2>Legenda</h2><span class="faint">Šta znači svaka oznaka i šta koji deo radi</span></div><button type="button" class="rnd" data-close aria-label="Zatvori"><Icon n="x" /></button></header>
    <div class="lg-body">
      <Sec id="kartica" title="Kartica na tabli" rows={CARD_LEGEND} />
      <Sec id="faze" title="Faze prijave" rows={FAZE} />
      <Sec id="oglas" title="Oglas i izveštaj o rupama" rows={OGLAS} />
      <Sec id="agent" title="Agent" rows={AGENT} />
      <Sec id="profil" title="Profil i pretraga" rows={PROFIL} />
      <Sec id="gore" title="Dugmad gore desno i u meniju naloga" rows={GORE} />
      <Sec id="precice" title="Prečice na tastaturi" rows={PRECICE} />
    </div>
  </dialog>
);
