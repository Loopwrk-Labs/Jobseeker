import { Hono } from 'hono';
import type { Env, SessionUser } from '../../types';
import { getSetting, setSetting } from '../settings/service';
import { vocative } from '../../lib/vocative';

type Vars = { user: SessionUser | null };
export const onboardingRoutes = new Hono<{ Bindings: Env; Variables: Vars }>();

/** Everything the wizard collects, saved after each step so a reload never loses work. */
interface Draft {
  headline?: string;
  location?: string;
  years?: string;
  summary?: string;
  roles?: string;
  skills?: string;
  results?: string;
  languages?: string;
  levels?: string[];
  workMode?: string;
  countries?: string;
  contracts?: string[];
  salaryMin?: string;
  salaryCur?: string;
  salaryPer?: string;
  avoid?: string;
  ai?: string;
  cvDone?: boolean;
}

const STEPS = [
  ['cv', 'CV'],
  ['cilj', 'Šta tražiš'],
  ['iskustvo', 'Iskustvo'],
  ['platforme', 'Platforme'],
  ['ai', 'Tvoj AI'],
  ['kraj', 'Gotovo'],
] as const;
type Step = (typeof STEPS)[number][0];
const isStep = (v: unknown): v is Step => STEPS.some(([k]) => k === v);

export async function onboardingDone(db: D1Database): Promise<boolean> {
  return !!(await getSetting(db, 'onboarding_done'));
}
async function getDraft(db: D1Database): Promise<Draft> {
  try { return JSON.parse((await getSetting(db, 'onboarding'))?.value ?? '{}') as Draft; } catch { return {}; }
}
async function saveDraft(db: D1Database, patch: Draft): Promise<Draft> {
  const d = { ...(await getDraft(db)), ...patch };
  await setSetting(db, 'onboarding', JSON.stringify(d));
  return d;
}
const str = (v: unknown, max = 4000) => String(v ?? '').trim().slice(0, max);
const list = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]).map(String);

// ------------------------------------------------------------------ CV → profil (Workers AI, jednom po korisniku)

async function parseCv(ai: Ai | undefined, text: string): Promise<Partial<Draft>> {
  if (!ai || text.length < 200) return {};
  const prompt = `Read this CV and return ONLY a JSON object, no prose, with these keys (all strings, in the CV's language; use "" when unknown):
{"headline": "current or target title in a few words", "location": "city, country", "years": "total years of professional experience as a number", "summary": "2-3 sentence professional summary in first person", "roles": "5-8 job titles this person should search for, one per line", "skills": "10-15 key skills and tools, comma separated", "results": "the 3-6 strongest measurable results, one per line, copied as written in the CV, never invented", "languages": "languages with level, comma separated"}

CV:
${text.slice(0, 12000)}`;
  try {
    const r = (await ai.run('@cf/meta/llama-3.1-8b-instruct' as any, { messages: [{ role: 'user', content: prompt }], max_tokens: 1200 } as any)) as { response?: string };
    const m = (r.response ?? '').match(/\{[\s\S]*\}/);
    if (!m) return {};
    const j = JSON.parse(m[0]) as Record<string, unknown>;
    const s = (k: string) => (typeof j[k] === 'string' ? (j[k] as string).trim().slice(0, 2000) : Array.isArray(j[k]) ? (j[k] as unknown[]).map(String).join('\n').slice(0, 2000) : '');
    return { headline: s('headline'), location: s('location'), years: s('years'), summary: s('summary'), roles: s('roles'), skills: s('skills'), results: s('results'), languages: s('languages') };
  } catch {
    return {};
  }
}

// ------------------------------------------------------------------ pravljenje profila i kriterijuma

const LEVEL_TEXT = {
  head: ['Head/Senior', 'head', 'Head, Director, Lead i Principal uloge.'],
  mid: ['Mid', 'mid', 'Manager, Specialist i Consultant uloge srednjeg nivoa.'],
  junior: ['Junior ops/admin', 'mid', 'Operations, admin i podrška; dobro za paralelni prihod.'],
} as const;
const CONTRACTS: [string, string][] = [['full', 'Full-time'], ['part', 'Part-time'], ['contract', 'Contract / freelance'], ['fractional', 'Fractional / interim']];
const MODES: [string, string][] = [['remote', 'Samo potpuno remote'], ['hybrid', 'Remote ili hibrid'], ['any', 'Svejedno (i kancelarija)']];

