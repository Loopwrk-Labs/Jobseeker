import { Icon, Mi } from '../../views/icon';
/**
 * „Poveži AI“ (13.12., prerađeno 25.12.): tester povezuje Claude ili ChatGPT bez ikakvog znanja o agentima.
 * Jedan link za sve (…/mcp, OAuth „Dozvoli“), pa razgovor sa već upisanom porukom koji napravi agente i odmah
 * uradi kratko prvo pokretanje. Uputstva daje alat agent_setup, ne ova strana. Ispod stoji „Stanje“: četiri stvari
 * koje moraju da rade i jedno dugme koje svaku od njih proveri i popravi.
 */
export type AiStatus = { connected: boolean; app: string | null; agents: string[]; scheduled: boolean; gmail: boolean | null; lastCall: string | null; runs: number; lastRun: string | null };

export async function aiStatus(db: D1Database): Promise<AiStatus> {
  const [{ results }, run, mail] = await Promise.all([
    db.prepare("SELECT key, value FROM app_settings WHERE key IN ('ai_connected_at','ai_app','agents_ready','ai_last_call')").all<{ key: string; value: string }>(),
    db.prepare('SELECT COUNT(*) AS n, MAX(started_at) AS last FROM agent_runs').first<{ n: number; last: string | null }>(),
    db.prepare("SELECT 1 AS x FROM emails WHERE gmail_id IS NOT NULL LIMIT 1").first<{ x: number }>().catch(() => null),
  ]);
  const m = new Map((results ?? []).map((r) => [r.key, r.value]));
  let ready: { done?: string[]; scheduled?: boolean; gmail?: boolean } = {};
  try { ready = JSON.parse(m.get('agents_ready') ?? '{}'); } catch { /* none */ }
  return {
    connected: m.has('ai_connected_at'), app: m.get('ai_app') ?? null, agents: ready.done ?? [], scheduled: ready.scheduled !== false,
    gmail: mail ? true : ready.gmail ?? null, lastCall: m.get('ai_last_call') ?? null, runs: run?.n ?? 0, lastRun: run?.last ?? null,
  };
}

const SETUP_MSG = 'Podesi moje Jobseeker agente: pozovi Jobseeker alat agent_setup i uradi tačno ono što kaže.';
const CHECK_MSG = 'Proveri moju Jobseeker vezu: pozovi Jobseeker alat agent_setup sa which="provera" i uradi tačno ono što kaže.';
const chatUrl = (gpt: boolean, msg: string) => (gpt ? 'https://chatgpt.com/?q=' : 'https://claude.ai/new?q=') + encodeURIComponent(msg);

/** Koliko dana agent nije radio (null = još nijednom). */
const idleDays = (st: AiStatus) => (st.lastRun ? Math.floor((Date.now() - Date.parse(st.lastRun.replace(' ', 'T') + 'Z')) / 86400e3) : null);
const SILENT_DAYS = 4; // veliki agent radi radnim danima: petak → ponedeljak su 3 dana

export function ConnectState({ ai, st }: { ai: string; st: AiStatus }) {
  const gpt = ai === 'chatgpt';
  const idle = idleDays(st);
  const silent = st.agents.length > 0 && st.scheduled && idle != null && idle >= SILENT_DAYS;
  const rows: [ok: boolean, name: string, text: string][] = [
    [st.connected, 'Veza', st.connected ? `${st.app ?? 'Tvoj AI'} vidi tvoj Jobseeker.` : 'AI još nije povezan.'],
    gpt || (st.agents.length > 0 && !st.scheduled)
      ? [st.agents.length > 0, 'Agenti', 'Pokrećeš ih porukom „Pokreni veliki agent“ (oglasi) ili „Pokreni mali agent“ (mejlovi).']
      : [st.agents.length >= 2, 'Raspored', st.agents.length >= 2 ? 'Oglasi radnim danima u 7:20, mejlovi svaki dan u 8:20 i 16:20.' : 'Agenti još nisu napravljeni.'],
    [st.gmail === true, 'Gmail', st.gmail ? 'Agent vidi odgovore firmi na tvoje prijave.' : 'Bez Gmaila agent ne vidi odgovore firmi. Poveži ga na istom mestu gde si dodao Jobseeker.'],
    [st.runs > 0 && !silent, 'Pokretanje', !st.runs ? 'Agent još nijednom nije završio posao.' : silent ? `Agent nije radio ${idle} dana.` : idle ? `Poslednji put pre ${idle} ${idle === 1 ? 'dan' : 'dana'}.` : 'Radio je u poslednja 24 sata.'],
  ];
  const all = rows.every(([ok]) => ok);
  return (
    <div class="panel cs">
      <div class="panel-head"><h3>{all ? 'Sve radi' : 'Stanje'}</h3><a class={`btn btn-sm ${all ? 'btn-line' : 'btn-go'}`} href={chatUrl(gpt, CHECK_MSG)} target="_blank" rel="noopener">Proveri i popravi</a></div>
      <ul>{rows.map(([ok, name, text]) => <li class={ok ? 'ok' : ''}><span class="cs-m">{ok ? <Icon n="ok" /> : <span class="reddot"></span>}</span><b>{name}</b><span>{text}</span></li>)}</ul>
      {!all && <p class="faint">Dugme otvara {gpt ? 'ChatGPT' : 'Claude'} sa već upisanom porukom. Pritisni Enter: sam proveri sva četiri reda i popravi što može.</p>}
    </div>
  );
}

