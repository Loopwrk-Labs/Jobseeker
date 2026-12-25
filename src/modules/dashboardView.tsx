// Delovi strane Danas (izgled od 25.12.2026): „prvo ovo“, dva kruga za nedelju, tok prijava, red zadatka i raspored.
import { raw } from 'hono/html';
import { Icon, StageMark, ToneDot, type IconName, type Tone } from '../views/icon';
import { STATUS_LABEL, type JobStatus } from '../types';

export type Kind = 'apply' | 'iv' | 'follow' | 'todo' | 'rej' | 'review';
export const KIND: Record<Kind, [label: string, icon: IconName]> = {
  apply: ['Prijava', 'posalji'], iv: ['Intervju', 'kal'], follow: ['Podsetnik', 'mejl'], todo: ['Zadatak', 'zad'], rej: ['Odbijenica', 'mejl'], review: ['Novi oglasi', 'novi'],
};
export interface Action {
  key?: string; // set when the card can be marked done from Danas
  kind: Kind;
  title: string;
  sub?: string;
  href: string;
  cta: string;
  primary?: boolean;
  /** Red dot: this one waits for the user now. */
  waits?: boolean;
  /** Small dot when it does not wait for the user: green for good news, amber for a deadline that is close. */
  tone?: Exclude<Tone, 'wait'>;
  /** The most urgent of them: its dot pulses. Set for one card only. */
  hot?: boolean;
  /** Interview start (ISO, UTC): the first card counts down to it. */
  at?: string;
  /** A number worth showing large when this card is the first one. */
  big?: [value: string, label: string];
}

const TZ = 'Europe/Belgrade';
const H = 3600e3;
/** Job links open in the side panel, so Esc brings you straight back to Danas. */
export const peek = (href: string, title: string) => (/^\/jobs\/\d+/.test(href) ? { 'data-panel': '.content', 'data-panel-wide': '', 'data-panel-title': title } : {});

const clock = (d: Date) => new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' }).format(d);
function left(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60e3)), h = Math.floor(m / 60);
  return h < 48 ? `${h}:${String(m % 60).padStart(2, '0')}` : `${Math.floor(h / 24)} dana`;
}

/** Od sada do razgovora: crtica po pola sata (duže vreme: 48 crtica), noć je niža, ponoći su obeležene. */
function DayLine({ at }: { at: string }) {
  const now = Date.now(), end = Date.parse(at), span = end - now;
  if (span < H) return null;
  const N = 48, hour = (t: number) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' }).format(new Date(t)));
  let ticks = '';
  for (let i = 0; i < N; i++) {
    const h = hour(now + (span * i) / (N - 1));
    ticks += `<i${i === 0 ? ' class="now"' : i === N - 1 ? ' class="end"' : h >= 22 || h < 6 ? ' class="n"' : ''}></i>`;
  }
  // Midnights between now and the interview, labelled where there is room.
  const marks: [number, string][] = [];
  for (let t = Math.ceil(now / H) * H; t < end; t += H) if (hour(t) === 0) marks.push([((t - now) / span) * 100, marks.length || span > 36 * H ? new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: TZ, weekday: 'long' }).format(new Date(t + H)) : 'ponoć']);
  return (
    <div class="dline" aria-hidden="true">
      <div class="ticks">{raw(ticks)}</div>
      <div class="tl"><span>sada</span>{marks.filter(([p]) => p > 10 && p < 88).map(([p, l]) => <span class="m" style={`left:${p.toFixed(1)}%`}>{l}</span>)}<span>{clock(new Date(end))}</span></div>
    </div>
  );
}

const Done = ({ a }: { a: Action }) => a.key ? (
  <form method="post" action="/danas/done">
    <input type="hidden" name="key" value={a.key} />
    <button type="submit" class="okb" data-tip="Označi kao završeno" aria-label={`Označi kao završeno: ${a.title}`}><Icon n="ok" /></button>
  </form>
) : null;

/** Prva stvar za danas, na tamnoj kartici. */
export function First({ a }: { a: Action }) {
  const [label, icon] = KIND[a.kind];
  const ms = a.at ? Date.parse(a.at) - Date.now() : 0;
  const big: Action['big'] = a.at ? (ms > 0 ? [left(ms), 'do razgovora'] : ['sada', 'razgovor je počeo']) : a.big;
  return (
    <section class="tus first s8" aria-label="Prvo ovo">
      <div class="first-m">
        <div class="first-t">
          <span class="tag">{a.hot ? <ToneDot t="wait" puls /> : a.tone && <ToneDot t={a.tone} />}<Icon n={icon} />{label}</span>
          <div><h2 data-pii>{a.title}</h2>{a.sub && <p data-pii>{a.sub}</p>}</div>
          <div class="first-a"><a href={a.href} class="btn" {...peek(a.href, a.title)}>{a.cta}</a><Done a={a} /></div>
        </div>
        {big && <div class="cd"><b class={big[0].length > 5 ? 'long' : undefined}>{big[0]}</b><span>{big[1]}</span></div>}
      </div>
      {a.at && <DayLine at={a.at} />}
    </section>
  );
}

