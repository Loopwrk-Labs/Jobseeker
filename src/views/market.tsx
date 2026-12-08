/** "Šta tržište traži" panel — shared by CV i materijali (CV tab) and /ml. Read-only: suggestions, never auto-edits. */
import type { KwRow } from '../lib/market';
import { suggestions } from '../lib/market';

const STATE: Record<string, [string, string]> = {
  tools: ['samo u Tools', 'Imaš ga, ali stoji samo u listi alata. Pomeri ga u Key competencies ili ga pomeni u rezultatu.'],
  body: ['zakopano u iskustvu', 'Pominješ ga u iskustvu, ali ne u vrhu CV-a koji ATS i recruiter prvi čitaju.'],
  missing: ['nema u CV-u', ''],
};

export function MarketPanel({ rows, ads, cvName, added, compact }: { rows: KwRow[]; ads: number; cvName: string | null; added: { item: string; n: number }[]; compact?: boolean }) {
  if (ads < 5) return <div class="mk-panel"><div class="mt-sec-h"><h2>Šta tržište traži</h2></div><p class="faint">Treba bar 5 oglasa sa ATS ključnim rečima da bi ovo imalo smisla. Sada ih ima {ads}.</p></div>;
  const sug = suggestions(rows, ads);
  const have = sug.filter((r) => r.state !== 'missing' || r.inProfile);
  const dontKnow = sug.filter((r) => r.state === 'missing' && !r.inProfile);
  const top = rows.slice(0, compact ? 12 : 24);
  const max = top[0]?.n || 1;
  return (
    <div class="mk-panel">
      <div class="mt-sec-h"><h2>Šta tržište traži</h2><span class="faint">iz poslednjih {ads} oglasa · poređeno sa „{cvName ?? 'glavni CV'}“</span></div>
      {have.length ? (
        <div class="mk-sug">
          <div class="mk-k">Imaš, ali se slabo vidi u CV-u</div>
          {have.map((r) => (
            <div class="mk-row">
              <b>{r.kw}</b>
              <span class="mk-n" data-tip={`Traži ga ${r.n} od ${ads} oglasa`}>{Math.round(r.share * 100)}% oglasa</span>
              <span class={`mk-st ${r.state}`}>{r.state === 'missing' ? 'samo u profilu/pričama' : STATE[r.state][0]}</span>
              <span class="mk-why faint">{r.state === 'missing' ? 'Pominješ ga u profilu ili STAR pričama, a nema ga u CV-u. Ako je tačno, dodaj ga u Key competencies.' : STATE[r.state][1]}</span>
            </div>
          ))}
        </div>
      ) : <p class="faint">Sve što se često traži, a imaš, već je u vrhu CV-a. 👌</p>}
      {dontKnow.length > 0 && (
        <div class="mk-sug mk-unk">
          <div class="mk-k">Često se traži, a nigde ga nemaš zapisanog</div>
          <p class="faint" style="margin:0 0 6px">Ne dodaji u CV ako ga stvarno ne radiš. Ako ga radiš, prvo ga dodaj u <a href="/profile">Profil</a>, pa će agent smeti da ga koristi.</p>
          <div class="mk-chips">{dontKnow.map((r) => <span class="mk-chip" data-tip={`${r.n} od ${ads} oglasa`}>{r.kw} <i>{Math.round(r.share * 100)}%</i></span>)}</div>
        </div>
      )}
      {added.length > 0 && (
        <div class="mk-sug">
          <div class="mk-k">Agent ovo stalno dodaje u prilagođene CV-eve</div>
          <p class="faint" style="margin:0 0 6px">Stavke iz „Key competencies“ koje se ponavljaju u prilagođenim CV-evima, a nema ih u glavnom. Kandidati za glavni CV.</p>
          <div class="mk-chips">{added.map((a) => <span class="mk-chip">{a.item} <i>×{a.n}</i></span>)}</div>
        </div>
      )}
      <details class="mk-all">
        <summary>Sve najtraženije reči ({top.length})</summary>
        <div class="mk-bars">
          {top.map((r) => (
            <div class="mk-bar">
              <span class="mk-bl">{r.kw}</span>
              <span class="mk-bt"><span class={`mk-bf ${r.state}`} style={`width:${Math.max(4, Math.round((r.n / max) * 100))}%`}></span></span>
              <span class="mk-bn">{r.n}</span>
            </div>
          ))}
        </div>
        <div class="mk-leg faint"><span class="mk-bf prominent"></span> u vrhu CV-a <span class="mk-bf tools"></span> samo Tools <span class="mk-bf body"></span> u iskustvu <span class="mk-bf missing"></span> nema</div>
      </details>
    </div>
  );
}
