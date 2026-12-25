// Profil kao forma (14.12.2026): polja po sekcijama umesto sirovog Markdown-a.
import { raw } from 'hono/html';
import { renderMarkdown } from '../../lib/markdown';
import { FIXED, buildProfileMd, profileMissing, resultItems, richSafe, tagItems, type ProfileDoc, type ProfileCheck } from '../../lib/profileDoc';
import { FACT_FIELDS, cleanFacts, missingFacts, type ProfileFacts } from '../../lib/gaps';
import { WORK_MODES, allowedModes } from '../../lib/workmode';
import { Icon } from '../../views/icon';

export const Why = ({ children }: { children: any }) => <p class="pe-why">{children}</p>;

/** Dugme „Pričaj“: govor → tekst u browseru → korisnikov AI menja ovaj deo profila (public/talk.js). */
export const TalkButton = ({ section, label }: { section: string; label: string }) => (
  <button type="button" class="pe-talk" data-talk={section} data-talk-label={label} data-tip="Ispričaj glasom, a tvoj AI (Claude ili ChatGPT) upisuje u profil"><Icon n="mikrofon" />Pričaj</button>
);

export function Rich({ name, md, rows = 5, ph = '' }: { name: string; md: string; rows?: number; ph?: string }) {
  if (!richSafe(md)) return <textarea name={name} rows={Math.max(rows, Math.min(16, md.split('\n').length + 1))} class="pe-plain">{md}</textarea>;
  return (
    <div class="pe-rich" data-rich>
      <div class="pe-tb">
        <button type="button" data-cmd="bold" title="Podebljano"><b>B</b></button>
        <button type="button" data-cmd="italic" title="Kurziv"><i>I</i></button>
        <button type="button" data-cmd="insertUnorderedList" title="Lista">Lista</button>
        <button type="button" class="pe-tb-r" data-rawtoggle title="Prikaži kao običan tekst">Običan tekst</button>
      </div>
      <div class="pe-ed" contenteditable={true} data-ph={ph} style={`min-height:${rows * 1.6}em`}>{raw(md ? renderMarkdown(md, { breaks: true }) : '')}</div>
      <textarea name={name} data-md rows={rows}>{md}</textarea>
    </div>
  );
}

export function FactsFields({ f, errors }: { f: ProfileFacts; errors?: Set<string> }) {
  const val = (k: keyof ProfileFacts) => (f[k] == null ? '' : String(f[k]));
  const modes = allowedModes(f.work_modes);
  return (
    <div class="pe-facts">
      <div class="field pe-modes">
        <label>Način rada koji prihvatam</label>
        <div class="pe-modes-l">{WORK_MODES.map(([k, l]) => <label class="pe-chk"><input type="checkbox" name="f_work_modes" value={k} checked={modes.has(k)} /> {l}</label>)}</div>
        <div class="pe-hint">Agent upisuje samo oglase koji odgovaraju ovome. Ako ništa ne označiš, važi samo remote.</div>
      </div>
      {FACT_FIELDS.map((x) => (
        <div class={`field${errors?.has(x.key) ? ' pe-err' : ''}`}>
          <label>{x.label}{x.required && <span class="pe-req" title="Obavezno">*</span>}</label>
          {x.key === 'salary_currency' ? (
            <select name={`f_${x.key}`}>{['', 'EUR', 'USD', 'GBP', 'CHF', 'RSD'].map((v) => <option value={v} selected={val(x.key) === v}>{v || '—'}</option>)}</select>
          ) : x.key === 'salary_period' ? (
            <select name={`f_${x.key}`}>{[['', '—'], ['month', 'mesečno'], ['year', 'godišnje'], ['hour', 'po satu']].map(([v, l]) => <option value={v} selected={val(x.key) === v}>{l}</option>)}</select>
          ) : (
            <input name={`f_${x.key}`} value={val(x.key)} inputmode={x.type === 'number' ? 'decimal' : undefined} />
          )}
          <div class="pe-hint">{x.hint}</div>
        </div>
      ))}
    </div>
  );
}

