/** "Model ukusa": the learned recommender (src/lib/ml.ts) — status, evaluation and a manual refresh. Owner only. */
import { Hono } from 'hono';
import { cvStats } from '../mcp/mail';
import { raw } from 'hono/html';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { Flash, fmtDateTime } from '../../views/helpers';
import { isOwner } from '../users/routes';
import { examples, refreshVectors, rescore, toVec, ML_MODEL } from '../../lib/ml';

type Vars = { user: SessionUser | null };
export const mlRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

mlRoutes.get('/ml', async (c) => {
  const user = c.get('user') as SessionUser;
  if (!isOwner(user)) return c.redirect('/');
  const db = c.env.DB;
  const [ex, nVec, last, open, noReason] = await Promise.all([
    examples(db),
    db.prepare('SELECT COUNT(*) n FROM ml_vectors').first<{ n: number }>(),
    db.prepare("SELECT value FROM app_settings WHERE key = 'ml_last_run'").first<{ value: string }>(),
    db.prepare("SELECT id, company, title, status, fit, ml_score, ml_explain FROM jobs WHERE ml_score IS NOT NULL AND applied_at IS NULL AND status IN ('review','ready') ORDER BY ml_score DESC").all<{ id: number; company: string; title: string; status: string; fit: number | null; ml_score: number; ml_explain: string | null }>(),
    db.prepare("SELECT COUNT(*) n FROM excluded WHERE title IS NOT NULL AND title <> '' AND (reason IS NULL OR trim(reason) = '')").first<{ n: number }>(),
  ]);
  // Faza 6 (evals): koliko se agentova ocena (fit) slaže sa tvojim odlukama
  const { results: evRows } = await db
    .prepare(
      `WITH d AS (
         SELECT fit, CASE WHEN applied_at IS NOT NULL THEN 1 ELSE 0 END AS yes, 0 AS no FROM jobs WHERE source = 'agent' AND fit IS NOT NULL AND (applied_at IS NOT NULL OR status <> 'review')
         UNION ALL
         SELECT CAST(json_extract(job_json, '$.fit') AS INTEGER), 0, 1 FROM excluded
          WHERE job_json IS NOT NULL AND json_valid(job_json) AND json_extract(job_json, '$.source') = 'agent' AND json_extract(job_json, '$.fit') IS NOT NULL
            AND COALESCE(lower(reason), '') NOT LIKE '%zatvor%' AND COALESCE(lower(reason), '') NOT LIKE '%closed%' AND COALESCE(lower(reason), '') NOT LIKE '%istek%')
       SELECT CASE WHEN fit >= 8 THEN '8–10' WHEN fit >= 6 THEN '6–7' ELSE '5 i manje' END AS b, COUNT(*) AS n, SUM(yes) AS yes, SUM(no) AS no FROM d GROUP BY 1 ORDER BY MIN(fit) DESC`,
    )
    .all<{ b: string; n: number; yes: number; no: number }>()
    .catch(() => ({ results: [] as { b: string; n: number; yes: number; no: number }[] }));
  const evals = evRows ?? [];
  const cvRows = await cvStats(c.env.DB);
  const pos = ex.filter((e) => e.label === 1).length;
  const neg = ex.filter((e) => e.label === 0).length;
  const ok = c.req.query('ok');
  return c.html(
    <Layout title="Model ukusa" active="ml" user={user}>
      <Topbar right={<><a class="btn btn-sm" href="/excluded/reasons">Dopuni razloge{noReason?.n ? ` (${noReason.n})` : ''}</a><form method="post" action="/ml/refresh" data-full><button class="btn btn-go btn-sm" type="submit" data-busy="Učim…">Osveži sada</button></form></>} />
      <div class="content">
        {ok && <Flash>{ok === 'noai' ? 'Workers AI nije dostupan ovde.' : `Model osvežen: ${ok}.`}</Flash>}
        <div class="page-head">
          <div>
            <h1>Model ukusa</h1>
            <div class="sub">Mali machine learning model koji uči iz tvojih odluka: na šta si se prijavio, a šta si izbacio. Svaki novi oglas dobija ocenu koliko liči na ono što ti biraš. Osvežava se sam svakog sata.</div>
          </div>
        </div>
        <div class="nums4 panel">
          <span><b>{pos}</b>prijava, primeri za „da“</span>
          <span><b>{neg}</b>izbačenih, primeri za „ne“</span>
          <span><b>{nVec?.n ?? 0}</b>oglasa u modelu</span>
          <span><b id="mlAcc">…</b>tačnost na tvojim odlukama</span>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Kako radi</h3><span class="faint">{last ? `poslednje učenje ${fmtDateTime(last.value)}` : 'još nije pokrenut'}</span></div>
          <ol class="ml-how">
            <li><b>Embeddings:</b> naziv pozicije i firma svakog oglasa pretvaraju se u vektor od 384 broja koji opisuje značenje (model <span>{ML_MODEL.replace('@cf/', '')}</span>, Workers AI, besplatno).</li>
            <li><b>Primeri:</b> oglasi na koje si se prijavio su „da", oglasi koje si izbacio su „ne". Izbacivanja zbog tvrdih razloga (zatvoren oglas, nije remote, prevara, Upwork filter) se ne računaju, jer ne govore ništa o ukusu.</li>
            <li><b>Ocena:</b> za novi oglas model nađe {12} najsličnijih prošlih odluka i izračuna ponderisan udeo „da" (k-nearest neighbours). 80% znači da najsličniji oglasi uglavnom jesu ono na šta se prijavljuješ.</li>
            <li><b>Provera:</b> tačnost se meri tako što se svaka tvoja prošla odluka sakrije i model pokuša da je pogodi iz ostalih (leave-one-out).</li>
          </ol>
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Oglasi koji čekaju odluku</h3></div>
          {(open.results ?? []).length === 0 && <div class="faint">Nema oglasa za pregled sa ocenom. Nove oglase agenta model oceni u roku od sat vremena.</div>}
          {(open.results ?? []).map((j) => (
            <div class="ml-row">
              <span class="ml-score" data-tip={j.ml_explain ?? ''}>{j.ml_score}%</span>
              <a href={`/jobs/${j.id}`}><b>{j.title}</b><span class="faint" data-pii>{j.company}</span></a>
              <span class="faint ml-f">agent je dao {j.fit ?? '—'} od 10</span>
            </div>
          ))}
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Gde model greši</h3></div>
          <div id="mlMiss" class="faint">Računam…</div>
        </div>
      </div>
      {raw(`<script>
(async function(){
  try{
    const r=await fetch('/ml/data.json',{credentials:'same-origin'}); const d=await r.json();
    const n=d.items.length, dim=d.dim; if(n<30){document.getElementById('mlAcc').textContent='—';document.getElementById('mlMiss').textContent='Premalo primera za proveru.';return;}
    const bin=atob(d.vecs); const buf=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)buf[i]=bin.charCodeAt(i);
    const V=new Float32Array(buf.buffer);
    const K=12,T=0.04; let hit=0; const miss=[];
    for(let q=0;q<n;q++){
      const sims=[]; for(let j=0;j<n;j++){ if(j===q)continue; let s=0; for(let k=0;k<dim;k++)s+=V[q*dim+k]*V[j*dim+k]; sims.push([s,j]); }
      sims.sort((a,b)=>b[0]-a[0]); const top=sims[0][0]; let num=0,den=0;
      for(const [s,j] of sims.slice(0,K)){const w=Math.exp((s-top)/T); num+=w*d.items[j].l; den+=w;}
      const p=num/den, guess=p>=0.5?1:0; if(guess===d.items[q].l)hit++; else miss.push([Math.abs(p-0.5),d.items[q],p]);
    }
    document.getElementById('mlAcc').textContent=Math.round(100*hit/n)+'%';
    miss.sort((a,b)=>b[0]-a[0]);
    const esc=s=>String(s).replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
    document.getElementById('mlMiss').innerHTML='<div class="faint" style="margin-bottom:8px">'+miss.length+' od '+n+' odluka model ne bi pogodio. Najsigurnije greške:</div>'+miss.slice(0,8).map(m=>'<div class="ml-row"><span class="ml-score">'+Math.round(m[2]*100)+'%</span><span>'+esc(m[1].t)+'</span><span class="faint" style="margin-left:auto">ti si: '+(m[1].l?'prijavio':'izbacio')+'</span></div>').join('');
  }catch(e){document.getElementById('mlAcc').textContent='—';document.getElementById('mlMiss').textContent='Provera nije uspela.';}
})();
</script>`)}
      <div class="content ml-more"><div class="panel"><div class="ch"><h2>Odziv po verziji CV-a</h2></div>
        {cvRows.length === 0 ? <p class="faint">Još nema prijava sa označenom verzijom CV-a. Agent beleži verziju (Head/Senior, Mid, Junior) uz svaki prilagođen CV, pa se brojke pune same.</p> : (
          <div class="table-wrap"><table class="tb">
            <thead><tr><th>Verzija CV-a</th><th class="n">Poslato</th><th class="n">Do razgovora</th><th class="n">Odziv</th></tr></thead>
            <tbody>{cvRows.map((r) => <tr><td>{({ head: 'Head/Senior', mid: 'Mid (Senior Project Manager)', junior: 'Junior ops (Project Manager)' } as Record<string, string>)[r.variant] ?? r.variant}</td><td class="n">{r.sent}</td><td class="n">{r.reached}</td><td class="n">{r.rate}%</td></tr>)}</tbody>
          </table></div>
        )}
        <p class="faint note">Agent čita ove brojke pre pravljenja CV-a. Kad jedna verzija posle ~10 prijava ima jasno bolji odziv za istu grupu oglasa, koristi nju.</p>
      </div>
      <div class="panel"><div class="ch"><h2>Agentova ocena i tvoje odluke</h2></div>
        {evals.length === 0 ? <p class="faint">Još nema dovoljno odluka o oglasima koje je našao agent.</p> : (
          <div class="table-wrap"><table class="tb">
            <thead><tr><th>Ocena agenta</th><th class="n">Odlučeno</th><th class="n">Prijavio se</th><th class="n">Izbacio</th></tr></thead>
            <tbody>{evals.map((r) => <tr><td>{r.b}</td><td class="n">{r.n}</td><td class="n">{r.n ? Math.round((r.yes / r.n) * 100) : 0}%</td><td class="n">{r.n ? Math.round((r.no / r.n) * 100) : 0}%</td></tr>)}</tbody>
          </table></div>
        )}
        <p class="faint note">Ako se na oglase sa ocenom 8–10 ne prijavljuješ češće nego na 6–7, agentova pravila ocene ne prate tvoj ukus: to je znak da treba menjati kriterijume (Grupe pretrage), pre nego agenta. Zatvoreni i istekli oglasi se ne računaju.</p>
      </div>
      <div class="mk-lazy" data-src="/market/panel?compact=1"><p class="faint">Učitavam „Šta tržište traži“…</p></div></div>
      <script>{raw(`(function(){var d=document.querySelector('.mk-lazy');if(!d)return;fetch(d.dataset.src).then(function(r){if(!r.ok)throw 0;return r.text()}).then(function(h){d.innerHTML=h}).catch(function(){d.innerHTML='<p class="faint">„Šta tržište traži“ trenutno ne može da se izračuna.</p>'})})();`)}</script>
    </Layout>,
  );
});

