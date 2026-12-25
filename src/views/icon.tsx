// Ikonice i znaci cele aplikacije (25.12.2026). Jedna debljina linije, boja teksta oko njih.
import { raw } from 'hono/html';
import type { JobStatus } from '../types';

const P = {
  danas: 'M4 11.5 12 5l8 6.5M6.5 10v8.5h11V10',
  oglasi: 'M4 8.5h16v10H4zM9 8.5V6h6v2.5M4 13h16',
  kal: 'M5 6.5h14v12.5H5zM5 11h14M9 4v4M15 4v4',
  ja: 'M12 11.5a3.6 3.6 0 1 0 0-7.2 3.6 3.6 0 0 0 0 7.2zM5 20c.6-3.7 3.4-5.8 7-5.8s6.4 2.1 7 5.8',
  agent: 'M8.6 9h6.8a2.6 2.6 0 0 1 2.6 2.6V16a2.6 2.6 0 0 1-2.6 2.6H8.6A2.6 2.6 0 0 1 6 16v-4.4A2.6 2.6 0 0 1 8.6 9zM12 9V6M9.7 13v1.4M14.3 13v1.4M3.5 12.6v2.6M20.5 12.6v2.6',
  kako: 'M7 7.5a2 2 0 1 0 0-.01M17 7.5a2 2 0 1 0 0-.01M12 18a2 2 0 1 0 0-.01M8.6 7.5h6.8M8 9.2l3 5.2M16 9.2l-3 5.2',
  traz: 'M11 17.5a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4 4',
  mesec: 'M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z',
  sunce: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M5.5 18.5l1.4-1.4M17.1 6.9l1.4-1.4',
  zvono: 'M6.5 9.5a5.5 5.5 0 0 1 11 0c0 5.5 2 6.5 2 6.5h-15s2-1 2-6.5M10.2 19a2 2 0 0 0 3.6 0',
  ok: 'M5.5 12.5l4.2 4.2L18.5 8',
  x: 'M6.5 6.5l11 11M17.5 6.5l-11 11',
  desno: 'M5 12h13M13 6.5l5.5 5.5-5.5 5.5',
  levo: 'M14.5 6l-6 6 6 6',
  des: 'M9.5 6l6 6-6 6',
  dole: 'M7 10l5 5 5-5',
  plus: 'M12 5.5v13M5.5 12h13',
  posalji: 'M4.5 12 19.5 5l-4.5 14.5-3.5-6zM11.5 13.5l8-8.5',
  zad: 'M7 4.5h10v15H7zM10 9h4M10 12.5h4',
  mejl: 'M4 6.5h16v11H4zM4.5 7l7.5 6 7.5-6',
  novi: 'M12 4.5v4M12 15.5v4M4.5 12h4M15.5 12h4M7 7l2.2 2.2M14.8 14.8 17 17M7 17l2.2-2.2M14.8 9.2 17 7',
  cv: 'M7 4h7l4 4v12H7zM14 4v4.5h4M10 13h5M10 16h5',
  oko: 'M3 12s3.3-6 9-6 9 6 9 6-3.3 6-9 6-9-6-9-6zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  jezik: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM4 12h16M12 4c2.6 2.2 3.8 5 3.8 8s-1.2 5.8-3.8 8c-2.6-2.2-3.8-5-3.8-8S9.4 6.2 12 4z',
  mreza: 'M5 5h5v5H5zM14 5h5v5h-5zM5 14h5v5H5zM14 14h5v5h-5z',
  upit: 'M9.3 9.2a2.8 2.8 0 1 1 4 2.6c-.9.4-1.3 1-1.3 2M12 17v.2',
  izlaz: 'M14 5H6v14h8M11 12h9M17 8.5l3.5 3.5-3.5 3.5',
  link: 'M9 6.5H6v11.5h11.5V15M13 5h6v6M19 5l-8.5 8.5',
  video: 'M4 7.5h11v9H4zM15 11l5-3v8l-5-3',
  mac: 'M5.5 6h13v9h-13zM3.5 18h17',
  oblak: 'M7.5 18a4 4 0 0 1-.4-8 5.2 5.2 0 0 1 10-.6A4.3 4.3 0 0 1 17 18z',
  vise: 'M6 12h.01M12 12h.01M18 12h.01',
  olovka: 'M5 19l1-4L15.5 5.5l3 3L9 18zM13.5 7.5l3 3',
  kopiraj: 'M5 15V5h10M11 9h6.5a2 2 0 0 1 2 2v6.5a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2z',
  korpa: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12',
  upload: 'M12 16V5M7.5 9.5 12 5l4.5 4.5M5 19h14',
  download: 'M12 5v11M7.5 11.5 12 16l4.5-4.5M5 19h14',
  mikrofon: 'M12 14.5a3 3 0 0 0 3-3v-4a3 3 0 0 0-6 0v4a3 3 0 0 0 3 3zM6.5 11.5a5.5 5.5 0 0 0 11 0M12 17v3',
  upozorenje: 'M12 4.5 21 19.5H3zM12 10v4.5M12 17v.1',
  sat: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 8v4.5l3 1.5',
  srce: 'M12 19s-7-4.3-7-9.4A3.8 3.8 0 0 1 12 7.6a3.8 3.8 0 0 1 7 2C19 14.7 12 19 12 19z',
  stit: 'M12 4l7 2.5v5c0 4.5-3 7-7 8.5-4-1.5-7-4-7-8.5v-5z',
  kalk: 'M6.5 4h11v16h-11zM9.5 8h5M9.5 12h.01M12 12h.01M14.5 12h.01M9.5 15.5h.01M12 15.5h.01M14.5 15.5h.01',
  graf: 'M5 19V11M10 19V5M15 19v-6M20 19H4',
  ljudi: 'M9 11.5a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4zM3 19c.6-3.3 3-5.2 6-5.2s5.4 1.9 6 5.2M15.5 5.4a3.2 3.2 0 0 1 0 6M17.5 14.3c1.8.7 3 2.3 3.5 4.7',
  globus: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM4 12h16M12 4c2.6 2.2 3.8 5 3.8 8s-1.2 5.8-3.8 8c-2.6-2.2-3.8-5-3.8-8S9.4 6.2 12 4z',
  test: 'M7 5h10v15H7zM10 3.5h4V6h-4zM9.5 13l1.8 1.8 3.5-3.5',
  paket: 'M4.5 8 12 4l7.5 4v8L12 20l-7.5-4zM4.5 8 12 12l7.5-4M12 12v8',
  meta: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  knjiga: 'M5 5h5.5a1.5 1.5 0 0 1 1.5 1.5V19a2 2 0 0 0-2-1.5H5zM19 5h-5.5A1.5 1.5 0 0 0 12 6.5V19a2 2 0 0 1 2-1.5h5z',
  novac: 'M4 7h16v10H4zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM7 10v.01M17 14v.01',
  filter: 'M5 7h14M8 12h8M10.5 17h3',
  izmeni: 'M4.5 17l.9-3.6L13 5.8l2.7 2.7L8.1 16.1zM5 20.3h13',
  otvori: 'M9 6.5H6V18h11.5v-3M13 5h6v6M19 5l-8.5 8.5',
  obrisi: 'M7 9l.9 10.5h8.2L17 9M10.3 12v4.5M13.7 12v4.5M5 7h14M10 7V5h4v2',
  pehar: 'M8 5h8v5a4 4 0 0 1-8 0zM8 6.5H5c0 3 1.2 4.4 3.3 4.8M16 6.5h3c0 3-1.2 4.4-3.3 4.8M12 14v3.2M9 19.5h6',
  napred: 'M6.5 17.5l5.5-5.5 5.5 5.5M6.5 11.5 12 6l5.5 5.5',
  istorija: 'M5 12a7 7 0 1 0 2.2-5.1M5 5v3.5h3.5M12 8.5V12l2.5 1.5',
} as const;
export type IconName = keyof typeof P;

