import type { FxRates } from '../fx/service';

export interface CalcOffer {
  min: number;
  max: number;
  currency: string; // EUR | USD | GBP | RSD
  period: string; // month | year | hour
  kind: string; // gross | net | invoice
  label: string; // human text, e.g. "$3.500–4.000 / mes. bruto"
  estimate?: boolean; // market estimate, not a posted salary
  target?: number | null; // suggested ask, same currency/period as min/max
}

/** Prefill for the big calculator (from a job page link: /calculator?a=&c=&p=&k=&m=). */
export interface CalcInit {
  amount?: number;
  currency?: string;
  period?: string;
  kind?: string;
  mode?: CalcMode;
  label?: string;
}

/** A job with a salary, offered in "Uporedi ponude". */
export interface CalcJobOption {
  label: string;
  amount: number;
  currency: string;
  period: string;
  kind: string; // gross1 | net | invoice
}

function fmtRateDate(d: string | null): string {
  if (!d) return '';
  const [y, m, dd] = d.split('-');
  return `${dd}.${m}.${y}.`;
}

/**
 * The salary calculator. Used standalone on /calculator and on every job page.
 * All math runs in the browser (public/calculator.js); the server only hands over
 * today's NBS rates and, on a job page, the salary from the posting.
 *
 * Layout: one line to describe the offer, one big answer, the same company cost
 * compared across all five forms (cards), and everything else folded away.
 */
export type CalcMode = 'emp' | 'contr' | 'pausal' | 'knjige' | 'doo' | 'frilenser';
const CHANNEL_OPTS: [string, string][] = [
  ['bank', 'Direktno na banku (SWIFT)'],
  ['wise', 'Wise'],
  ['payoneer', 'Payoneer → banka'],
  ['payoneerAtm', 'Payoneer kartica / bankomat'],
  ['paypal', 'PayPal'],
];
export const KIND_OPTS: [string, string][] = [
  ['gross1', 'bruto plata'],
  ['net', 'neto, na ruke'],
  ['gross2', 'ukupan trošak firme'],
  ['invoice', 'faktura (ugovor, contractor)'],
];

function Num({ id, label, tip }: { id: string; label: string; tip?: string }) {
  return (
    <div class="field">
      <label for={id}>{label}{tip && <span class="calc-i" data-tip={tip}>i</span>}</label>
      <input id={id} inputmode="decimal" />
    </div>
  );
}

