// Kartica na tabli (14.12.2026, izgled od 25.12.): fiksna mesta i najviše 4 stvari.
// 1) naslov + firma, 2) ocena kao prsten, 3) JEDAN red „sledeći korak“ koji zavisi od kolone,
// 4) JEDNO mesto za ikonicu (slot): vidi se najvažnija, a prelaz mišem ili dodir otvara mini Dock sa svima (public/dock.js).
// Boja je samo tačka uz ikonicu: crvena = čeka tebe, žuta = pazi, zelena = dobra vest.
// Oznake su opisane u CARD_LEGEND, iz koje se pravi i Legenda.
import type { JobRow } from '../../types';
import { todayISO } from '../../lib/format';
import { saidWhen } from '../../lib/tz';
import { FitRing, IconUse, TONE_CLASS, type IconName, type Tone } from '../../views/icon';
import type { CardGap } from '../../lib/gapsStore';

export interface CardInfo { mail?: { n: number; waiting: boolean }; pkg: boolean; ivAt?: string; gap?: CardGap }

/** waits = crvena tačka (na tebi je red), strong = tamna pilula (zakazan razgovor). */
export interface Next { text: string; waits?: boolean; strong?: boolean; /** slobodan tekst (tvoj zadatak): zamućuje se u privatnom prikazu */ own?: boolean }

/** Legenda kartice: [znak, naziv, objašnjenje]. Znak je ikonica ili „dot“, „dotw“, „dotg“, „ring“, „pill“. */
export const CARD_LEGEND: readonly (readonly [IconName | 'dot' | 'dotw' | 'dotg' | 'ring' | 'pill', string, string])[] = [
  ['ring', 'Ocena 9 od 10', 'Koliko ti oglas odgovara: 8 do 10 odlično, 6 i 7 uz neki kompromis. U aplikaciju ulazi samo 5 i više.'],
  ['dot', 'Čeka tebe', 'Crvena tačka: red je na tebi. Prijava za slanje, podsetnik, zadatak ili mejl bez odgovora.'],
  ['dotw', 'Pazi', 'Žuta tačka: rok je blizu, oglas je sumnjiv ili star, ili neki uslov možda ne prolazi.'],
  ['dotg', 'Dobra vest', 'Zelena tačka: zakazan razgovor, prolaz u sledeći krug ili ponuda.'],
  ['vise', 'Sve oznake oglasa', 'Na kartici se vidi samo najvažnija ikonica, a broj pored nje kaže koliko ih još ima. Pređi mišem ili dodirni i otvara se traka sa svima.'],
  ['pill', 'Sutra u 13:00', 'Sledeći zakazan razgovor, po tvom vremenu.'],
  ['meta', 'Obavezno 7 od 9', 'Koliko obaveznih zahteva iz oglasa pokriva tvoj CV (izveštaj o rupama).'],
  ['cv', 'CV i pismo', 'Da li su CV prilagođen baš ovom oglasu i pismo sa odgovorima spremni.'],
  ['sat', 'Čekaš 5 dana', 'Koliko dana je prošlo od prijave.'],
  ['upozorenje', 'Upozorenje', 'Verovatna prevara ili uslov koji možda ne prolazi (lokacija, dozvola, jezik, plata).'],
  ['istorija', 'Star oglas', 'Nađen pre 21 dan ili više: možda je zatvoren.'],
];

const short = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;
const daysSince = (iso?: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso.slice(0, 10) + 'T12:00:00Z')) / 86400e3)) : null);