export const Row = ({ a }: { a: Action }) => (
  <div class="row">
    <span class="ric"><Icon n={KIND[a.kind][1]} />{a.waits ? <ToneDot t="wait" puls={a.hot} /> : a.tone && <ToneDot t={a.tone} />}</span>
    <span class="rt"><b data-pii>{a.title}</b>{a.sub && <span data-pii>{a.sub}</span>}</span>
    <a href={a.href} class={`btn btn-sm${a.primary ? ' btn-go' : ''}`} aria-label={`${a.cta}: ${a.title}`} {...peek(a.href, a.title)}><span class="lb">{a.cta}</span><span class="ar"><Icon n="desno" /></span></a>
    <Done a={a} />
  </div>
);

/** Dva spojena kruga kao „oo“ u logotipu: levi su tvoje prijave, desni dani u kojima je agent radio. */
export function Loop({ sent, goal, days, workdays }: { sent: number; goal: number; days: number; workdays: number }) {
  const R = 66, pt = (cx: number, a: number) => `${(cx + R * Math.cos((a * Math.PI) / 180)).toFixed(2)} ${(88 + R * Math.sin((a * Math.PI) / 180)).toFixed(2)}`;
  const arc = (cx: number, a0: number, a1: number, c: string, w = 17, cap = false, draw = '') => `<path${draw} d="M${pt(cx, a0)}A${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${pt(cx, a1)}" fill="none" stroke="${c}" stroke-width="${w}"${cap ? ' stroke-linecap="round"' : ''}/>`;
  const ring = (cx: number, c: string, w = 17) => `<circle cx="${cx}" cy="88" r="${R}" fill="none" stroke="${c}" stroke-width="${w}"/>`;
  // Pri otvaranju se krug iscrta od vrha (lpd, style.css); deo preko drugog kruga kreće kad glavni luk stigne do njega.
  const T = 0.9, lpd = (from: number, share: number) => ` pathLength="1" class="lpd" style="--md:${(T * share).toFixed(2)}s;--ml:${(T * from).toFixed(2)}s"`;
  const part = (cx: number, f: number, c: string) => (f <= 0 ? '' : arc(cx, -90, -90 + 359.9 * Math.min(1, f), c, 17, true, lpd(0, 1)));
  const f = goal ? Math.min(1, sent / goal) : sent ? 1 : 0, g = Math.min(1, days / workdays), end = -90 + 360 * f;
  const text = (x: number, t: string) => `<text x="${x}" y="99" text-anchor="middle" font-size="${t.length > 4 ? 26 : 31}">${t}</text>`;
  return raw(
    `<svg viewBox="0 0 320 176" role="img" aria-label="Ove nedelje: ${sent}${goal ? ` od ${goal}` : ''} prijava, agent je radio ${days} od ${workdays} radnih dana">` +
      ring(112, 'var(--t1)') + part(112, f, 'var(--ink)') +
      ring(208, 'var(--surface)', 27) + ring(208, 'var(--t1)') + part(208, g, 'var(--t2)') +
      // The left ring passes over the right one at the lower crossing, so the two are linked.
      arc(112, 18, 68, 'var(--surface)', 27) + (end < 70 ? arc(112, Math.max(15, end - 1), 70, 'var(--t1)') : '') + (end > 16 ? arc(112, 15, Math.min(70, end), 'var(--ink)', 17, false, lpd(105 / (360 * f), (Math.min(70, end) - 15) / (360 * f))) : '') +
      text(93, goal ? `${sent}/${goal}` : String(sent)) + text(227, `${days}/${workdays}`) + '</svg>',
  );
}

const TOK: [JobStatus, string, number][] = [['review', 'b1', 150], ['ready', 'b2', 178], ['applied', 'b3', 130], ['interview', 'b4', 124], ['offer', 'b5', 112]];
/** Tok prijava: dužina prati koren broja, da se i mali brojevi vide. */
export function Flow({ counts }: { counts: Partial<Record<JobStatus, number>> }) {
  const w = (n: number) => Math.max(1, Math.sqrt(n));
  const max = Math.max(...TOK.map(([s]) => w(counts[s] ?? 0)));
  return (
    <div class="tokr">
      {TOK.map(([s, b, mw]) => {
        const n = counts[s] ?? 0;
        return (
          <a href={`/jobs?status=${s}`} class={`tk${n ? '' : ' zero'}`} style={`flex-grow:${w(n).toFixed(2)};min-width:${mw}px;--p:${Math.max(12, (w(n) / max) * 100).toFixed(0)}%`}>
            <b>{n}</b><span class="nm"><StageMark s={s} />{STATUS_LABEL[s]}</span><span class={`bar ${b}`}></span>
          </a>
        );
      })}
    </div>
  );
}

export interface Ahead { day: string; items: { text: string; href: string; strong?: boolean }[] }
export const Agenda = ({ days }: { days: Ahead[] }) => (
  <div class="agd">
    {days.map((d) => {
      const t = new Date(d.day + 'T12:00:00Z');
      return (
        <div class="day">
          <div><b>{t.getUTCDate()}</b><span>{new Intl.DateTimeFormat('sr-Latn-RS', { timeZone: 'UTC', weekday: 'long' }).format(t)}</span></div>
          <div class="evs">{d.items.map((i) => <a href={i.href} class={`ev${i.strong ? ' k' : ''}`} data-pii {...peek(i.href, i.text)}>{i.text}</a>)}</div>
        </div>
      );
    })}
  </div>
);