export function ProfileForm({ doc, facts, missing, factMissing, ai = 'claude', action = '/profile/form' }: { doc: ProfileDoc; facts: ProfileFacts; missing?: ProfileCheck[]; factMissing?: string[]; ai?: string; action?: string }) {
  const errs = new Set([...(missing ?? []).map((m) => m.key), ...(factMissing ?? [])]);
  const results = resultItems(doc.fixed.results.body);
  const comps = tagItems(doc.fixed.competencies.body);
  const allMissing = [...(missing ?? []).map((m) => m.label), ...FACT_FIELDS.filter((x) => factMissing?.includes(x.key)).map((x) => x.label)];
  return (
    <form method="post" action={action} class="pe-form" data-profile-form data-full data-ai={ai}>
      {allMissing.length > 0 && (
        <div class="flash err pe-missing"><span>Nije sačuvano. Fali: <b>{allMissing.join(', ')}</b>. Ovo agent koristi za svaku prijavu i proveru oglasa, zato je obavezno.</span></div>
      )}
      <section class="panel pe-sec-f" id="pe-osnovno">
        <div class="pe-h"><h3>Osnovno</h3><TalkButton section="osnovno" label="Osnovno (ime, pozicija, kontakt)" /></div>
        <div class="pe-row">
          <div class={`field${errs.has('name') ? ' pe-err' : ''}`} id="pe-name"><label>Ime i prezime<span class="pe-req">*</span></label><input name="name" value={doc.name} required /></div>
          <div class={`field${errs.has('headline') ? ' pe-err' : ''}`} id="pe-headline">
            <label>Naziv pozicije (Headline)<span class="pe-req">*</span></label>
            <input name="headline" value={doc.fixed.headline.body.replace(/\n+/g, ' ')} placeholder="npr. Head of Delivery & Implementation" />
            <input type="hidden" name="t_headline" value={doc.fixed.headline.title} />
          </div>
        </div>
        <div class="field"><label>Lokacija i kontakt (red ispod imena)</label><textarea name="intro" rows={2} class="pe-plain" placeholder="Belgrade, Serbia (CET) · email · LinkedIn">{doc.intro}</textarea></div>
        <Why>Naziv pozicije je ono što recruiter i ATS prvo vide. Piši ga kako ga firme zovu (npr. „Implementation Manager“), ne interni naziv.</Why>
      </section>

      <section class={`panel pe-sec-f${errs.has('summary') ? ' pe-err' : ''}`} id="pe-summary">
        <div class="pe-h"><h3>Ukratko o tebi<span class="pe-req">*</span></h3><TalkButton section="summary" label="Ukratko o tebi" /></div>
        <input type="hidden" name="t_summary" value={doc.fixed.summary.title} />
        <Rich name="summary" md={doc.fixed.summary.body} rows={4} ph="2–3 rečenice: šta radiš, u kojoj oblasti, i najjači rezultat." />
        <Why>Iz ovoga agent piše uvod u cover letteru. 2–3 rečenice, prvo lice, sa jednim brojem.</Why>
      </section>

      <section class={`panel pe-sec-f${errs.has('results') ? ' pe-err' : ''}`} id="pe-results">
        <div class="pe-h"><h3>Ključni rezultati<span class="pe-req">*</span></h3><TalkButton section="results" label="Ključni rezultati" /></div>
        <input type="hidden" name="t_results" value={doc.fixed.results.title} />
        <div class="pe-list" data-list="results" data-ph="npr. Cut standard implementation time by 50% by introducing a deployment playbook.">
          {(results.length ? results : ['', '']).map((r) => (
            <div class="pe-li"><textarea name="results" rows={2}>{r}</textarea><button type="button" class="pe-x" aria-label="Ukloni"><Icon n="x" /></button></div>
          ))}
          <button type="button" class="btn btn-line btn-sm" data-add>Dodaj rezultat</button>
        </div>
        <Why>Najvažniji deo profila. Agent ih prepisuje <b>doslovno</b> u CV, cover letter i odgovore, pa ih napiši tačno kako želiš da stoje, sa brojevima (%, ljudi, vreme, novac). Bar 2.</Why>
      </section>

      <section class={`panel pe-sec-f${errs.has('competencies') ? ' pe-err' : ''}`} id="pe-comp">
        <div class="pe-h"><h3>Ključne kompetencije</h3><TalkButton section="competencies" label="Ključne kompetencije" /></div>
        <input type="hidden" name="t_competencies" value={doc.fixed.competencies.title} />
        <div class="pe-tagbox" data-tagbox>
          <div class="pe-tags">{comps.map((t) => <span class="pe-tag" data-v={t}>{t}<button type="button" aria-label={`Ukloni ${t}`}>×</button></span>)}</div>
          <input type="text" placeholder="Ukucaj i pritisni Enter" />
          <input type="hidden" name="competencies" value={comps.join('; ')} />
        </div>
        <Why>Oglasi se porede sa ovim i sa CV-om. 8–15 oblasti u kojima si jak (npr. „SaaS Implementation“, „Team Leadership“).</Why>
      </section>

      <section class="panel pe-sec-f" id="pe-tools">
        <div class="pe-h"><h3>Alati i veštine</h3><TalkButton section="tools" label="Alati i veštine" /></div>
        <input type="hidden" name="t_tools" value={doc.fixed.tools.title} />
        <Rich name="tools" md={doc.fixed.tools.body} rows={3} ph="Jira, Salesforce, SQL…" />
        <Why>Alati su često obavezan zahtev u oglasu. Ako alat ne piše ovde ili u CV-u, izveštaj o rupama ga vodi kao „nemaš“.</Why>
      </section>

      <section class="panel pe-sec-f" id="uslovi">
        <div class="pe-h"><h3>Uslovi</h3><TalkButton section="uslovi" label="Uslovi" /></div>
        <FactsFields f={facts} errors={new Set(factMissing ?? [])} />
        <Why>Na ovome kandidati najčešće automatski ispadaju: lokacija, radna dozvola, jezik, plata. Agent ih proverava za svaki oglas i koristi kao odgovore u formama prijave.</Why>
      </section>

      <div class="pe-others">
        <div class="pe-oh">Ostale sekcije <span class="faint">(iskustvo, obrazovanje, sertifikati, pravila za agenta…)</span></div>
        {doc.other.map((s) => (
          <section class="panel pe-sec">
            <div class="pe-h">
              <input name="sec_title" value={s.title} class="pe-title" aria-label="Naslov sekcije" />
              <span class="pe-h-a"><TalkButton section={`sec:${s.title}`} label={s.title} /><button type="button" class="pe-x" data-del-section aria-label="Ukloni sekciju"><Icon n="x" /></button></span>
            </div>
            <Rich name="sec_body" md={s.body} rows={4} />
          </section>
        ))}
        <button type="button" class="btn btn-line btn-sm" data-add-section>Nova sekcija</button>
        <template data-section-tpl>
          <section class="panel pe-sec">
            <div class="pe-h"><input name="sec_title" placeholder="Naslov, npr. Education" class="pe-title" /><button type="button" class="pe-x" data-del-section aria-label="Ukloni sekciju"><Icon n="x" /></button></div>
            <Rich name="sec_body" md="" rows={4} />
          </section>
        </template>
      </div>

      <div class="pe-actions">
        <a href="/profile" class="btn btn-line">Otkaži</a>
        <a href="/profile?edit=md" class="faint pe-mdlink">Markdown (napredno)</a>
        <button type="submit" class="btn btn-solid">Sačuvaj profil</button>
      </div>
      <script src="/profile-edit.js" defer></script>
      <script src="/talk.js" defer></script>
    </form>
  );
}