function bullets(s?: string) {
  return (s ?? '').split(/\n|;/).map((x) => x.replace(/^[-•*\s]+/, '').trim()).filter(Boolean).map((x) => `- ${x}`).join('\n');
}

function buildProfile(name: string, d: Draft): string {
  return [
    `# ${name}`,
    [d.headline, d.location, d.years ? `${d.years} godina iskustva` : ''].filter(Boolean).join(' · '),
    '',
    d.summary ? `## Ukratko\n${d.summary}\n` : '',
    d.results ? `## Ključni rezultati (piši ih tačno ovako)\n${bullets(d.results)}\n` : '',
    d.skills ? `## Veštine i alati\n${d.skills}\n` : '',
    d.languages ? `## Jezici\n${d.languages}\n` : '',
    `## Šta tražim\n${bullets(d.roles)}`,
  ].filter((x) => x !== '').join('\n');
}

function buildCriteria(d: Draft): Record<string, string> {
  const mode = MODES.find(([k]) => k === d.workMode)?.[1] ?? 'Samo potpuno remote';
  const contracts = (d.contracts ?? []).map((k) => CONTRACTS.find(([x]) => x === k)?.[1]).filter(Boolean).join(', ') || 'svi tipovi';
  const salary = d.salaryMin ? `${d.salaryMin} ${d.salaryCur ?? 'EUR'} ${d.salaryPer === 'year' ? 'godišnje' : d.salaryPer === 'hour' ? 'po satu' : 'mesečno'}` : null;
  const common = `# PRETRAGA: zajednička pravila
Napravljeno u onboardingu. Menjaj slobodno; agent čita ovaj tekst pre svake pretrage.

# Tvrdi filteri (samo ovo izbacuje oglas)
1. Intern, trainee ili unpaid.
2. Način rada: ${mode}.${d.countries ? ` Dozvoljene zemlje / zone: ${d.countries}.` : ''} Oglas koji isključuje moju lokaciju ili traži relokaciju ne ulazi.
3. Oglas je zatvoren ili stariji od 30 dana; oglas koji ne može da se potvrdi na originalnoj stranici ne ulazi.
4. Firma ili pozicija je na listi Izbačeni.
5. Provera legitimnosti je dala 'scam'.${d.avoid ? `\n6. Ne želim: ${d.avoid}.` : ''}

# Ocena (fit 1–10)
Koliko uloga, nivo, domen i lokacija odgovaraju profilu. U tracker ide sve sa fit 5 ili više; kad nisi siguran, upiši sa nižim fitom i razlogom u risks.
- Tip ugovora koji me zanima: ${contracts}.
${salary ? `- Minimalna plata: ${salary}. Ako je plata u oglasu jasno ispod, upiši to u risks i spusti fit za 2.` : '- Plata ne utiče na ulazak; samo se upisuje ako je navedena.'}

# Izvori
Platforme iz tabele platforms (in_search = 1), prvo API i RSS, browser poslednji. Ne loguj se nigde i ne šalji ništa.`;
  const out: Record<string, string> = { criteria: common };
  for (const [k, [title, level, blurb]] of Object.entries(LEVEL_TEXT)) {
    const on = (d.levels ?? []).includes(k);
    out[`criteria_${k}`] = on
      ? `# Stub: ${title} (level '${level}'${k === 'junior' ? ', u risks „Grupa: Junior ops/admin“' : ''})\n${blurb}\n\n## Uloge\n${bullets(d.roles)}\n\n## Upiti\nNapravi 6–10 upita iz uloga iznad (engleski), uz „remote“ gde platforma to podržava. Najmanje 6 upita po pokretanju.`
      : `# Stub: ${title}\nOvaj stub nije uključen u onboardingu. Agent ga preskače dok ga ne popuniš.`;
  }
  return out;
}

// ------------------------------------------------------------------ prikaz