mlRoutes.get('/ml/data.json', async (c) => {
  if (!isOwner(c.get('user'))) return c.json({ items: [], dim: 0, vecs: '' }, 403);
  const db = c.env.DB;
  const ex = await examples(db);
  const vecs = new Map(((await db.prepare('SELECT key, vec FROM ml_vectors').all<{ key: string; vec: ArrayBuffer }>()).results ?? []).map((r) => [r.key, toVec(r.vec)]));
  const train = ex.filter((e) => e.label !== null && vecs.has(e.key));
  const dim = train.length ? vecs.get(train[0].key)!.length : 0;
  const all = new Float32Array(train.length * dim);
  train.forEach((e, i) => all.set(vecs.get(e.key)!, i * dim));
  const u8 = new Uint8Array(all.buffer);
  let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  c.header('Cache-Control', 'private, no-store');
  return c.json({ dim, items: train.map((e) => ({ t: `${e.title} · ${e.company}`, l: e.label })), vecs: btoa(s) });
});

mlRoutes.post('/ml/refresh', async (c) => {
  if (!isOwner(c.get('user'))) return c.redirect('/');
  const ai = c.env.AI;
  if (!ai) return c.redirect('/ml?ok=noai');
  const db = c.env.DB;
  const added = await refreshVectors(db, ai, 250);
  const r = await rescore(db);
  await db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('ml_last_run', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(new Date().toISOString()).run();
  return c.redirect(`/ml?ok=${encodeURIComponent(`${added} novih vektora, ${r.train} primera, ${r.scored} oglasa ocenjeno`)}`);
});
