import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { Layout, Topbar } from '../../views/layout';
import { getRates } from '../fx/service';
import { listJobs } from '../jobs/service';
import { defaultCalcMode, offerOf } from '../jobs/routes';
import { CalcPanel, OffersCompare, type CalcInit, type CalcJobOption, type CalcMode } from './view';

type Vars = { user: SessionUser | null };
export const calculatorRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

const MODES: CalcMode[] = ['emp', 'pausal', 'knjige', 'doo', 'frilenser'];

calculatorRoutes.get('/calculator', async (c) => {
  const user = c.get('user') as SessionUser;
  const q = (k: string) => c.req.query(k) ?? '';
  const [fx, jobs] = await Promise.all([
    getRates(c.env.DB),
    listJobs(c.env.DB, { status: ['review', 'ready', 'applied', 'interview', 'offer'] }).catch(() => []),
  ]);

  // Prefill from a job page link: /calculator?a=3000&c=EUR&p=month&k=gross1&m=emp&l=Firma
  const a = Number(q('a'));
  const init: CalcInit | undefined = a > 0
    ? { amount: a, currency: q('c'), period: q('p'), kind: q('k'), mode: MODES.includes(q('m') as CalcMode) ? (q('m') as CalcMode) : undefined, label: q('l').slice(0, 120) || undefined }
    : undefined;

  const options: CalcJobOption[] = jobs.flatMap((j) => {
    const o = offerOf(j);
    if (!o) return [];
    const kind = o.kind === 'net' ? 'net' : defaultCalcMode(j) === 'emp' ? 'gross1' : 'invoice';
    return [{ label: `${j.company} · ${j.title}`.slice(0, 80), amount: o.max, currency: o.currency, period: o.period, kind }];
  });

  return c.html(
    <Layout title="Kalkulator" active="calculator" user={user}>
      <Topbar crumb={<><a href="/profile">Ja</a> / <b>Kalkulator plate</b></>} />
      <div class="content" style="max-width:1100px">
        <div class="page-head">
          <div>
            <h1>Kalkulator zarade</h1>
            <div class="sub">Upiši ponudu i vidi koliko ti ostaje na ruke, kao zaposlenom i u svakom ugovornom obliku. Parametri za 2026; pređi mišem preko „i“ za pravilo.</div>
          </div>
        </div>
        <div class="panel">
          <CalcPanel fx={fx} init={init} mode={init?.mode ?? 'emp'} />
        </div>
        <div class="panel">
          <div class="panel-head"><h3>Uporedi ponude</h3></div>
          <OffersCompare jobs={options} />
        </div>
      </div>
      <script src="/calculator.js" defer></script>
    </Layout>,
  );
});
