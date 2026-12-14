// Kanban kartica (14.12.2026, #7): fiksna mesta i najviše 4 stvari.
// 1) naslov + firma, 2) JEDAN red „sledeći korak“ koji zavisi od kolone, 3) fit kao obojena traka sa strane,
// 4) najviše jedno upozorenje. Sve ostalo je na strani oglasa (klik otvara bočni pregled).
// Oznake i boje su opisane u CARD_LEGEND, iz koje se pravi i Legenda (#9), pa se nikad ne razilaze.
import type { JobRow } from '../../types';
import { todayISO } from '../../lib/format';
import { fmtWhen } from '../../lib/tz';
import type { CardGap } from '../../lib/gapsStore';

export interface CardInfo { mail?: { n: number; waiting: boolean }; pkg: boolean; ivAt?: string; gap?: CardGap }

type Tone = 'go' | 'warn' | 'bad' | 'dim';
export interface Next { icon: string; text: string; tone: Tone }

/** Legenda kartice: isti podaci crtaju karticu i panel Legenda. */
export const CARD_LEGEND = {
  stripe: [
    ['traka-good', 'Zelena traka levo', 'Fit 8–10: oglas ti odlično odgovara.'],
    ['traka-mid', 'Žuta traka', 'Fit 6–7: dobar, uz neki kompromis.'],
    ['traka-low', 'Siva traka', 'Fit 5 ili manje, ili ocena još ne postoji.'],
  ],
  next: [
    ['🎯', 'Obavezno 7/9', 'Koliko obaveznih zahteva iz oglasa pokriva tvoj CV (izveštaj o rupama).'],
    ['📄', 'CV ✓ / CV ✗', 'Da li postoji CV prilagođen baš ovom oglasu.'],
    ['📦', 'Paket ✓', 'Cover letter i odgovori na pitanja iz forme su spremni.'],
    ['⏳', 'Čekaš 5 d', 'Koliko dana je prošlo od prijave.'],
    ['🔔', 'Follow-up danas', 'Vreme je da pitaš za status (poruka je spremna na oglasu).'],
    ['✉️', 'Čeka tvoj odgovor', 'Poslednji mejl u prepisci je od firme.'],
    ['📝', 'Zadatak', 'Nešto što firma čeka od tebe (test, video, dokument), sa rokom.'],
    ['📅', 'Razgovor uto 14:00', 'Sledeći zakazan razgovor, po tvom vremenu.'],
    ['🎉', 'Ponuda', 'Stigla je ponuda.'],
  ],
  warn: [
    ['⛔', 'Prevara', 'Provera legitimnosti kaže da je oglas verovatno lažan.'],
    ['⚠️', 'Upozorenje', 'Knockout uslov možda ne prolazi (lokacija, dozvola, jezik, plata) ili postoji rizik u oglasu.'],
    ['🕰️', 'Star oglas', 'Nađen pre 21+ dan: možda je zatvoren ili „večiti“.'],
  ],
} as const;

const short = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;
const daysSince = (iso?: string | null) => (iso ? Math.max(0, Math.floor((Date.now() - Date.parse(iso.slice(0, 10) + 'T12:00:00Z')) / 86400e3)) : null);

export function cardNext(j: JobRow, x: CardInfo): Next | null {
  const g = x.gap;
  const gapTxt = g && g.total ? `🎯 ${g.have}/${g.total}` : null;
  const gTone: Tone = g && g.total ? (g.have / g.total >= 0.8 ? 'go' : g.have / g.total >= 0.5 ? 'warn' : 'bad') : 'dim';
  const t = todayISO();
  switch (j.status) {
    case 'review':
      return g?.total ? { icon: '🎯', text: `Obavezno ${g.have}/${g.total}`, tone: gTone } : null;
    case 'ready': {
      const cv = !!j.cv_tailored;
      const parts = [cv ? 'CV ✓' : 'CV ✗', x.pkg ? 'Paket ✓' : null, gapTxt].filter(Boolean) as string[];
      return { icon: '', text: parts.join(' · '), tone: cv && x.pkg ? 'go' : 'warn' };
    }
    case 'applied': {
      if (x.mail?.waiting) return { icon: '✉️', text: 'Čeka tvoj odgovor', tone: 'warn' };
      if (j.todo) return { icon: '📝', text: j.todo + (j.todo_due ? ` · ${short(j.todo_due)}` : ''), tone: j.todo_due && j.todo_due < t ? 'bad' : 'warn' };
      if (j.follow_up_on && j.follow_up_on <= t) return { icon: '🔔', text: j.follow_up_on === t ? 'Follow-up danas' : 'Follow-up kasni', tone: 'warn' };
      const d = daysSince(j.applied_at);
      return { icon: '⏳', text: `Čekaš ${d ?? '?'} d${j.follow_up_on ? ` · follow-up ${short(j.follow_up_on)}` : ''}`, tone: 'dim' };
    }
    case 'interview':
      if (x.ivAt) return { icon: '📅', text: fmtWhen(x.ivAt), tone: 'go' };
      if (j.todo) return { icon: '📝', text: j.todo + (j.todo_due ? ` · ${short(j.todo_due)}` : ''), tone: 'warn' };
      if (x.mail?.waiting) return { icon: '✉️', text: 'Čeka tvoj odgovor', tone: 'warn' };
      return { icon: '⏳', text: 'Čekaš sledeći korak', tone: 'dim' };
    case 'offer':
      return { icon: '🎉', text: 'Ponuda', tone: 'go' };
    default:
      return null;
  }
}

export function cardWarn(j: JobRow, x: CardInfo): { icon: string; tip: string } | null {
  if (j.trust === 'scam') return { icon: '⛔', tip: 'Verovatno prevara (provera legitimnosti).' };
  if (x.gap?.ko === 'risk') return { icon: '⚠️', tip: `Knockout uslov možda ne prolazi: ${x.gap.risks.join(', ') || 'vidi oglas'}.` };
  if (j.trust === 'caution') return { icon: '⚠️', tip: 'Legitimnost: oprez. Proveri firmu pre prijave.' };
  const age = daysSince(j.found_at);
  if ((j.status === 'review' || j.status === 'ready') && age != null && age >= 21) return { icon: '🕰️', tip: `Nađen pre ${age} dana: možda je zatvoren.` };
  return null;
}

export const fitTone = (fit: number | null) => (fit == null ? 'low' : fit >= 8 ? 'good' : fit >= 6 ? 'mid' : 'low');

export function KCard({ j, x }: { j: JobRow; x: CardInfo }) {
  const n = cardNext(j, x);
  const w = cardWarn(j, x);
  return (
    <a href={`/jobs/${j.id}`} class={`card-mini kc kc-${fitTone(j.fit)}`} data-id={j.id} draggable="false" data-panel=".job-page" data-panel-wide data-panel-title={`${j.company} · ${j.title}`}>
      {w && <span class="kc-warn" data-tip={w.tip}>{w.icon}</span>}
      <div class="name">{j.title}</div>
      <div class="co" data-pii>{j.company}{j.fit != null && <span class="kc-fit"> · {j.fit}/10</span>}</div>
      {n && <div class={`kc-next t-${n.tone}`}>{n.icon && <span class="kc-i">{n.icon}</span>}{n.text}</div>}
    </a>
  );
}
