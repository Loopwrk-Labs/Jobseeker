// Izveštaj o rupama na strani oglasa (ATS faza 3).
import { Icon, type IconName } from '../../views/icon';
import type { GapReport, JobAnalysis, ReqState, KoState } from '../../lib/gaps';
import { gapTone } from '../../lib/gaps';

/** Znak je kvadratić kao u traci iznad: pun = u CV-u, šrafiran = samo u profilu, prazan = nemaš. */
const STATE: Record<ReqState, [string, string]> = {
  cv: ['ink', 'piše u CV-u'],
  profile: ['hatch', 'imaš u profilu, ali ne piše u CV-u'],
  none: ['hollow', 'nemaš (ili ne piše nigde)'],
};
const KO: Record<KoState, [IconName, string]> = { ok: ['ok', 'prolaziš'], risk: ['upozorenje', 'rizik'], unknown: ['upit', 'proveri'] };

export function GapChip({ r, href }: { r: GapReport; href: string }) {
  return (
    <a href={href} class={`chip-s gap-chip gap-${gapTone(r.mustHave, r.mustTotal)}`} data-tip={`Obavezni zahtevi iz oglasa koje pokriva tvoj CV: ${r.mustHave} od ${r.mustTotal}.${r.inProfile ? ` Još ${r.inProfile} imaš u profilu, ali ne piše u CV-u.` : ''}${r.koState === 'risk' ? ' Neki knockout uslov možda ne prolazi.' : ''}`}>
      Obavezno {r.mustHave} od {r.mustTotal}{r.koState === 'risk' && <span class="gap-ko"><Icon n="upozorenje" /></span>}
    </a>
  );
}

/** Jedan red za Spremno/Za pregled hero listu. */
export function gapLine(r: GapReport): { tone: 'good' | 'warn' | 'bad'; t: string; d: string } {
  const missing = r.must.filter((m) => m.state !== 'cv').map((m) => m.req.text);
  const ko = r.knockout.filter((k) => k.state === 'risk').map((k) => k.label);
  return {
    tone: r.koState === 'risk' ? 'bad' : gapTone(r.mustHave, r.mustTotal),
    t: `Obavezno ${r.mustHave} od ${r.mustTotal}${ko.length ? `, možda ne prolazi: ${ko.join(', ')}` : ''}`,
    d: missing.length ? `Fali u CV-u: ${missing.slice(0, 3).join('; ')}${missing.length > 3 ? '…' : ''}` : 'Svi obavezni zahtevi su u CV-u',
  };
}

/** Traka pokrivenosti: jedno polje po obaveznom zahtevu. */
export const Coverage = ({ r }: { r: GapReport }) => (
  <div class="cov" aria-hidden="true">{[...r.must].sort((x, y) => ORDER[x.state] - ORDER[y.state]).map((m) => <i class={`sw ${STATE[m.state][0]}`}></i>)}</div>
);
const ORDER: Record<ReqState, number> = { cv: 0, profile: 1, none: 2 };

export function GapPanel({ r, a, source }: { r: GapReport; a: JobAnalysis; source: string }) {
  const Row = ({ m }: { m: GapReport['must'][number] }) => (
    <li class={`gap-r gap-${m.state}`}>
      <span class="gap-i" title={STATE[m.state][1]}><i class={`sw ${STATE[m.state][0]}`}></i></span>
      <span class="gap-t"><b>{m.req.text}</b>{m.req.quote && <span class="gap-q">„{m.req.quote}“</span>}</span>
      <span class="gap-s">{STATE[m.state][1]}</span>
    </li>
  );
  return (
    <div class="panel gap-panel" id="ats">
      <div class="panel-head">
        <h3>Rupe u odnosu na oglas</h3>
        <span class="faint mono" style="font-size:.9rem">{source === 'agent' ? 'Analizu je uradio agent' : 'Analiza'}{a.title ? `: ${a.title}` : ''}{a.level ? `, ${a.level}` : ''}</span>
      </div>
      <div class="gap-sum"><b>{r.mustHave} od {r.mustTotal}</b><span>obaveznih zahteva piše u CV-u</span></div>
      <Coverage r={r} />
      <div class="gap-notes">
        {r.inProfile > 0 && <p>Još <b>{r.inProfile}</b> imaš u profilu, ali ne piše u CV-u. To je najlakše dodati.</p>}
        {r.koState === 'risk' && <p><Icon n="upozorenje" />Neki uslov koji automatski odbija prijavu možda ne prolazi (vidi ispod).</p>}
        {r.fresh && <p><Icon n="novi" />Svež oglas: prijave u prva 3 dana imaju najbolje šanse.</p>}
        {r.mustHave === r.mustTotal && r.koState !== 'risk' && <p><Icon n="ok" />Pokrivaš sve obavezne zahteve.</p>}
      </div>
      <div class="gap-h">Obavezno</div>
      <ul class="gap-list">{r.must.map((m) => <Row m={m} />)}</ul>
      {r.nice.length > 0 && (
        <>
          <div class="gap-h">Poželjno</div>
          <ul class="gap-list nice">{r.nice.map((m) => <Row m={m} />)}</ul>
        </>
      )}
      {r.knockout.length > 0 && (
        <>
          <div class="gap-h">Uslovi koji odbijaju prijavu <a href="/profile#uslovi" class="faint" style="font-weight:400;font-size:.9rem">tvoji uslovi</a></div>
          <ul class="gap-list ko">
            {r.knockout.map((k) => (
              <li class={`gap-r ko-${k.state}`}>
                <span class="gap-i" title={KO[k.state][1]}><Icon n={KO[k.state][0]} /></span>
                <span class="gap-t"><b>{k.label}:</b> {k.need}{k.note && <span class="gap-q">{k.note}</span>}</span>
                <span class="gap-s">{k.have ? <>ti: {k.have}</> : <a href="/profile#uslovi">upiši u profil</a>}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div class="faint" style="font-size:.9rem;margin-top:10px">Dodaj u CV samo ono što stvarno radiš. ATS sistemi danas rangiraju po smislu i naslovu uloge, a ne samo po rečima, pa je bitnije da su obavezni zahtevi jasno vidljivi nego da je procenat visok.</div>
    </div>
  );
}
