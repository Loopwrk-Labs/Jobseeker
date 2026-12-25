// Kartica na tabli (14.12.2026, izgled od 25.12.): fiksna mesta i najviše 4 stvari.
// 1) naslov + firma, 2) ocena kao prsten, 3) JEDAN red „sledeći korak“ koji zavisi od kolone,
// 4) najviše jedno upozorenje. Sve ostalo je na strani oglasa (klik otvara bočni pregled).
// Crvena tačka = čeka tebe. Oznake su opisane u CARD_LEGEND, iz koje se pravi i Legenda.
import type { JobRow } from '../../types';
import { todayISO } from '../../lib/format';
import { saidWhen } from '../../lib/tz';
import { FitRing, Icon, type IconName } from '../../views/icon';
import type { CardGap } from '../../lib/gapsStore';

export interface CardInfo { mail?: { n: number; waiting: boolean }; pkg: boolean; ivAt?: string; gap?: CardGap }

/** waits = crvena tačka (na tebi je red), strong = tamna pilula (zakazan razgovor). */
export interface Next { text: string; waits?: boolean; strong?: boolean; /** slobodan tekst (tvoj zadatak): zamućuje se u privatnom prikazu */ own?: boolean }

/** Legenda kartice: [znak, naziv, objašnjenje]. Znak je ikonica ili „dot“, „ring“, „pill“. */
export const CARD_LEGEND: readonly (readonly [IconName | 'dot' | 'ring' | 'pill', string, string])[] = [
  ['ring', 'Ocena 9 od 10', 'Koliko ti oglas odgovara: 8 do 10 odlično, 6 i 7 uz neki kompromis. U aplikaciju ulazi samo 5 i više.'],
  ['dot', 'Čeka tebe', 'Crvena tačka znači da je red na tebi: prijava za slanje, podsetnik, zadatak, mejl bez odgovora ili ponuda.'],
  ['pill', 'Sutra u 13:00', 'Sledeći zakazan razgovor, po tvom vremenu.'],
  ['meta', 'Obavezno 7 od 9', 'Koliko obaveznih zahteva iz oglasa pokriva tvoj CV (izveštaj o rupama).'],
  ['cv', 'CV i pismo', 'Da li su CV prilagođen baš ovom oglasu i pismo sa odgovorima spremni.'],
  ['sat', 'Čekaš 5 dana', 'Koliko dana je prošlo od prijave.'],
  ['upozorenje', 'Upozorenje', 'Verovatna prevara, uslov koji možda ne prolazi (lokacija, dozvola, jezik, plata) ili rizik u oglasu. Pređi mišem za razlog.'],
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

export function cardWarn(j: JobRow, x: CardInfo): { icon: IconName; bad?: boolean; tip: string } | null {
  if (j.trust === 'scam') return { icon: 'upozorenje', bad: true, tip: 'Verovatno prevara (provera legitimnosti).' };
  if (x.gap?.ko === 'risk') return { icon: 'upozorenje', tip: `Ovaj uslov možda ne prolazi: ${x.gap.risks.join(', ') || 'vidi oglas'}.` };
  if (j.trust === 'caution') return { icon: 'upozorenje', tip: 'Legitimnost: oprez. Proveri firmu pre prijave.' };
  const age = daysSince(j.found_at);
  if ((j.status === 'review' || j.status === 'ready') && age != null && age >= 21) return { icon: 'istorija', tip: `Nađen pre ${days(age)}: možda je zatvoren.` };
  return null;
}

export function KCard({ j, x }: { j: JobRow; x: CardInfo }) {
  const n = cardNext(j, x);
  const w = cardWarn(j, x);
  return (
    <a href={`/jobs/${j.id}`} class="card-mini kc" data-id={j.id} draggable="false" data-panel=".job-page" data-panel-wide data-panel-title={`${j.company} · ${j.title}`}>
      <span class="kt"><span><b class="name">{j.title}</b><span class="co" data-pii>{j.company}</span></span><FitRing fit={j.fit} /></span>
      {(n || w) && (
        <span class="kb">
          {n && <span class={`kn${n.strong ? ' k' : ''}`}>{n.waits && <span class="reddot"></span>}{n.own ? <span data-pii>{n.text}</span> : n.text}</span>}
          {w && <span class={`kc-warn${w.bad ? ' bad' : ''}`} data-tip={w.tip} aria-label={w.tip}><Icon n={w.icon} /></span>}
        </span>
      )}
    </a>
  );
}
