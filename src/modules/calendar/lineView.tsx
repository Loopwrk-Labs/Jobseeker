// Kalendar, „Linija“ (25.12.2026): dve nedelje, jedan red po aktivnoj prijavi.
// Traka ide od slanja do sledećeg koraka. Šrafirana = podsetnik kasni, crvena tačka = čeka tebe,
// tamna pilula = zakazan razgovor. Ko nema pilulu, za njega se samo čeka odgovor.
import type { JobRow } from '../../types';
import { Icon, ToneDot, type Tone } from '../../views/icon';
import { cardNext } from '../jobs/card';
import type { InterviewRow } from './service';

const TZ = 'Europe/Belgrade';
const DAY = 86400e3;
const SPAN = 14;
const SHOWN = 10;
export const MONTHS = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];
const MONTHS_G = ['januara', 'februara', 'marta', 'aprila', 'maja', 'juna', 'jula', 'avgusta', 'septembra', 'oktobra', 'novembra', 'decembra'];
export const WD = ['pon', 'uto', 'sre', 'čet', 'pet', 'sub', 'ned'];

const ms = (day: string) => Date.parse(day + 'T00:00:00Z');
export const plusDays = (day: string, n: number) => new Date(ms(day) + n * DAY).toISOString().slice(0, 10);
export const mondayOf = (day: string) => plusDays(day, -((new Date(ms(day)).getUTCDay() + 6) % 7));
const saidDay = (day: string) => `${Number(day.slice(8))}. ${MONTHS_G[Number(day.slice(5, 7)) - 1]}`;
const short = (day: string) => `${Number(day.slice(8))}. ${Number(day.slice(5, 7))}.`;
const days = (n: number) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'dan' : 'dana'}`;
/** Dan i deo dana po Beogradu, npr. „2026-12-26“ i 0,54 za 13:00. */
function local(iso: string): [day: string, frac: number, time: string] {
  const p: Record<string, string> = {};
  for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso))) p[x.type] = x.value;
  return [`${p.year}-${p.month}-${p.day}`, (Number(p.hour) * 60 + Number(p.minute)) / 1440, `${Number(p.hour)}:${p.minute}`];
}

export type LineJob = JobRow;
interface Pill { x: number; text: string; dark?: boolean; tone?: Tone; own?: boolean }
interface Row { j: LineJob; a: number; b: number; late: boolean; text: string; pill?: Pill; rank: number; key: number }

function toRow(j: LineJob, from: string, now: number, today: string, iv: InterviewRow | undefined, mailWaits: boolean): Row | null {
  const sent = (j.applied_at ?? j.found_at ?? '').slice(0, 10);
  if (!sent) return null;
  const at = (day: string) => (ms(day) - ms(from)) / DAY;
  const a = at(sent) + 0.5;
  const waited = Math.max(0, Math.round((ms(today) - ms(sent)) / DAY));
  const n = cardNext(j, { pkg: false, mail: mailWaits ? { n: 1, waiting: true } : undefined, ivAt: iv?.starts_at });
  let pill: Pill | undefined, rank = 3, key = -a, late = false;
  if (iv) {
    const [d, f, time] = local(iv.starts_at), x = at(d) + f;
    pill = { x, dark: true, tone: 'good', own: !!iv.title, text: `${x > SPAN ? `${short(d)} u ` : ''}${time}${iv.title ? `, ${iv.title}` : ''}` };
    rank = 0; key = x;
  } else if (n?.waits && !(j.todo && j.todo_due && j.todo_due > today)) {
    late = j.status === 'applied' && !j.todo && !!j.follow_up_on && j.follow_up_on < today && !mailWaits;
    pill = { x: now, tone: j.status === 'offer' ? 'good' : 'wait', text: late ? 'Podsetnik kasni' : n.text, own: !late && n.own };
    rank = 1; key = late ? at(j.follow_up_on!) : j.status === 'offer' ? -99 : -50;
  } else if (j.todo && j.todo_due) {
    pill = { x: at(j.todo_due) + 0.6, tone: ms(j.todo_due) - ms(today) <= 2 * DAY ? 'warn' : 'wait', text: j.todo, own: true };
    rank = 2; key = pill.x;
  } else if (j.follow_up_on && j.follow_up_on > today) {
    pill = { x: at(j.follow_up_on) + 0.5, text: 'Podsetnik' };
    rank = 2; key = pill.x;
  }
  const b = Math.max(a + 0.35, pill ? Math.max(pill.x, a) : now);
  if (b < 0 || a >= SPAN) return null;
  return { j, a, b, late, pill, rank, key, text: waited === 0 ? 'poslato danas' : iv || !j.applied_at || j.status === 'offer' ? `poslato ${short(sent)}` : `čekaš ${days(waited)}` };
}

export function Line({ jobs, ivs, mail, runs, today, from }: { jobs: LineJob[]; ivs: InterviewRow[]; mail: Set<number>; runs: string[]; today: string; from: string }) {
  const [, f] = local(new Date().toISOString());
  const now = (ms(today) - ms(from)) / DAY + f;
  const ivBy = new Map<number, InterviewRow>();
  for (const r of ivs) if (r.job_id && !ivBy.has(r.job_id)) ivBy.set(r.job_id, r);
  const rows = jobs.map((j) => toRow(j, from, now, today, ivBy.get(j.id), mail.has(j.id))).filter((r): r is Row => !!r).sort((x, y) => x.rank - y.rank || x.key - y.key);
  const w = (d: number) => `${((Math.min(Math.max(d, 0), SPAN) / SPAN) * 100).toFixed(2)}%`;
  const last = plusDays(from, SPAN - 1);
  const live = now >= 0 && now < SPAN;
  return (
    <section class="panel line-p" id="linija">
      <div class="ch">
        <h2>Ko ćuti, a ko te čeka</h2>
        <div class="cal-nav">
          <a href={`/calendar?od=${plusDays(from, -SPAN)}`} class="nb" aria-label="Prethodne dve nedelje"><Icon n="levo" /></a>
          <b>{saidDay(from)} do {saidDay(last)}</b>
          <a href={`/calendar?od=${plusDays(from, SPAN)}`} class="nb" aria-label="Sledeće dve nedelje"><Icon n="des" /></a>
          {!live && <a href="/calendar" class="btn btn-sm">Danas</a>}
        </div>
      </div>
      {rows.length === 0 ? (
        <p class="quiet">{jobs.length ? 'U ove dve nedelje nema aktivnih prijava.' : 'Još nema poslatih prijava. Čim pošalješ prvu, ovde vidiš koliko čekaš i šta je sledeće.'}</p>
      ) : (
        <>
          <div class="tlw" data-line={live ? (now / SPAN).toFixed(3) : undefined}>
            <div class={`gan${rows.length > SHOWN ? ' cut' : ''}`}>
              <div class="gh">
                <div></div>
                {Array.from({ length: SPAN }, (_, i) => { const d = plusDays(from, i); return <a href={`/calendar?m=${d.slice(0, 7)}&d=${d}`} class={d === today ? 'now' : i % 7 > 4 ? 'we' : undefined}><b>{Number(d.slice(8))}</b>{WD[i % 7]}</a>; })}
              </div>
              {rows.map((r) => (
                <div class="gr">
                  <a href={`/jobs/${r.j.id}`} class="who" data-panel=".job-page" data-panel-wide data-panel-title={`${r.j.company} · ${r.j.title}`}><b data-pii>{r.j.company}</b><span>{r.j.title}</span></a>
                  <div class="trk">
                    <span class={`w${r.a >= 0 ? ' st' : ''}${r.late ? ' late' : ''}`} style={`left:${w(r.a)};width:calc(${w(r.b)} - ${w(r.a)})`}>{Math.min(r.b, SPAN) - Math.max(r.a, 0) > 1.7 && <em>{r.text}</em>}</span>
                    {r.pill && r.pill.x > -0.2 && (
                      <a href={`/jobs/${r.j.id}`} data-panel=".job-page" data-panel-wide data-panel-title={`${r.j.company} · ${r.j.title}`} class={`p${r.pill.dark ? ' k' : ''}`} style={r.pill.x > SPAN - 2.4 ? `right:calc(100% - ${w(r.pill.x + 0.3)})` : `left:calc(${w(r.pill.x)} - 14px)`}>
                        {r.pill.tone && <ToneDot t={r.pill.tone} />}<span data-pii={r.pill.own || undefined}>{r.pill.text}</span>
                      </a>
                    )}
                  </div>
                </div>
              ))}
              {runs.length > 0 && (
                <div class="gr gr-a">
                  <a href="/agent/log" class="who"><b>Agent</b><span>dani kad je radio</span></a>
                  <div class="trk">{runs.map((d) => { const x = (ms(d) - ms(from)) / DAY + 0.5; return x > 0 && x < SPAN ? <span class="rund" style={`left:${w(x)}`} data-tip={saidDay(d)}></span> : null; })}</div>
                </div>
              )}
              {live && <div class="nowl" style={`--now:${(now / SPAN).toFixed(4)}`} aria-hidden="true"></div>}
            </div>
          </div>
          {rows.length > SHOWN && <button type="button" class="col-more" data-line-more>Prikaži još {rows.length - SHOWN}</button>}
        </>
      )}
    </section>
  );
}
