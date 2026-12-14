// Izveštaj o rupama na strani oglasa (ATS faza 3).
import type { GapReport, JobAnalysis, ReqState, KoState } from '../../lib/gaps';
import { gapTone } from '../../lib/gaps';

export const STATE: Record<ReqState, [string, string]> = {
  cv: ['✅', 'piše u CV-u'],
  profile: ['🟡', 'imaš u profilu, ali ne piše u CV-u'],
  none: ['❌', 'nemaš (ili ne piše nigde)'],
};
export const KO: Record<KoState, [string, string]> = { ok: ['✅', 'prolaziš'], risk: ['⚠️', 'rizik'], unknown: ['❔', 'proveri'] };

export function GapChip({ r, href }: { r: GapReport; href: string }) {
  return (
    <a href={href} class={`chip-s gap-chip gap-${gapTone(r.mustHave, r.mustTotal)}`} data-tip={`Obavezni zahtevi iz oglasa koje pokriva tvoj CV: ${r.mustHave} od ${r.mustTotal}.${r.inProfile ? ` Još ${r.inProfile} imaš u profilu, ali ne piše u CV-u.` : ''}${r.koState === 'risk' ? ' Neki knockout uslov možda ne prolazi.' : ''}`}>
      🎯 Obavezno {r.mustHave}/{r.mustTotal}{r.koState === 'risk' && <span class="gap-ko"> ⚠️</span>}
    </a>
  );
}

/** Jedan red za Spremno/Za pregled hero listu. */
export function gapLine(r: GapReport): { tone: 'good' | 'warn' | 'bad'; t: string; d: string } {
  const missing = r.must.filter((m) => m.state !== 'cv').map((m) => m.req.text);
  const ko = r.knockout.filter((k) => k.state === 'risk').map((k) => k.label);
  return {
    tone: r.koState === 'risk' ? 'bad' : gapTone(r.mustHave, r.mustTotal),
    t: `Obavezno ${r.mustHave}/${r.mustTotal}${ko.length ? ` · ⚠️ ${ko.join(', ')}` : ''}`,
    d: missing.length ? `Fali u CV-u: ${missing.slice(0, 3).join('; ')}${missing.length > 3 ? '…' : ''}` : 'Svi obavezni zahtevi su u CV-u',
  };
}

export function GapPanel({ r, a, source }: { r: GapReport; a: JobAnalysis; source: string }) {
  const Row = ({ m }: { m: GapReport['must'][number] }) => (
    <li class={`gap-r gap-${m.state}`}>
      <span class="gap-i" title={STATE[m.state][1]}>{STATE[m.state][0]}</span>
      <span class="gap-t"><b>{m.req.text}</b>{m.req.quote && <span class="gap-q">„{m.req.quote}“</span>}</span>
      <span class="gap-s">{STATE[m.state][1]}</span>
    </li>
  );
  return (
    <div class="panel gap-panel" id="ats">
      <div class="panel-head">
        <h3>Rupe u odnosu na oglas</h3>
        <span class="faint mono" style="font-size:.68rem">{source === 'agent' ? 'analiza: agent' : 'analiza'}{a.title ? ` · ${a.title}` : ''}{a.level ? ` · ${a.level}` : ''}</span>
      </div>
      <div class="gap-sum">
        <div class={`gap-score gap-${gapTone(r.mustHave, r.mustTotal)}`}><b>{r.mustHave}/{r.mustTotal}</b><span>obaveznih u CV-u</span></div>
        <div class="gap-sum-t">
          {r.inProfile > 0 && <div>🟡 Još <b>{r.inProfile}</b> imaš u profilu, ali ne piše u CV-u: to je najlakše dodati.</div>}
          {r.koState === 'risk' && <div>⚠️ Neki knockout uslov možda ne prolazi (vidi ispod).</div>}
          {r.fresh && <div>🆕 Svež oglas: prijave u prva 3 dana imaju najbolje šanse.</div>}
          {r.mustHave === r.mustTotal && r.koState !== 'risk' && <div>✅ Pokrivaš sve obavezne zahteve.</div>}
        </div>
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
          <div class="gap-h">Knockout uslovi <a href="/profile#uslovi" class="faint" style="font-weight:400;font-size:.78rem">tvoji uslovi →</a></div>
          <ul class="gap-list ko">
            {r.knockout.map((k) => (
              <li class={`gap-r ko-${k.state}`}>
                <span class="gap-i" title={KO[k.state][1]}>{KO[k.state][0]}</span>
                <span class="gap-t"><b>{k.label}:</b> {k.need}{k.note && <span class="gap-q">{k.note}</span>}</span>
                <span class="gap-s">{k.have ? <>ti: {k.have}</> : <a href="/profile#uslovi">upiši u profil</a>}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div class="faint" style="font-size:.8rem;margin-top:10px">Dodaj u CV samo ono što stvarno radiš. ATS sistemi danas rangiraju po smislu i naslovu uloge, a ne samo po rečima, pa je bitnije da su obavezni zahtevi jasno vidljivi nego da je procenat visok.</div>
    </div>
  );
}