function Shell({ user, step, children }: { user: SessionUser; step: Step; children: any }) {
  const idx = STEPS.findIndex(([k]) => k === step);
  return (
    <html lang="sr" data-theme={user.theme === 'light' || user.theme === 'dark' ? user.theme : undefined}>
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>Jobseeker · Podešavanje profila</title>
        <link rel="icon" href="/favicon.ico" sizes="32x32" />
        <link rel="stylesheet" href="/style.css" />
        <link rel="stylesheet" href="/jobseeker.css" />
      </head>
      <body class="ob-body">
        <main class="ob-shell">
          <div class="ob-top">
            <div class="ob-brand"><img src="/icon-192.png" alt="" width="32" height="32" /><span>Jobseeker</span></div>
            <form method="post" action="/logout"><button class="linklike" type="submit">Odjava</button></form>
          </div>
          <ol class="ob-steps" aria-label="Koraci">
            {STEPS.map(([k, label], i) => (
              <li class={i < idx ? 'done' : i === idx ? 'on' : ''}>
                {i < idx ? <a href={`/onboarding?step=${k}`}><i>✓</i><span>{label}</span></a> : <><i>{i + 1}</i><span>{label}</span></>}
              </li>
            ))}
          </ol>
          <div class="ob-bar"><span style={`width:${Math.round((idx / (STEPS.length - 1)) * 100)}%`}></span></div>
          <div class="ob-card">{children}</div>
        </main>
        <script src="/copy.js" defer></script>
      </body>
    </html>
  );
}

function Nav({ back, next = 'Dalje →' }: { back?: Step; next?: string }) {
  return (
    <div class="ob-nav">
      {back ? <a href={`/onboarding?step=${back}`} class="btn btn-line">← Nazad</a> : <span></span>}
      <button type="submit" class="btn btn-go ob-next">{next}</button>
    </div>
  );
}

const Chk = ({ name, value, label, on }: { name: string; value: string; label: string; on: boolean }) => (
  <label class="ob-chk"><input type="checkbox" name={name} value={value} checked={on} /><span>{label}</span></label>
);
const Rad = ({ name, value, label, on }: { name: string; value: string; label: string; on: boolean }) => (
  <label class="ob-chk"><input type="radio" name={name} value={value} checked={on} /><span>{label}</span></label>
);