const days = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'dan' : 'dana'}`;

export function cardNext(j: JobRow, x: CardInfo): Next | null {
  const g = x.gap;
  const t = todayISO();
  const todo = (): Next => ({ text: j.todo + (j.todo_due ? `, do ${short(j.todo_due)}` : ''), waits: true, own: true });
  switch (j.status) {
    case 'review':
      return g?.total ? { text: `Obavezno ${g.have} od ${g.total}` } : null;
    case 'ready': {
      const cv = !!j.cv_tailored;
      return { text: cv ? (x.pkg ? 'CV i pismo spremni' : 'CV spreman, bez pisma') : x.pkg ? 'Pismo spremno, bez CV-a' : 'Još nema CV ni pismo', waits: cv || x.pkg };
    }
    case 'applied': {
      if (x.mail?.waiting) return { text: 'Čeka tvoj odgovor', waits: true };
      if (j.todo) return todo();
      const d = daysSince(j.applied_at);
      if (j.follow_up_on && j.follow_up_on <= t) {
        const over = Math.round((Date.parse(t) - Date.parse(j.follow_up_on)) / 86400e3);
        return { text: over ? `Podsetnik kasni ${days(over)}` : 'Podsetnik danas', waits: true };
      }
      return { text: d == null ? 'Čekaš odgovor' : d === 0 ? 'Poslato danas' : `Čekaš ${days(d)}` };
    }
    case 'interview':
      if (x.ivAt) return { text: saidWhen(x.ivAt), strong: true };
      if (j.todo) return todo();
      if (x.mail?.waiting) return { text: 'Čeka tvoj odgovor', waits: true };
      return { text: 'Čekaš sledeći korak' };
    case 'offer':
      return { text: 'Ponuda je stigla', waits: true };
    default:
      return null;
  }
}

/** Jedna oznaka oglasa. Bez tone je samo podatak (nema tačku i ne zauzima slot). own = slobodan tekst, zamućuje se u privatnom prikazu. */
export interface Signal { icon: IconName; name: string; tone?: Tone; tip?: string; own?: boolean }
const RANK: Record<Tone, number> = { wait: 0, warn: 1, good: 2 };

/** Sve oznake oglasa, najvažnija prva. Prevara ide ispred svega. */
export function cardSignals(j: JobRow, x: CardInfo, now = Date.now()): Signal[] {
  const t = todayISO();
  const out: Signal[] = [];
  const add = (icon: IconName, name: string, tone?: Tone, tip?: string, own?: boolean) => out.push({ icon, name, tone, tip, own });
  const open = j.status !== 'rejected';
  if (open) {
    // čeka tebe
    if (j.status === 'ready' && (j.cv_tailored || x.pkg)) add('posalji', 'Spremno za slanje', 'wait');
    if (x.mail?.waiting) add('mejl', 'Mejl čeka odgovor', 'wait');
    if (j.todo) add('zad', j.todo, 'wait', undefined, true);
    if (j.status === 'applied' && j.follow_up_on && j.follow_up_on <= t) add('zvono', j.follow_up_on === t ? 'Podsetnik danas' : 'Podsetnik kasni', 'wait');
    // pazi
    if (j.todo && j.todo_due) {
      const d = Math.round((Date.parse(j.todo_due) - Date.parse(t)) / 86400e3);
      if (d <= 2) add('sat', d < 0 ? 'Rok je prošao' : d === 0 ? 'Rok je danas' : d === 1 ? 'Rok je sutra' : 'Rok je prekosutra', 'warn');
    }
    if (j.trust === 'scam') add('stit', 'Verovatno prevara', 'warn', 'Provera legitimnosti je našla ozbiljne sumnje.');
    else if (j.trust === 'caution') add('stit', 'Proveri firmu', 'warn', 'Legitimnost: oprez. Proveri firmu pre prijave.');
    if (x.gap?.ko === 'risk' && ['review', 'ready'].includes(j.status)) add('upozorenje', 'Uslov možda ne prolazi', 'warn', x.gap.risks.join(', ') || undefined);
    const age = j.found_at ? Math.floor((now - Date.parse(j.found_at.slice(0, 10) + 'T12:00:00Z')) / 86400e3) : null;
    if ((j.status === 'review' || j.status === 'ready') && age != null && age >= 21) add('istorija', 'Star oglas', 'warn', `Nađen pre ${days(age)}: možda je zatvoren.`);
    // dobra vest
    if (j.status === 'offer') add('pehar', 'Ponuda je stigla', 'good');
    if (x.ivAt) add('video', saidWhen(x.ivAt), 'good', 'Zakazan razgovor.');
    if (j.status === 'interview' && (j.process_at ?? 0) >= 2) add('napred', 'Prošao u sledeći krug', 'good');
  }
  // podaci
  if (x.gap?.total) add('meta', `Obavezno ${x.gap.have} od ${x.gap.total}`);
  if (j.cv_tailored) add('cv', 'CV za ovaj oglas');
  if (x.pkg) add('paket', 'Pismo i odgovori');
  if (j.salary_min || j.salary_max) add('novac', 'Plata piše u oglasu');
  if (j.trust === 'ok') add('stit', 'Firma je proverena');
  const first = (s: Signal) => (j.trust === 'scam' && s.icon === 'stit' ? -1 : s.tone ? RANK[s.tone] : 9);
  return out.map((s, i) => [s, i] as const).sort((a, b) => first(a[0]) - first(b[0]) || a[1] - b[1]).map(([s]) => s);
}
/** Ikonice koje slot i Dock mogu da nacrtaju: strana sa karticama ih stavlja jednom (IconSprite). */
export const SIGNAL_ICONS: readonly IconName[] = ['posalji', 'mejl', 'zad', 'zvono', 'sat', 'stit', 'upozorenje', 'istorija', 'pehar', 'video', 'napred', 'meta', 'cv', 'paket', 'novac', 'vise'];

/** Slot: najvažnija ikonica sa tačkom; bez oznaka nema ničeg, a ako su samo podaci, tri tihe tačkice. */
export function Slot({ list }: { list: Signal[] }) {
  if (!list.length) return null;
  const main = list[0].tone ? list[0] : null;
  const more = list.filter((s) => s.tone).length - 1;
  return (
    <span class={`slot${main ? '' : ' q'}`} role="button" tabindex={0} aria-haspopup="true" aria-label="Oznake oglasa">
      <IconUse n={main?.icon ?? 'vise'} />
      {main?.tone && <i class={TONE_CLASS[main.tone]}></i>}
      {more > 0 && <small>+{more}</small>}
      <span class="dk" hidden>{list.map((s) => <span data-i={s.icon} data-t={s.tone ? TONE_CLASS[s.tone] : undefined} data-x={s.tip} data-pii={s.own || undefined}>{s.name}</span>)}</span>
    </span>
  );
}

export function KCard({ j, x }: { j: JobRow; x: CardInfo }) {
  const n = cardNext(j, x);
  const list = cardSignals(j, x);
  return (
    <a href={`/jobs/${j.id}`} class="card-mini kc kc2" data-id={j.id} draggable="false" data-panel=".job-page" data-panel-wide data-panel-title={`${j.company} · ${j.title}`}>
      <span class="kt kl">
        <b class="name">{j.title}</b><span class="co" data-pii>{j.company}</span>
        {n && <span class={`kn${n.strong ? ' k' : ''}`}>{n.own ? <span data-pii>{n.text}</span> : n.text}</span>}
      </span>
      <span class="kr"><FitRing fit={j.fit} /><Slot list={list} /></span>
    </a>
  );
}