export const iconSvg = (n: IconName, w = 1.7) =>
  `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n]}"/></svg>`;
export const Icon = ({ n, w }: { n: IconName; w?: number }) => raw(iconSvg(n, w));

/** Male boje (25.12.): samo veličine tačke, svaka sa jednim značenjem. wait = čeka tebe, warn = pazi, good = dobra vest. */
export type Tone = 'wait' | 'warn' | 'good';
export const TONE_CLASS: Record<Tone, string> = { wait: 'reddot', warn: 'reddot dw', good: 'reddot dg' };
export const ToneDot = ({ t, puls }: { t: Tone; puls?: boolean }) => <span class={`${TONE_CLASS[t]}${puls ? ' puls' : ''}`}></span>;

/** Ikonice koje se na strani ponavljaju mnogo puta: crtež stoji jednom, a na mestu upotrebe je samo pozivanje na njega. */
export const IconSprite = ({ names }: { names: readonly IconName[] }) => raw(`<svg width="0" height="0" style="position:absolute" aria-hidden="true">${names.map((n) => `<symbol id="i-${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${P[n]}"/></symbol>`).join('')}</svg>`);
export const IconUse = ({ n }: { n: IconName }) => raw(`<svg aria-hidden="true"><use href="#i-${n}"/></svg>`);

