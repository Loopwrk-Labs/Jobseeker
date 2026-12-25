import { Mi } from '../views/icon';
// Links that open Claude with a ready-made request. The app cannot start a
// Claude task by itself, so a button opens claude.ai with the message typed
// in; Alex only presses Enter. The same text is copyable as a fallback.

export const DB_LINE =
  'Baza je Cloudflare D1 „jobseeker-db“ (database_id bfde5052-b5ea-42d2-9fce-6cde4978c769), preko Cloudflare konektora. Tekst šalji kroz params, jedna SQL naredba po pozivu sa params. Ne menjaj šemu i ne diraj users/sessions. Nikad ne šalji mejlove ni prijave.';

export const TASKS = {
  gmail: { id: 'trig_01TvCAqHAqRyYPSd6t8gFRtG', name: 'Jobseeker – brza Gmail provera (v2, MCP)' },
  agent: { id: 'trig_01Qa3VEqC2UANXcwQzdY7Raj', name: 'Jutarnji agent za poslove (v2, MCP)' },
};

export function claudeUrl(prompt: string): string {
  return `https://claude.ai/new?q=${encodeURIComponent(prompt)}`;
}

export const PROMPTS = {
  gmail: () => `Pokreni moj zakazani zadatak „${TASKS.gmail.name}“ (${TASKS.gmail.id}) i javi mi kad završi.`,
  agent: (focus?: string) =>
    `Pokreni moj zakazani zadatak „${TASKS.agent.name}“ (${TASKS.agent.id})${focus ? ` sa dodatnom porukom: ${focus}` : ''}.`,
  cv: (id: number) =>
    `Jobseeker: pročitaj CV verziju #${id} (tabela cv_versions, kolona content) i ažuriraj moj profil i kriterijume u app_settings ('profile' i 'criteria'). Profil: iskustvo, rezultati, veštine i obrazovanje, tačno kako piše u CV-u; ne izmišljaj. Kriterijume samo dopuni ako CV otkriva nešto novo (uloge, domeni, alati); postojeća pravila ne briši. Popuni i kolonu focus za tu CV verziju (kada je koristiti). Pokaži mi šta si promenio. ${DB_LINE}`,
  cvFormat: (id: number) =>
    `Jobseeker: sredi CV verziju #${id} (tabela cv_versions, kolona content). Prepiši je u čist Markdown, bez menjanja ili dodavanja činjenica: \`# Ime\`, ispod kontakt i linkovi, pa jedna rečenica titule u **bold**; zatim sekcije \`## Summary\`, \`## Key competencies\` (lista), \`## Experience\` (za svaku ulogu \`### Firma — Mesec GGGG – Mesec GGGG\`, ispod **Naziv uloge**, pa stavke sa „- “), \`## Education\`, i ostale sekcije koje postoje u originalu (Certifications, Languages, Tools…). Spoji prelomljene redove, ukloni duplikate i višak razmaka, ispravi očigledne greške u prelomu teksta. Upiši rezultat nazad u content (jedna UPDATE naredba sa params) i postavi updated_at = datetime('now'). Pokaži mi kratko šta si promenio. ${DB_LINE}`,
  trust: (id: number, company: string) =>
    `Jobseeker: proveri legitimnost firme i oglasa za posao id ${id} (${company}). Pročitaj red iz jobs i kontakte za taj posao, pa proveri na webu: da li firma stvarno postoji (sajt, registracija, LinkedIn stranica i zaposleni, Clutch/Glassdoor/Trustpilot, pominjanje u vestima), koliko je star domen i da li se domen iz oglasa i domen recruitera poklapaju sa firmom, da li isti oglas postoji na sajtu firme, i da li postoje upozorenja o prevari (Reddit, scam liste, upozorenja firme o lažnim recruiterima). Ako postoje mejlovi od njih u mom Gmailu, pročitaj ih i proveri znake prevare: komunikacija preko Telegrama/WhatsAppa, intervju samo preko četa, traženje novca, kupovina opreme, ček, kripto, dokumenta ili bankovni podaci pre ugovora, ponuda bez razgovora. Zatim upiši u jobs: trust ('ok' = firma postoji i ništa sumnjivo; 'caution' = nejasno ili ima žutih signala; 'scam' = jasni znaci prevare), trust_notes (kratak Markdown na srpskom: šta si proverio i našao, sa linkovima, i na šta da pazim), trust_checked_at = datetime('now'), updated_at = datetime('now'), i red u job_events (actor 'agent'). Ne menjaj ništa drugo. ${DB_LINE}`,
  storyDrafts: () =>
    `Sredi moje glasovne STAR beleške u Jobseekeru. Koristi samo Jobseeker konektor. Alatom sql pročitaj: SELECT id, title, raw FROM stories WHERE status = 'draft' (raw je ono što sam ispričao, na srpskom ili engleskom). Za svaku upiši na engleskom kroz sql UPDATE (WHERE id = ?, tekst kroz params): title (kratak), tags (2–4, zarezom), situation, task, action, result, status = 'final', updated_at = datetime('now'). Prvo lice, jasno i kratko, samo ono što sam rekao; gde fali podatak ili broj stavi [zagradu], imena klijenata zameni opisom, raw ne briši. Zatim pozovi read_rules sa keys ["talk_track"] i po tim pravilima upiši kratke bulete za svaku sređenu priču. Na kraju mi napiši koji podaci fale.`,
  talkTrack: () =>
    'Napravi moj Jobseeker talk track: pozovi Jobseeker alat read_rules sa keys ["talk_track"] i uradi tačno po pravilima koja vrati. Napiši sve delove koji fale: Uvod, Karijera, Brojke i bulete za svaku priču. Na kraju mi napiši koji podaci fale u [zagradama].',
  stories: () =>
    `Predloži moje STAR priče u Jobseekeru. Koristi samo Jobseeker konektor. Pozovi read_rules sa keys ["profile", "talk_track"] i alatom sql pročitaj: SELECT question, answer FROM answers LIMIT 100. Napravi priče koje mi fale, najviše 8 ukupno sa postojećim (tim i razvoj ljudi, brži procesi, klijent u krizi, greška i pouka, automatizacija), i upiši ih na engleskom kroz sql: INSERT INTO stories (title, tags, situation, task, action, result, source, status) VALUES (?, ?, ?, ?, ?, ?, 'agent', 'final'). Samo činjenice iz profila, CV-a i mojih odgovora; gde fali detalj ili broj stavi [zagradu]. Postojeće priče ne diraj. Zatim po pravilima iz talk_track upiši kratke bulete za svaku novu priču. Na kraju mi napiši šta treba da dopunim.`,
  answersImport: () =>
    `Jobseeker: prođi kroz packages.answers svih poslova i izvuci pojedinačna pitanja i odgovore u tabelu answers (question, answer, tags, job_id, company, source='agent'). Preskoči duplikate (isto pitanje i isti odgovor). Javi koliko si dodao. ${DB_LINE}`,
  salary: (jobId: number, company: string, title: string) =>
    `Jobseeker: procena plate za poziciju „${title}“ u firmi ${company} (posao #${jobId}), remote rad iz Srbije. Prati odeljak „Procena plate“ u Postupku (app_settings 'procedure'): odredi grupu uloge, iskoristi market_bands ako je mlađa od 30 dana ili istraži i upiši novu (Levels.fyi, Glassdoor, Payscale, Himalayas, oglasi sa istom ulogom i nivoom koji imaju platu), pa upiši salary_research za job_id=${jobId}: market_min, market_max, market_currency, market_period, market_kind, floor_amount, target_amount, stretch_amount, confidence, role_group, rationale, expectation_line, market_sources (samo linkovi koje si stvarno otvorio), a ako oglas ima platu i counter_amount i counter_text. Napiši mi i kratko obrazloženje. ${DB_LINE}`,
  analyze: (interviewId: number, company: string) =>
    `Jobseeker: analiziraj moj intervju #${interviewId} u ${company}. Pročitaj interviews, recordings (transcript, summary, action_items) za taj intervju, moj feedback (interview_feedback), posao (jobs) i paket (packages). Upiši u recordings.analysis (za taj interview_id) Markdown na srpskom sa delovima: **Kako sam se pokazao** (konkretno, sa citatima iz transkripta), **Šta da popravim**, **Pitanja koja su postavili** (i kratko kako sam odgovorio), **Signali o firmi i intervjueru** (uporedi sa mojim feedbackom), **Sledeći koraci**. Zatim dodaj u tabelu answers svako važno pitanje sa boljim odgovorom na engleskom (source='agent', job_id, company), bez duplikata, i predloži mi izmene STAR priča (stories) ako vidiš bolji primer. Rezultate piši kao u profilu; ništa ne izmišljaj. ${DB_LINE}`,
  prep: (jobId: number, company: string, title: string) =>
    `Jobseeker: pripremi me za intervju za „${title}“ u ${company} (posao #${jobId}). Pročitaj posao, paket, intervjue (interviews) i kontakte (contacts) iz baze, istraži firmu na webu, pa mi daj: 5 verovatnih pitanja sa predlogom odgovora iz mojih STAR priča (stories), 3 pitanja koja ja treba da postavim i šta da istaknem. Ništa ne upisuj osim ako te zamolim. ${DB_LINE}`,
  /** Outreach to a hiring manager / recruiter: Gmail DRAFT only, never sent. */
  outreach: (d: { company: string; title: string; url: string | null; people: string[] }) =>
    [
      `Napiši kratku outreach poruku (na engleskom) za poziciju „${d.title}“ u firmi ${d.company}${d.url ? ` (oglas: ${d.url})` : ''}.`,
      d.people.length ? `Ljudi iz te firme koje već znam ili sa kojima sam se dopisivao: ${d.people.slice(0, 8).join('; ')}. Ako je neko od njih pravi primalac (hiring manager, recruiter ili neko ko može da me preporuči), piši njemu i pomeni vezu.` : 'Nemam poznanike u firmi: pronađi javno objavljen mejl hiring managera ili recruitera (oglas, sajt firme). Ne pogađaj adrese i ne koristi LinkedIn.',
      'Poruka: 90–130 reči, konkretna, bez laskanja. Jedna rečenica zašto baš ta firma, dve o tome šta donosim (samo činjenice iz mog profila u Jobseeker-u, rezultate tačno kako su napisani u profilu), i jasan, mali zahtev (kratak razgovor ili preporuka). Ne pominji Loopwrk.',
      'Ako imaš Gmail, napravi NACRT (draft) mejla; nikad ga ne šalji. Ako imaš Jobseeker konektor, pročitaj profil (read_rules profile) i upiši u istoriju oglasa da je outreach nacrt napravljen. Na kraju mi pokaži tekst i kome ide.',
    ].join('\n\n'),
  /** Recruiter-style CV review: self-contained, the CV text is in the prompt. */
  cvReview: (name: string, cv: string) =>
    [
      `Pregledaj moj CV („${name}“) kao iskusan tech recruiter koji ima 30 sekundi po CV-u. Odgovori na srpskom.`,
      'Daj: (1) prvi utisak u 2 rečenice; (2) 5 najvećih problema po važnosti: rezultati bez brojki, ponavljanja, klišei („results-driven“, „team player“…), predugačke stavke, nejasna titula, praznine; za svaki citiraj tačan deo i predloži bolju verziju; (3) šta ATS verovatno ne prepoznaje; (4) šta je najjače i ne treba dirati.',
      'Ne izmišljaj iskustvo ni brojke: gde fali podatak, stavi [zagradu]. Rezultate koji su već precizno napisani ne prepravljaj.',
      `\nCV:\n${cv.length > 7000 ? cv.slice(0, 7000) + ' …' : cv}`,
    ].join('\n'),
  /** Mock interview: self-contained (no database access needed), so it also works in voice mode and for testers. */
  mock: (d: { company: string; title: string; description: string | null; brief: string | null; profile: string | null; stories: string[] }) => {
    const cut = (t: string | null, n: number) => (t ? (t.length > n ? t.slice(0, n) + ' …' : t) : '');
    return [
      `Vežbaj sa mnom intervju za poziciju „${d.title}“ u firmi ${d.company}. Ti si recruiter, odnosno hiring manager te firme. Intervju je na engleskom; ocenu i savete na kraju daj na srpskom.`,
      `Pravila: postavljaj JEDNO pitanje i čekaj moj odgovor. Ukupno 6–8 pitanja: 1 uvodno (tell me about yourself), 3–4 bihevioralna vezana za oglas (STAR), 1–2 o ulozi i firmi, 1 o motivaciji ili plati. Posle mog odgovora po potrebi postavi jedno dodatno pitanje, kao pravi intervjuer. Ne hvali me posle svakog odgovora.`,
      `Na kraju: ocena 1–10 za svaki odgovor sa jednom rečenicom zašto, 3 najvažnije stvari za popravku, i bolja verzija mog najslabijeg odgovora (samo od činjenica koje sam rekao ili koje su u profilu ispod, bez izmišljanja).`,
      d.description ? `\nOGLAS:\n${cut(d.description, 2200)}` : '',
      d.brief ? `\nBRIEF O FIRMI:\n${cut(d.brief, 1200)}` : '',
      d.profile ? `\nMOJ PROFIL:\n${cut(d.profile, 1500)}` : '',
      d.stories.length ? `\nMOJE STAR PRIČE (naslovi): ${d.stories.slice(0, 10).join('; ')}` : '',
      `\nPočni prvim pitanjem.`,
    ].filter(Boolean).join('\n');
  },
};

/** A pair of controls: open Claude with the prompt, or copy it. */
export function AskClaude({ prompt, label, solid = false }: { prompt: string; label: string; solid?: boolean }) {
  return (
    <span class="ask-claude">
      <a href={claudeUrl(prompt)} target="_blank" rel="noopener noreferrer" class={`btn ${solid ? 'btn-solid' : 'btn-line'} btn-sm`}>
        {label} ↗
      </a>
      <button type="button" class="btn btn-line btn-sm ask-copy" data-copy-text={prompt} title="Kopiraj poruku za Claude">
        <Mi n="kopiraj" />Kopiraj
      </button>
    </span>
  );
}