export function CalcPanel({ fx, offer, mode: modeIn = 'emp', compact = false, init }: { fx: FxRates; offer?: CalcOffer | null; mode?: CalcMode; compact?: boolean; init?: CalcInit }) {
  let mode = modeIn === 'contr' ? 'pausal' : (init?.mode ?? modeIn);
  if (offer?.kind === 'invoice' && mode === 'emp') mode = 'pausal';
  const contract = mode !== 'emp';
  const fxAttr = JSON.stringify({ date: fx.date, rates: fx.rates });
  const pickCur = (c?: string) => (c && ['EUR', 'USD', 'GBP', 'RSD'].includes(c) ? c : 'EUR');
  const cur = pickCur(offer?.currency ?? init?.currency);
  const p = offer?.period ?? init?.period;
  const period = p && ['month', 'year', 'hour'].includes(p) ? p : 'month';
  const kind = offer
    ? offer.kind === 'net' ? 'net' : offer.kind === 'invoice' || mode !== 'emp' ? 'invoice' : 'gross1'
    : init?.kind && KIND_OPTS.some(([k]) => k === init.kind) ? init.kind : contract ? 'invoice' : 'gross1';
  const amount = offer ? '' : init?.amount ? String(init.amount) : '3000';
  const rateLine = fx.date ? `srednji kurs NBS na dan ${fmtRateDate(fx.date)}` : 'okvirni kursevi (kurs NBS još nije povučen)';

  return (
    <div class={`calc ${compact ? 'calc-compact' : ''}`}>
      <form id="calc" onsubmit="return false" autocomplete="off" data-fx={fxAttr} data-offer={offer ? JSON.stringify(offer) : undefined} data-offer-kind={offer ? kind : undefined}>
        <input type="hidden" id="mode" value={mode} />

        {(offer || init?.label) && (
          <div class="calc-offer">
            <div class="k">{offer?.estimate ? 'Procena tržišta (oglas nema platu)' : offer ? 'Plata iz oglasa' : 'Iz oglasa'}</div>
            <div class="salary-offer big">{offer ? offer.label : init!.label}</div>
          </div>
        )}

        <div class="calc-ask">
          <span class="calc-ask-w">{offer ? 'Tvoja ponuda' : 'Ponuda'}</span>
          <input id="amount" class="calc-amt" inputmode="decimal" placeholder="npr. 3000" value={amount} aria-label="Iznos" />
          <select id="currency" aria-label="Valuta">
            {['EUR', 'USD', 'GBP', 'RSD'].map((c) => <option value={c} selected={c === cur}>{c}</option>)}
          </select>
          <select id="period" aria-label="Period">
            <option value="month" selected={period === 'month'}>mesečno</option>
            <option value="year" selected={period === 'year'}>godišnje</option>
            <option value="hour" selected={period === 'hour'}>po satu</option>
          </select>
          <span class="calc-ask-w">i to</span>
          <select id="kind" aria-label="Šta je iznos">
            {KIND_OPTS.map(([v, l]) => <option value={v} selected={v === kind}>{l}</option>)}
          </select>
          <span id="hoursWrap" class="calc-ask-sub" hidden>
            <input id="hours" class="calc-hrs" inputmode="decimal" value="40" aria-label="Sati nedeljno" /> h nedeljno
          </span>
          <label class="calc-ask-sub calc-u40"><input type="checkbox" id="under40" /> imam manje od 40 godina<span class="calc-i" data-tip="Za godišnji porez na dohodak: ko 31.12. ima manje od 40 godina ima duplo veći prag (oko 10,9 mil. RSD umesto 5,4 mil.).">i</span></label>
          {offer && !offer.estimate && (
            <span class="calc-ask-sub">
              <input id="markup" class="calc-hrs" inputmode="decimal" aria-label="Iznad oglasa, %" /> % iznad {offer.estimate ? 'gornje granice tržišta' : 'oglasa'}
            </span>
          )}
        </div>

        <div id="calcAnswer" class="calc-answer" aria-live="polite"></div>

        <div class="calc-cards-h" id="cardsHead"></div>
        <div id="calcCards" class="calc-cards"></div>

        <details class="calc-sec">
          <summary>Kako je izračunato</summary>
          <div class="table-wrap calc-table">
            <table class="compact calc-out">
              <thead id="calcHead"></thead>
              <tbody id="calcOut"></tbody>
            </table>
          </div>
          <ul id="calcNotes" class="calc-notes faint"></ul>
        </details>

        <details class="calc-sec">
          <summary>Troškovi i isplata <span class="faint">· za ugovor; pamte se u ovom browseru</span></summary>
          <div class="form-grid three">
            <div class="field">
              <label for="channel">Način isplate</label>
              <select id="channel">{CHANNEL_OPTS.map(([v, l]) => <option value={v}>{l}</option>)}</select>
            </div>
            <Num id="channelPct" label="Provizija isplate i konverzije, %" tip="Procena za izabrani način isplate. Upiši tačnu iz svog naloga." />
            <Num id="platformPct" label="Platforma (npr. Upwork), %" />
            <div class="field" id="atmWrap" hidden><label for="atmPerMonth">Podizanja na bankomatu mesečno</label><input id="atmPerMonth" inputmode="decimal" /></div>
          </div>
          <div class="faint calc-hint" id="channelNote"></div>

          <div class="calc-sub">Paušal</div>
          <div class="form-grid three">
            <Num id="pausalMonthly" label="Porez + doprinosi mesečno, RSD" tip="Iznos sa rešenja Poreske uprave. Limit prometa za paušal je 6 mil. RSD godišnje." />
            <Num id="accountantPausal" label="Knjigovođa mesečno, RSD" />
          </div>
          <div class="calc-sub">Preduzetnik na knjigama</div>
          <div class="form-grid three">
            <Num id="lzGross" label="Lična zarada, bruto, RSD" tip="Lična zarada se oporezuje kao plata; ostatak dobiti porezom od 10%." />
            <Num id="accountantKnjige" label="Knjigovođa mesečno, RSD" />
            <Num id="otherKnjige" label="Ostali troškovi (banka, softver), RSD" />
          </div>
          <label class="calc-check"><input type="checkbox" id="vatKnjige" /> U PDV sistemu</label>
          <div class="calc-sub">DOO</div>
          <div class="form-grid three">
            <Num id="dirGross" label="Plata direktora, bruto, RSD" tip="Plata direktora se oporezuje kao plata. Dobit: porez 15%, pa dividenda još 15%." />
            <Num id="accountantDoo" label="Knjigovođa mesečno, RSD" />
            <Num id="otherDoo" label="Ostali troškovi (banka, softver, APR), RSD" />
          </div>
          <label class="calc-check"><input type="checkbox" id="vatDoo" /> U PDV sistemu</label>
          <div class="form-grid three" id="vatExtraWrap" hidden>
            <Num id="vatExtra" label="Knjigovođa: doplata za PDV mesečno, RSD" />
          </div>
          <div class="calc-sub">Frilenser, bez firme</div>
          <label class="calc-check"><input type="checkbox" id="insuredElsewhere" /> Već imam zdravstveno osiguranje po drugom osnovu (npr. zaposlen)</label>
        </details>

        <details class="calc-sec calc-rates">
          <summary>Kursevi <span class="faint">· <span id="rateLine">{rateLine}</span></span></summary>
          <div class="form-grid three" style="margin-top:8px">
            <div class="field"><label for="rateEUR">EUR (RSD za 1)</label><input id="rateEUR" inputmode="decimal" /></div>
            <div class="field"><label for="rateUSD">USD</label><input id="rateUSD" inputmode="decimal" /></div>
            <div class="field"><label for="rateGBP">GBP</label><input id="rateGBP" inputmode="decimal" /></div>
          </div>
          <div class="form-actions">
            <span class="faint" style="font-size:.78rem;margin-right:auto">Ručna izmena kursa važi dok je stranica otvorena.</span>
            <button type="button" id="resetRates" class="btn btn-line btn-sm">Vrati kurs NBS</button>
          </div>
        </details>
      </form>
    </div>
  );
}

/** "Uporedi ponude": up to three offers side by side, each turned into money in hand. */
export function OffersCompare({ jobs }: { jobs: CalcJobOption[] }) {
  return (
    <div id="offers" class="offers" data-jobs={JSON.stringify(jobs)}>
      <div class="offers-rows" id="offerRows"></div>
      <div class="offers-actions">
        <button type="button" class="btn btn-line btn-sm" id="offerAdd">+ Dodaj ponudu</button>
        <span class="faint" style="font-size:.78rem">Faktura se računa po obliku koji ti donosi najviše. Ponude se pamte u ovom browseru.</span>
      </div>
      <div class="calc-cards" id="offerCards"></div>
    </div>
  );
}