type Body = Record<string, string | File | (string | File)[]>;
const one = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : v == null ? '' : String(v)).replace(/\r\n/g, '\n');
const many = (v: unknown) => (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x).replace(/\r\n/g, '\n'));

/** Forma → profil (Markdown) i uslovi. */
export function readProfileForm(b: Body, prev: ProfileDoc): { doc: ProfileDoc; facts: ProfileFacts; md: string } {
  const title = (k: string, fb: string) => one(b[`t_${k}`]).trim() || fb;
  const fx = FIXED.reduce((o, f) => ({ ...o, [f.key]: f.title }), {} as Record<string, string>);
  const results = many(b.results).map((r) => r.replace(/\s*\n\s*/g, ' ').trim()).filter(Boolean);
  const comps = one(b.competencies).split(';').map((x) => x.trim()).filter(Boolean);
  const titles = many(b.sec_title);
  const bodies = many(b.sec_body);
  const doc: ProfileDoc = {
    name: one(b.name).trim().slice(0, 120),
    intro: one(b.intro).trim().slice(0, 1000),
    fixed: {
      headline: { title: title('headline', fx.headline), body: one(b.headline).trim().slice(0, 200) },
      summary: { title: title('summary', fx.summary), body: one(b.summary).trim().slice(0, 3000) },
      results: { title: title('results', fx.results), body: results.map((r) => `- ${r}`).join('\n') },
      competencies: { title: title('competencies', fx.competencies), body: comps.join('; ') },
      tools: { title: title('tools', fx.tools), body: one(b.tools).trim().slice(0, 3000) },
    },
    other: titles.map((t, i) => ({ title: t.trim().replace(/^#+\s*/, '').slice(0, 120), body: (bodies[i] ?? '').trim().slice(0, 8000) })).filter((s) => s.title && s.body),
  };
  void prev;
  const facts = cleanFacts({ ...Object.fromEntries(FACT_FIELDS.map((f) => [f.key, one(b[`f_${f.key}`])])), work_modes: many(b.f_work_modes) });
  return { doc, facts, md: buildProfileMd(doc) };
}

export function checkProfile(doc: ProfileDoc, facts: ProfileFacts) {
  return { missing: profileMissing(doc), factMissing: missingFacts(facts).map((x) => x.key) };
}
