import { Icon, Mi } from '../../views/icon';
/**
 * „Poveži AI“ (13.12.): the tester connects Claude or ChatGPT in three clicks, without knowing
 * anything about agents. One link for everyone (…/mcp, OAuth „Dozvoli“), then a prefilled chat
 * that makes the agents (the instructions come from the agent_setup tool, not from this page).
 */
export type AiStatus = { connected: boolean; app: string | null; agents: string[]; scheduled: boolean; lastCall: string | null };

export async function aiStatus(db: D1Database): Promise<AiStatus> {
  const { results } = await db.prepare("SELECT key, value FROM app_settings WHERE key IN ('ai_connected_at','ai_app','agents_ready','ai_last_call')").all<{ key: string; value: string }>();
  const m = new Map((results ?? []).map((r) => [r.key, r.value]));
  let ready: { done?: string[]; scheduled?: boolean } = {};
  try { ready = JSON.parse(m.get('agents_ready') ?? '{}'); } catch { /* none */ }
  return { connected: m.has('ai_connected_at'), app: m.get('ai_app') ?? null, agents: ready.done ?? [], scheduled: ready.scheduled !== false, lastCall: m.get('ai_last_call') ?? null };
}

const SETUP_MSG = 'Podesi moje Jobseeker agente: pozovi Jobseeker alat agent_setup i uradi tačno ono što kaže.';

export function ConnectAI({ origin, ai, st }: { origin: string; ai: string; st: AiStatus }) {
  const gpt = ai === 'chatgpt';
  const link = `${origin}/mcp`;
  const chatUrl = gpt ? `https://chatgpt.com/?q=${encodeURIComponent(SETUP_MSG)}` : `https://claude.ai/new?q=${encodeURIComponent(SETUP_MSG)}`;
  const done = st.agents.length > 0;
  const Mark = ({ ok, n }: { ok: boolean; n: number }) => <span class={`cn-n${ok ? ' ok' : ''}`} data-cn-mark>{ok ? <Icon n="ok" /> : n}</span>;
  return (
    <div class="cn" data-cn data-connected={st.connected ? '1' : ''} data-agents={done ? '1' : ''}>
      <div class="cn-step">
        <Mark ok={st.connected} n={1} />
        <div class="cn-body">
          <h3>Dodaj Jobseeker u {gpt ? 'ChatGPT' : 'Claude'}</h3>
          {gpt ? (
            <ol class="cn-ol">
              <li>Jobseeker se <b>ne pojavljuje u pretrazi</b> aplikacija u ChatGPT-u: dodaje se ručno, preko linka.</li>
              <li>U ChatGPT-u na webu (chatgpt.com, ne mobilna aplikacija): Settings → <b>Apps</b> (negde piše Apps &amp; Connectors ili Plugins) → <b>Advanced settings</b> → uključi <b>Developer mode</b>. Treba Plus ili Pro.</li>
              <li>Vrati se na Apps i klikni <b>Create</b> (ili <b>+</b>). Ime: Jobseeker, URL: link ispod, autentifikacija: <b>OAuth</b>. Potvrdi.</li>
              <li>Otvoriće se Jobseeker: klikni <b>Dozvoli</b>.</li>
              <li>U novom razgovoru klikni <b>+</b> → Developer mode i uključi Jobseeker za taj razgovor.</li>
            </ol>
          ) : (
            <ol class="cn-ol">
              <li>Klikni „Otvori Claude“, pa <b>Add custom connector</b>.</li>
              <li>Upiši ime <b>Jobseeker</b>, nalepi link ispod i klikni <b>Add</b>, pa <b>Connect</b>.</li>
              <li>Otvoriće se Jobseeker: klikni <b>Dozvoli</b>.</li>
            </ol>
          )}
          <div class="cn-link"><code>{link}</code><button type="button" class="btn btn-line btn-sm" data-copy-text={link}><Mi n="kopiraj" />Kopiraj link</button></div>
          <a class="btn btn-go btn-sm" href={gpt ? 'https://chatgpt.com/#settings' : 'https://claude.ai/settings/connectors'} target="_blank" rel="noopener">Otvori {gpt ? 'ChatGPT' : 'Claude'}</a>
          <p class="cn-ok" hidden={!st.connected}>Povezano{st.app ? ` (${st.app})` : ''}.</p>
        </div>
      </div>
      <div class="cn-step">
        <Mark ok={done} n={2} />
        <div class="cn-body">
          <h3>Pokreni automatsku pretragu</h3>
          <p class="faint">Otvara novi razgovor sa već upisanom porukom. Samo pritisni Enter{gpt ? '' : ', pa odobri dva zakazana zadatka kad te Claude pita'}.</p>
          {!gpt && <p class="faint">Poveži i <b>Gmail</b> u istim podešavanjima (Connectors → Gmail), da Jobseeker vidi odgovore firmi na tvoje prijave.</p>}
          {gpt && <p class="faint">ChatGPT ne pokreće agente sam po rasporedu: kad hoćeš nove oglase ili proveru mejla, napiši mu „Pokreni veliki agent“ ili „Pokreni mali agent“.</p>}
          <a class={`btn btn-sm ${st.connected ? 'btn-go' : 'btn-line'}`} href={chatUrl} target="_blank" rel="noopener">Pokreni u {gpt ? 'ChatGPT-u' : 'Claude-u'}</a>
          <p class="cn-ok" hidden={!done}>Radi: {st.scheduled ? 'svako jutro sam traži oglase i proverava mejlove' : 'pokrećeš porukom „Pokreni veliki agent“ (oglasi) ili „Pokreni mali agent“ (mejlovi)'}.</p>
        </div>
      </div>
      <script dangerouslySetInnerHTML={{ __html: `(()=>{const el=document.querySelector('[data-cn]');if(!el||(el.dataset.connected&&el.dataset.agents))return;let n=0;const t=setInterval(async()=>{if(document.hidden)return;if(++n>150)return clearInterval(t);try{const r=await fetch('/onboarding/ai-status',{credentials:'same-origin'});if(!r.ok)return;const s=await r.json();const was=(el.dataset.connected?1:0)+(el.dataset.agents?1:0);const now=(s.connected?1:0)+(s.agents.length?1:0);if(now>was)location.reload();}catch(e){}},4000);})();` }} />
    </div>
  );
}