/** Ikonice koje umeju da se pomere (pokret je u public/mikro.js, pod istim nazivom). */
export type MovingIcon = 'posalji' | 'download' | 'izmeni' | 'kopiraj' | 'obrisi' | 'otvori' | 'izlaz' | 'zvono' | 'agent';
/** Dugme sa ovom ikonicom: na prelaz ili dodir pomeri se jednom. */
export const Mi = ({ n }: { n: MovingIcon }) => <span class="mi" data-mi={n}>{raw(iconSvg(n))}</span>;

/** Krug koji se puni kroz faze: prazan = za pregled, pun = ponuda, precrtan = odbijeno. */
const FILL: Record<JobStatus, string> = {
  review: '',
  ready: '<path d="M8 8V3.6A4.4 4.4 0 0 1 12.4 8z" fill="currentColor"/>',
  applied: '<path d="M8 3.6a4.4 4.4 0 0 1 0 8.8z" fill="currentColor"/>',
  interview: '<path d="M8 8H3.6A4.4 4.4 0 1 0 8 3.6z" fill="currentColor"/>',
  offer: '<circle cx="8" cy="8" r="4.4" fill="currentColor"/>',
  rejected: '<path d="M4 12l8-8" stroke="currentColor" stroke-width="1.6"/>',
};
export const stageSvg = (s: JobStatus) => `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.7" fill="none" stroke="currentColor" stroke-width="1.6"/>${FILL[s]}</svg>`;
export const StageMark = ({ s }: { s: JobStatus }) => <span class="smk">{raw(stageSvg(s))}</span>;

/** Ocena kao prsten: 9 od 10 = devet desetina kruga. */
export function FitRing({ fit, big }: { fit: number | null; big?: boolean }) {
  if (fit == null) return null;
  const c = 2 * Math.PI * 14;
  return (
    <span class={`fitr${big ? ' big' : ''}`} role="img" aria-label={`Ocena ${fit} od 10`}>
      {raw(`<svg viewBox="0 0 34 34" aria-hidden="true"><circle cx="17" cy="17" r="14" fill="none" stroke="var(--ring-0,var(--t1))" stroke-width="3"/><circle cx="17" cy="17" r="14" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-dasharray="${((c * fit) / 10).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 17 17)"/></svg>`)}
      <span aria-hidden="true">{fit}</span>
    </span>
  );
}