export function ConnectAI({ origin, ai, st }: { origin: string; ai: string; st: AiStatus }) {
  const gpt = ai === 'chatgpt';
  const link = `${origin}/mcp`;
  const done = st.agents.length > 0;
  const Mark = ({ ok, n }: { ok: boolean; n: number }) => <span class={`cn-n${ok ? ' ok' : ''}`} data-cn-mark>{ok ? <Icon n="ok" /> : n}</span>;
  return (
    <div class="cn" data-cn data-n={String((st.connected ? 1 : 0) + (done ? 1 : 0) + (st.gmail ? 1 : 0) + (st.runs ? 1 : 0))}>
      <div class="cn-step">
        <Mark ok={st.connected} n={1} />
        <div class="cn-body">
          <h3>Dodaj Jobseeker u {gpt ? 'ChatGPT' : 'Claude'}</h3>
          <div class="cn-link"><code>{link}</code><button type="button" class="btn btn-line btn-sm" data-copy-text={link}><Mi n="kopiraj" />Kopiraj link</button></div>
          {gpt ? (
            <ol class="cn-ol">
              <li>Kopiraj link iznad, pa otvori ChatGPT na računaru (ne u mobilnoj aplikaciji).</li>
              <li>Na strani <b>Plugins</b> klikni <b>+</b>, pa <b>Add custom MCP server</b>. Ako toga nema, u Settings prvo uključi <b>Developer mode</b>.</li>
              <li>Ime: <b>Jobseeker</b>, adresa: nalepi link, prijava: <b>OAuth</b>. Potvrdi.</li>
              <li>Otvoriće se Jobseeker: klikni <b>Dozvoli</b>.</li>
            </ol>
          ) : (
            <ol class="cn-ol">
              <li>Kopiraj link iznad, pa klikni „Otvori Claude“.</li>
              <li>Klikni <b>+ Add</b>, pa <b>Add custom connector</b>.</li>
              <li>Nalepi link i klikni <b>Continue</b>. Ime neka bude <b>Jobseeker</b>, a <b>Sign-in method</b> neka ostane <b>OAuth</b>. Klikni <b>Add</b>, pa <b>Connect</b>.</li>
              <li>Otvoriće se Jobseeker: klikni <b>Dozvoli</b>.</li>
              <li>Na istoj strani poveži i <b>Gmail</b>, da agent vidi odgovore firmi.</li>
            </ol>
          )}
          <a class="btn btn-go btn-sm" href={gpt ? 'https://chatgpt.com/plugins' : 'https://claude.ai/customize/connectors'} target="_blank" rel="noopener">Otvori {gpt ? 'ChatGPT' : 'Claude'}</a>
          <p class="cn-ok" hidden={!st.connected}>Povezano{st.app ? ` (${st.app})` : ''}.</p>
        </div>
      </div>
      <div class="cn-step">
        <Mark ok={done} n={2} />
        <div class="cn-body">
          <h3>Pokreni agente</h3>
          <p class="faint">Otvara razgovor sa već upisanom porukom. Samo pritisni Enter{gpt ? '' : ' i odobri dva zakazana zadatka kad te Claude pita'}. Odmah posle toga agent traži prve oglase, pa sačekaj desetak minuta.</p>
          {gpt && <p class="faint">Na ličnim ChatGPT planovima dodata aplikacija ponekad sme samo da čita. Ako agent javi da ne može da upiše oglas, to je razlog i tada je Claude sigurniji izbor.</p>}
          <a class={`btn btn-sm ${st.connected ? 'btn-go' : 'btn-line'}`} href={chatUrl(gpt, SETUP_MSG)} target="_blank" rel="noopener">Pokreni u {gpt ? 'ChatGPT-u' : 'Claude-u'}</a>
        </div>
      </div>
      <script dangerouslySetInnerHTML={{ __html: `(()=>{const el=document.querySelector('[data-cn]');if(!el||el.dataset.n==='4')return;let n=0;const t=setInterval(async()=>{if(document.hidden)return;if(++n>225)return clearInterval(t);try{const r=await fetch('/onboarding/ai-status',{credentials:'same-origin'});if(!r.ok)return;const s=await r.json();const now=(s.connected?1:0)+(s.agents.length?1:0)+(s.gmail?1:0)+(s.runs?1:0);if(now>Number(el.dataset.n))location.reload();}catch(e){}},4000);})();` }} />
    </div>
  );
}