onboardingRoutes.get('/onboarding', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const d = await getDraft(db);
  const q = c.req.query('step');
  const step: Step = isStep(q) ? q : d.cvDone ? 'cilj' : 'cv';
  const first = vocative(user.name.split(' ')[0]);

  if (step === 'cv') {
    return c.html(
      <Shell user={user} step="cv">
        <div class="ob-kicker">Korak 1 od 6</div>
        <h1 class="ob-h">Dobro došao, {first}.</h1>
        <p class="ob-lede">Kreni od CV-a. Pročitam ga i popunim tvoj profil, a ti samo proveriš. Na osnovu njega agent kasnije piše prijave, pa iz CV-a uzima samo ono što zaista piše u njemu.</p>
        <form method="post" action="/onboarding/cv" enctype="multipart/form-data" class="ob-form" id="obCv">
          <label class="ob-drop" for="cvFile">
            <input type="file" id="cvFile" name="file" accept="application/pdf" />
            <b>Izaberi CV (PDF)</b>
            <span class="faint" id="cvStatus">ili ga prevuci ovde. Čita se u tvom browseru.</span>
          </label>
          <details class="ob-more">
            <summary>Nemaš PDF? Nalepi tekst CV-a</summary>
            <textarea name="cv_text" id="cvText" rows={10} placeholder="Tekst CV-a…"></textarea>
          </details>
          <Nav next="Pročitaj CV →" />
          <a href="/onboarding/skip-cv" class="ob-skip">Preskoči, popuniću ručno</a>
        </form>
        <script type="module" src="/onboarding.js"></script>
      </Shell>,
    );
  }

  if (step === 'cilj') {
    return c.html(
      <Shell user={user} step="cilj">
        <div class="ob-kicker">Korak 2 od 6</div>
        <h1 class="ob-h">Šta tražiš?</h1>
        <p class="ob-lede">Ovo agent koristi kao filter. Sve kasnije možeš da promeniš u Agent → Pretraga po stubovima.</p>
        <form method="post" action="/onboarding/cilj" class="ob-form">
          <div class="field"><label>Uloge koje te zanimaju (jedna po redu)</label><textarea name="roles" rows={5} placeholder={'Project Manager\nDelivery Manager\nOperations Manager'}>{d.roles ?? ''}</textarea></div>
          <div class="ob-group"><div class="ob-gl">Nivo</div>
            {Object.entries(LEVEL_TEXT).map(([k, [t, , b]]) => <Chk name="levels" value={k} label={`${t} · ${b}`} on={(d.levels ?? ['mid']).includes(k)} />)}
          </div>
          <div class="ob-group"><div class="ob-gl">Način rada</div>
            {MODES.map(([k, t]) => <Rad name="workMode" value={k} label={t} on={(d.workMode ?? 'remote') === k} />)}
          </div>
          <div class="field"><label>Zemlje ili vremenske zone koje ti odgovaraju</label><input name="countries" value={d.countries ?? ''} placeholder="npr. EU, UK, CET ±3h" /></div>
          <div class="ob-group"><div class="ob-gl">Tip ugovora</div>
            {CONTRACTS.map(([k, t]) => <Chk name="contracts" value={k} label={t} on={(d.contracts ?? ['full', 'contract']).includes(k)} />)}
          </div>
          <div class="ob-row">
            <div class="field"><label>Minimalna plata (opciono)</label><input name="salaryMin" inputmode="decimal" value={d.salaryMin ?? ''} placeholder="npr. 3000" /></div>
            <div class="field"><label>Valuta</label><select name="salaryCur">{['EUR', 'USD', 'GBP', 'RSD'].map((x) => <option selected={(d.salaryCur ?? 'EUR') === x}>{x}</option>)}</select></div>
            <div class="field"><label>Period</label><select name="salaryPer">{[['month', 'mesečno'], ['year', 'godišnje'], ['hour', 'po satu']].map(([v, l]) => <option value={v} selected={(d.salaryPer ?? 'month') === v}>{l}</option>)}</select></div>
          </div>
          <div class="field"><label>Šta sigurno ne želiš (opciono)</label><input name="avoid" value={d.avoid ?? ''} placeholder="npr. crypto, kockanje, cold calling" /></div>
          <Nav back="cv" />
        </form>
      </Shell>,
    );
  }

  if (step === 'iskustvo') {
    return c.html(
      <Shell user={user} step="iskustvo">
        <div class="ob-kicker">Korak 3 od 6</div>
        <h1 class="ob-h">Tvoje iskustvo, tvojim rečima.</h1>
        <p class="ob-lede">{d.cvDone ? 'Ovo sam izvukao iz CV-a. Proveri i ispravi.' : 'Popuni ukratko.'} Agent u prijavama koristi samo ono što ovde piše i ništa ne izmišlja, pa su rezultati najvažniji deo.</p>
        <form method="post" action="/onboarding/iskustvo" class="ob-form">
          <div class="ob-row">
            <div class="field"><label>Naziv pozicije</label><input name="headline" value={d.headline ?? ''} /></div>
            <div class="field"><label>Lokacija</label><input name="location" value={d.location ?? ''} /></div>
            <div class="field" style="max-width:140px"><label>Godine iskustva</label><input name="years" inputmode="numeric" value={d.years ?? ''} /></div>
          </div>
          <div class="field"><label>Ukratko o tebi (2–3 rečenice)</label><textarea name="summary" rows={3}>{d.summary ?? ''}</textarea></div>
          <div class="field"><label>Ključni rezultati sa brojevima (jedan po redu)</label><textarea name="results" rows={5} placeholder="Smanjio vreme implementacije za 50%…">{d.results ?? ''}</textarea></div>
          <div class="field"><label>Veštine i alati</label><textarea name="skills" rows={2}>{d.skills ?? ''}</textarea></div>
          <div class="field"><label>Jezici</label><input name="languages" value={d.languages ?? ''} placeholder="Engleski C1, Srpski maternji" /></div>
          <Nav back="cilj" />
        </form>
      </Shell>,
    );
  }

  if (step === 'platforme') {
    const { results } = await db.prepare('SELECT id, name, kind, in_search FROM platforms ORDER BY priority, name').all<{ id: number; name: string; kind: string; in_search: number }>();
    const KIND: Record<string, string> = { api: 'API i feedovi', board: 'Job boardovi', freelance: 'Freelance', fractional: 'Fractional i interim', expert: 'Ekspertske mreže', ats: 'ATS', community: 'Zajednice' };
    const groups = [...new Set((results ?? []).map((p) => p.kind))];
    return c.html(
      <Shell user={user} step="platforme">
        <div class="ob-kicker">Korak 4 od 6</div>
        <h1 class="ob-h">Gde da agent traži?</h1>
        <p class="ob-lede">Uključene su platforme koje se najčešće isplate. Isključi ono što ti ne treba; kasnije sve menjaš u Agent → Platforme.</p>
        <form method="post" action="/onboarding/platforme" class="ob-form">
          {groups.map((g) => (
            <div class="ob-group"><div class="ob-gl">{KIND[g] ?? g}</div>
              <div class="ob-grid">{(results ?? []).filter((p) => p.kind === g).map((p) => <Chk name="p" value={String(p.id)} label={p.name} on={!!p.in_search} />)}</div>
            </div>
          ))}
          <Nav back="iskustvo" />
        </form>
      </Shell>,
    );
  }

  if (step === 'ai') {
    const AIS: [string, string, string][] = [
      ['claude', 'Claude', 'Besplatan nalog radi; Pro je bolji za redovno pokretanje.'],
      ['chatgpt', 'ChatGPT', 'Potreban Plus ili Pro, sa uključenim Developer mode.'],
      ['other', 'Nešto drugo', 'Javi Alexu koji AI koristiš.'],
    ];
    return c.html(
      <Shell user={user} step="ai">
        <div class="ob-kicker">Korak 5 od 6</div>
        <h1 class="ob-h">Koji AI koristiš?</h1>
        <p class="ob-lede">Agent radi u tvom AI nalogu, ne u Alexovom: tvoj Claude ili ChatGPT dobije vezu sa tvojim Jobseekerom, traži oglase i upisuje ih ovde. Tako troši tvoje tokene i vidi samo tvoje podatke.</p>
        <form method="post" action="/onboarding/ai" class="ob-form">
          <div class="ob-group">{AIS.map(([k, t, h]) => <Rad name="ai" value={k} label={`${t} · ${h}`} on={(d.ai ?? 'claude') === k} />)}</div>
          <div class="ob-note">Vezu povezuješ posle onboardinga, na stranici Agent, za par klikova (stiže uskoro). Do tada sve ostalo u aplikaciji radi: dodaj oglase ručno, prati prijave, kalendar i platu.</div>
          <Nav back="platforme" />
        </form>
      </Shell>,
    );
  }

  // kraj
  const lv = (d.levels ?? []).map((k) => LEVEL_TEXT[k as keyof typeof LEVEL_TEXT]?.[0]).filter(Boolean).join(', ');
  return c.html(
    <Shell user={user} step="kraj">
      <div class="ob-kicker">Korak 6 od 6</div>
      <h1 class="ob-h">Spremno, {first}.</h1>
      <p class="ob-lede">Ovo je tvoj profil. Kad klikneš „Sačuvaj“, pravi se tvoj Jobseeker i vodi te na Danas stranicu.</p>
      <dl class="ob-sum">
        <div><dt>Pozicija</dt><dd>{d.headline || '—'}{d.location ? ` · ${d.location}` : ''}</dd></div>
        <div><dt>Traži</dt><dd>{(d.roles ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 4).join(', ') || '—'}</dd></div>
        <div><dt>Nivo</dt><dd>{lv || '—'}</dd></div>
        <div><dt>Način rada</dt><dd>{MODES.find(([k]) => k === d.workMode)?.[1] ?? 'Samo potpuno remote'}{d.countries ? ` · ${d.countries}` : ''}</dd></div>
        <div><dt>Minimalna plata</dt><dd>{d.salaryMin ? `${d.salaryMin} ${d.salaryCur ?? 'EUR'}` : 'nije postavljena'}</dd></div>
        <div><dt>Rezultati</dt><dd>{(d.results ?? '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).length} upisanih</dd></div>
      </dl>
      <form method="post" action="/onboarding/finish" class="ob-form">
        <Nav back="ai" next="Sačuvaj i kreni →" />
      </form>
    </Shell>,
  );
});

// ------------------------------------------------------------------ čuvanje koraka

onboardingRoutes.post('/onboarding/cv', async (c) => {
  const db = c.env.DB;
  const b = await c.req.parseBody();
  const text = str(b.cv_text, 40000);
  const file = b.file instanceof File && b.file.size > 0 ? b.file : null;
  if (text.length < 100 && !file) return c.redirect('/onboarding?step=cv');
  const blob = file && file.size <= 1_500_000 ? new Uint8Array(await file.arrayBuffer()) : null;
  await db.prepare('DELETE FROM cv_versions WHERE is_default = 1').run();
  await db
    .prepare("INSERT INTO cv_versions (name, focus, content, file_name, file_type, file_data, is_default) VALUES ('Glavni CV', 'Osnovni CV iz onboardinga', ?, ?, ?, ?, 1)")
    .bind(text || null, file?.name ?? null, file ? 'application/pdf' : null, blob)
    .run();
  const parsed = await parseCv(c.env.AI_ONBOARD ?? c.env.AI, text);
  await saveDraft(db, { ...Object.fromEntries(Object.entries(parsed).filter(([, v]) => v)), cvDone: true });
  return c.redirect('/onboarding?step=cilj');
});

onboardingRoutes.get('/onboarding/skip-cv', async (c) => {
  await saveDraft(c.env.DB, { cvDone: true });
  return c.redirect('/onboarding?step=cilj');
});

onboardingRoutes.post('/onboarding/cilj', async (c) => {
  const b = await c.req.parseBody({ all: true });
  await saveDraft(c.env.DB, {
    roles: str(b.roles, 2000), levels: list(b.levels).filter((x) => x in LEVEL_TEXT), workMode: str(b.workMode, 20), countries: str(b.countries, 200),
    contracts: list(b.contracts), salaryMin: str(b.salaryMin, 20).replace(/[^\d.,]/g, ''), salaryCur: str(b.salaryCur, 4), salaryPer: str(b.salaryPer, 6), avoid: str(b.avoid, 300),
  });
  return c.redirect('/onboarding?step=iskustvo');
});

onboardingRoutes.post('/onboarding/iskustvo', async (c) => {
  const b = await c.req.parseBody();
  await saveDraft(c.env.DB, { headline: str(b.headline, 120), location: str(b.location, 120), years: str(b.years, 4), summary: str(b.summary, 1500), results: str(b.results, 3000), skills: str(b.skills, 1500), languages: str(b.languages, 200) });
  return c.redirect('/onboarding?step=platforme');
});

onboardingRoutes.post('/onboarding/platforme', async (c) => {
  const db = c.env.DB;
  const ids = list((await c.req.parseBody({ all: true })).p).map(Number).filter(Boolean);
  await db.prepare('UPDATE platforms SET in_search = 0').run();
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    await db.prepare(`UPDATE platforms SET in_search = 1 WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).run();
  }
  return c.redirect('/onboarding?step=ai');
});

onboardingRoutes.post('/onboarding/ai', async (c) => {
  await saveDraft(c.env.DB, { ai: str((await c.req.parseBody()).ai, 20) });
  return c.redirect('/onboarding?step=kraj');
});

onboardingRoutes.post('/onboarding/finish', async (c) => {
  const user = c.get('user') as SessionUser;
  const db = c.env.DB;
  const d = await getDraft(db);
  await setSetting(db, 'profile', buildProfile(user.name, d));
  for (const [k, v] of Object.entries(buildCriteria(d))) await setSetting(db, k, v);
  await setSetting(db, 'onboarding_done', new Date().toISOString());
  return c.redirect('/?welcome=1');
});
