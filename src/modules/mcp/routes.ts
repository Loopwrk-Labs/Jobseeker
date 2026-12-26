/**
 * Jobseeker MCP server (Faza 2).
 *
 * The agent talks to Jobseeker through these tools instead of writing raw SQL into D1
 * through the Cloudflare connector. Each tool works only on the database that owns the
 * secret link (owner or tester), checks the hard filters in code, and can never touch
 * users, sessions, the schema or jobs.notes.
 *
 * Transport: MCP Streamable HTTP, stateless JSON responses (no SSE, no Durable Objects),
 * so every call is one light Worker request (10 ms CPU budget on the Free plan).
 * URL: POST /mcp/<token>, token = app_settings 'mcp_token' of that database.
 */
import { normAgent, agentFromSummary } from '../../lib/agentStats';
import { NEW_STORY, TALK_PART, addProposal, loadTalk, saveTalkPart, storyFields, talkForAgent, waitingNotes } from '../../lib/talkTrack';
import { runPlanText, signedInOnly, type PlanPlatform } from '../../lib/runPlan';
import { Hono } from 'hono';
import type { Env } from '../../types';
import { allDbs } from '../../lib/tenant';
import { todayISO } from '../../lib/format';
import { findGroup, getGroups, groupKey, LEVEL_NAME, LEVEL_RANK } from '../../lib/groups';
import { dbForBearer } from './oauth';
import { agentSetup } from './setup';
import testerProcedureMd from '../../seed/procedure-tester.md';
import { excludeJob, statusSideEffects } from '../jobs/service';
import { validateAnalysis, factsMarkdown, cleanFacts } from '../../lib/gaps';
import { getFacts, saveFacts, invalidateGaps, refreshReport } from '../../lib/gapsStore';
import { parseProfile, buildProfileMd, resultItems, tagItems } from '../../lib/profileDoc';
import { ensureMigrated } from '../../lib/migrate';
import { workFilter } from '../../lib/workmode';
import { KINDS_IN, KINDS_OUT, MailError, checkJobs, cvStats, gmailChecked, gmailQuery, higherActive, levelRank, matchEmail, normCompany, normProcess, normTitle, recordEmail, similarTitle } from './mail';

type Json = Record<string, unknown>;
type Args = Record<string, any>;

const PROTOCOL = '2025-06-18';
const STATUSES = ['review', 'ready', 'applied', 'interview', 'offer', 'rejected'];
const today = () => todayISO(); // Belgrade calendar day, not UTC
const norm = (s: unknown) => String(s ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
const normUrl = (u: unknown) => String(u ?? '').trim().replace(/#.*$/, '').replace(/[?&](utm_[a-z]+|ref|source|gh_src)=[^&]*/gi, '').replace(/\/+$/, '').toLowerCase();
const str = (v: unknown, max = 20000): string | null => {
  const s = v == null ? '' : String(v).trim();
  return s ? s.slice(0, max) : null;
};
const num = (v: unknown): number | null => (v == null || v === '' || Number.isNaN(Number(v)) ? null : Number(v));

class ToolError extends Error {}

// ---------------------------------------------------------------- tool definitions

const TOOLS = [
  {
    name: 'read_rules',
    description:
      'Pravila iz aplikacije: criteria (zajednička pravila i tvrdi filteri), groups (korisnikove grupe pretrage, 1–5, svaka sa imenom, nivoom, ulogama i upitima), procedure (Postupak), profile (profil), lessons (lekcije iz ishoda prijava: šta je donelo odgovor, a šta nije), talk_track (kratki buleti za razgovor: pravila, šta je upisano, priče i iskustvo; samo kad se traži). Za Postupak možeš tražiti samo neke odeljke (procedure_sections: delovi naslova odeljaka), da ne čitaš ceo. Bez argumenata vraća sve.',
    inputSchema: {
      type: 'object',
      properties: {
        keys: { type: 'array', items: { type: 'string', enum: ['criteria', 'groups', 'procedure', 'profile', 'lessons', 'talk_track'] } },
        procedure_sections: { type: 'array', items: { type: 'string' }, description: 'Npr. ["Gmail", "Odbijenice", "Testovi"]. Vraća samo odeljke Postupka čiji naslov sadrži neku od reči.' },
        list_procedure_sections: { type: 'boolean', description: 'Vrati samo spisak naslova odeljaka Postupka.' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_jobs',
    description: 'Kratak spisak oglasa u trackeru (bez opisa). Podrazumevano svi osim odbijenih.',
    inputSchema: {
      type: 'object',
      properties: {
        statuses: { type: 'array', items: { type: 'string', enum: STATUSES } },
        verified_before: { type: 'string', description: 'YYYY-MM-DD: samo oglasi čiji je verified_at stariji (za ponovnu proveru).' },
        limit: { type: 'number' },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'is_known',
    description:
      'Brza provera kandidata pre otvaranja oglasa: da li je link ili firma+pozicija već u trackeru, na listi Izbačenih ili je firma izbačena cela. Prepoznaje i ponovo objavljen oglas (nov link, malo drugačiji naziv). known „similar“ znači da u istoj firmi postoji slična pozicija: otvori oglas i uporedi pre upisa. Pošalji sve kandidate odjednom (do 100). Zamena za učitavanje celih tabela jobs i excluded.',
    inputSchema: {
      type: 'object',
      required: ['items'],
      properties: {
        items: { type: 'array', items: { type: 'object', properties: { url: { type: 'string' }, company: { type: 'string' }, title: { type: 'string' } } } },
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: 'add_job',
    description:
      'Upisuje nov oglas koji si pronašao (status review, source agent, found_at i verified_at = danas). Aplikacija sama odbija duplikate, Izbačene, Toptal, prevaru, fit ispod 5 i oglase koji ne prolaze tvrde filtere iz checks. U checks moraš iskreno da potvrdiš tvrde filtere za taj oglas. Vraća id ili razlog odbijanja.',
    inputSchema: {
      type: 'object',
      required: ['company', 'title', 'url', 'fit', 'group', 'checks'],
      properties: {
        company: { type: 'string' },
        title: { type: 'string' },
        url: { type: 'string', description: 'Link na ORIGINALNI oglas (poslodavac, ATS ili platforma), ne agregator.' },
        level: { type: 'string', enum: ['head', 'mid'], description: 'Nije obavezno: nivo se uvek uzima iz grupe.' },
        fit: { type: 'number', minimum: 1, maximum: 10 },
        group: { type: 'string', description: 'Ime grupe pretrage tačno kao u read_rules (korisnik ima 1–5 svojih grupa). Nivo (level) se uzima iz grupe.' },
        location: { type: 'string' },
        contract_type: { type: 'string' },
        domain: { type: 'string' },
        risks: { type: 'string', description: 'Činjenice i rizici (Markdown). „Grupa: …“ dodaje aplikacija sama.' },
        description: { type: 'string', description: 'Tekst oglasa.' },
        ats_keywords: { type: 'string', description: 'Ključne reči iz oglasa, zarezom.' },
        process: { type: 'array', items: { type: 'string' }, description: 'Koraci hiring procesa ako ih oglas navodi, redom i kratko (npr. Recruiter call, Case study, Intervju sa CEO). Prijava i Ponuda se dodaju same. Izostavi ako oglas ne opisuje proces.' },
        next_step: { type: 'string' },
        platform: { type: 'string', description: 'Naziv platforme iz tabele platforms gde je oglas nađen.' },
        agent: { type: 'string', enum: ['cloud', 'macbook', 'mali', 'other'], description: 'Koji agent radi: cloud (Veliki Agent u cloudu), macbook (Veliki Agent na MacBook-u), mali (Gmail provera), other (sve ostalo, npr. tester).' },
        salary_min: { type: 'number' },
        salary_max: { type: 'number' },
        salary_currency: { type: 'string' },
        salary_period: { type: 'string', enum: ['year', 'month', 'hour', 'day', 'project'] },
        salary_kind: { type: 'string' },
        checks: {
          type: 'object',
          required: ['work_mode', 'serbia', 'fresh', 'original_verified', 'trust'],
          properties: {
            work_mode: { type: 'string', enum: ['remote', 'hybrid', 'onsite'], description: 'Način rada iz oglasa. Aplikacija ga poredi sa načinom rada koji korisnik prihvata (read_rules profile → Uslovi).' },
            local: { type: 'boolean', description: 'Za hybrid/onsite: kancelarija je u korisnikovoj zemlji (i gradu).' },
            relocation: { type: 'boolean', description: 'Oglas nudi relokaciju (preseljenje).' },
            visa_sponsorship: { type: 'boolean', description: 'Oglas nudi vizno sponzorstvo / radnu dozvolu.' },
            fully_remote: { type: 'boolean', description: 'Staro polje; umesto njega šalji work_mode.' },
            serbia: { type: 'string', enum: ['allowed', 'not_mentioned', 'excluded'], description: 'Da li je korisnikova zemlja (Srbija) dozvoljena, nije pomenuta ili je izričito isključena.' },
            fresh: { type: 'boolean', description: 'Otvoren i mlađi od 30 dana (Upwork 7).' },
            original_verified: { type: 'boolean', description: 'Original oglasa je otvoren i potvrđen.' },
            trust: { type: 'string', enum: ['ok', 'caution', 'scam'] },
            indian_market: { type: 'boolean', description: 'Tvrdi filter 7 (indijsko tržište) je ispunjen.' },
            upwork_ok: { type: 'boolean', description: 'Samo za Upwork: plaćanje verifikovano i manje od 20 proposala.' },
          },
        },
      },
    },
  },
  {
    name: 'analyze_job',
    description:
      'Analiza oglasa za izveštaj o rupama (zamena za ATS procenat). Pozovi ODMAH posle add_job za svaki upisan oglas, i za oglase koje check_jobs navede. Pročitaj tekst oglasa i razdvoji: must = obavezni zahtevi (bez kojih oglas ne prolazi; obično „requirements“, „must have“, „you have“), nice = poželjni („nice to have“, „bonus“, „preferred“). Svaki zahtev: text (kratko), kind, terms (1–6 izraza KAKO BI STAJALI U CV-u, npr. ["Salesforce", "CRM"], ne cele rečenice) i quote (kratak citat iz oglasa). Knockout: samo uslovi koji izbacuju kandidata (lokacija/zemlje, vremenska zona, radna dozvola, jezici, plata, tip ugovora, ostalo). Ne izmišljaj: ako oglas nešto ne navodi, izostavi. Korisnikov CV i profil NE upoređuješ ti: to radi aplikacija.',
    inputSchema: {
      type: 'object',
      required: ['job_id', 'must'],
      properties: {
        job_id: { type: 'number' },
        must: { type: 'array', items: { type: 'object', required: ['text', 'kind', 'terms'], properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['skill', 'tool', 'experience', 'domain', 'cert', 'language', 'other'] }, terms: { type: 'array', items: { type: 'string' } }, quote: { type: 'string' } } } },
        nice: { type: 'array', items: { type: 'object', required: ['text', 'kind', 'terms'], properties: { text: { type: 'string' }, kind: { type: 'string', enum: ['skill', 'tool', 'experience', 'domain', 'cert', 'language', 'other'] }, terms: { type: 'array', items: { type: 'string' } }, quote: { type: 'string' } } } },
        years_min: { type: 'number', description: 'Minimum godina iskustva ako oglas navodi.' },
        title: { type: 'string', description: 'Naziv uloge kako ga oglas zove.' },
        level: { type: 'string', description: 'Npr. Head, Senior, Mid, Junior.' },
        posted_at: { type: 'string', description: 'YYYY-MM-DD ako oglas navodi datum objave.' },
        knockout: {
          type: 'object',
          properties: {
            location: { type: 'string', description: 'Npr. „EU/EEA only“, „US“, „Worldwide“, „Europe“.' },
            timezone: { type: 'string', description: 'Npr. „CET ±2“, „4h overlap with US Eastern“.' },
            work_permit: { type: 'string', description: 'Npr. „Right to work in the UK“.' },
            languages: { type: 'array', items: { type: 'string' } },
            salary: { type: 'object', properties: { min: { type: 'number' }, max: { type: 'number' }, currency: { type: 'string' }, period: { type: 'string', enum: ['year', 'month', 'hour', 'day'] } } },
            contract: { type: 'string', description: 'Npr. „Full-time employee“, „B2B contractor“.' },
            other: { type: 'string', description: 'Drugi uslovi koji izbacuju (security clearance, obavezna putovanja…).' },
          },
        },
      },
    },
  },
  {
    name: 'update_profile',
    description:
      'Menja JEDAN deo korisnikovog profila (stranica Profil), kad korisnik to traži, npr. posle dugmeta „Pričaj“. Prvo read_rules keys ["profile"] da vidiš trenutni tekst. Upiši samo ono što je korisnik rekao ili što već piše u profilu: ništa ne izmišljaj, rezultate prepiši tačno kako ih je rekao, i ne briši delove koje nije pomenuo. section: name, intro (red ispod imena: lokacija, kontakt), headline, summary, results (niz rezultata, svaki jedna rečenica sa brojem), competencies (niz kratkih oblasti), tools (tekst), facts (uslovi: location, timezone, work_auth, languages, years, salary_min, salary_currency, salary_period, contract, notice, relocation, work_modes = niz od remote, hybrid, onsite, relocation, visa) talk_track (buleti za razgovor: title = „Uvod“, „Karijera“, „Brojke“ ili „Priča <id>“, content = buleti; prvo read_rules keys ["talk_track"]; kad raspoređuješ snimak OBAVEZNO i note_id, tada je to predlog koji korisnik potvrđuje, a title može biti i „Nova priča“ uz story) ili other (sekcija po naslovu: title + content, npr. Experience, Education). mode: replace (podrazumevano) ili append (dodaje na postojeće; za results i competencies dodaje nove stavke).',
    inputSchema: {
      type: 'object',
      required: ['section'],
      properties: {
        section: { type: 'string', enum: ['name', 'intro', 'headline', 'summary', 'results', 'competencies', 'tools', 'facts', 'talk_track', 'other'] },
        content: { type: 'string', description: 'Tekst (Markdown: **podebljano**, liste sa „- “) za name, intro, headline, summary, tools i other.' },
        items: { type: 'array', items: { type: 'string' }, description: 'Za results i competencies.' },
        title: { type: 'string', description: 'Za other: naslov sekcije (postojeće ili nove).' },
        facts: { type: 'object', description: 'Za facts: samo polja koja menjaš.' },
        mode: { type: 'string', enum: ['replace', 'append'] },
        note_id: { type: 'number', description: 'Za talk_track: broj snimka koji raspoređuješ. Upis je tada predlog i čeka potvrdu korisnika.' },
        story: { type: 'object', description: 'Za talk_track sa note_id: ceo tekst priče { title, tags, situation, task, action, result }.' },
      },
    },
  },
  {
    name: 'update_job',
    description:
      'Menja postojeći oglas. Dozvoljena polja: status, next_step, stage, todo, todo_due, applied_at, follow_up_on, verified_at, title, level, fit, location, contract_type, domain, risks, description, ats_keywords, trust, trust_notes, trust_checked_at, salary_*, cv_tailored (uz njega UVEK i cv_variant: head, mid ili junior – koja verzija predstavljanja je korišćena), process, process_at (indeks koraka), follow_up_to, follow_up_subject, follow_up_text. Nikad notes. updated_at i red u istoriji (event) upisuje aplikacija.',
    inputSchema: {
      type: 'object',
      required: ['job_id', 'set', 'event'],
      properties: {
        job_id: { type: 'number' },
        set: { type: 'object', description: 'Polja i nove vrednosti; null briše vrednost.' },
        event: { type: 'string', description: 'Kratko, na srpskom: šta je promenjeno i zašto (ide u istoriju oglasa).' },
      },
    },
  },
  {
    name: 'close_job',
    description: 'Oglas je zatvoren ili ne prolazi pravila: prebacuje ga u Izbačene (sa kopijom oglasa) i skida iz trackera. Samo za oglase u statusu review ili ready.',
    inputSchema: { type: 'object', required: ['job_id', 'reason'], properties: { job_id: { type: 'number' }, reason: { type: 'string' } } },
  },
  {
    name: 'exclude',
    description: 'Dodaje firmu (title prazan = cela firma) ili firmu+poziciju na listu Izbačenih, sa razlogom. Model ukusa uči iz razloga.',
    inputSchema: {
      type: 'object',
      required: ['company', 'reason'],
      properties: { company: { type: 'string' }, title: { type: 'string' }, url: { type: 'string' }, reason: { type: 'string' }, level: { type: 'string' } },
    },
  },
  {
    name: 'platform_checked',
    description: 'Posle pretrage jedne platforme: upisuje kada je proverena, rezultat, koliko upita je poslato i koliko kandidata je nađeno (pre is_known i filtera). Svaki poziv ide i u istoriju provera (statistika „Agenti i platforme“).',
    inputSchema: {
      type: 'object',
      required: ['name', 'result'],
      properties: {
        name: { type: 'string' },
        result: { type: 'string', enum: ['ok', 'empty', 'blocked', 'error', 'login'] },
        found: { type: 'number', description: 'Broj kandidata nađenih na platformi (pre is_known i filtera).' },
        queries: { type: 'number', description: 'Broj upita (pretraga) poslatih na ovu platformu u ovom pokretanju.' },
        agent: { type: 'string', enum: ['cloud', 'macbook', 'mali', 'other'], description: 'Koji agent radi: cloud (Veliki Agent u cloudu), macbook (Veliki Agent na MacBook-u), mali (Gmail provera), other (sve ostalo, npr. tester).' },
        note: { type: 'string' },
      },
    },
  },
  {
    name: 'add_lesson',
    description:
      'Upisuje jednu kratku lekciju iz ishoda (odbijenica, poziv na intervju, ponuda, tišina): šta je verovatno uticalo, npr. „Delivery uloge u fintechu: 2 od 3 prijave dobile odgovor; naglasak na rezultatu iz implementacije“. Samo činjenice iz podataka, bez nagađanja o Alexu. Agent ih čita na početku svakog pokretanja.',
    inputSchema: { type: 'object', required: ['lesson'], properties: { lesson: { type: 'string' }, job_id: { type: 'number' } } },
  },
  {
    name: 'log_run',
    description: 'Na kraju pokretanja: JEDAN red u dnevnik agenta (agent_runs).',
    inputSchema: {
      type: 'object',
      required: ['summary'],
      properties: {
        added: { type: 'number' }, closed: { type: 'number' }, updated: { type: 'number' }, drafts: { type: 'number' },
        unverified: { type: 'string' }, summary: { type: 'string', description: 'Markdown na srpskom, po formatu iz Postupka.' },
        gmail_ok: { type: 'boolean', description: 'false ako si pozvao gmail_query, a Gmail pretraga nije uspela (nije povezan, greška). Tada sledeće pokretanje ponovo čita isti period.' },
        agent: { type: 'string', enum: ['cloud', 'macbook', 'mali', 'other'], description: 'Koji agent radi: cloud (Veliki Agent u cloudu), macbook (Veliki Agent na MacBook-u), mali (Gmail provera), other (sve ostalo, npr. tester).' },
      },
    },
  },
  {
    name: 'cv_stats',
    description: 'Pre pravljenja prilagođenog CV-a: odziv po verziji CV-a (head, mid, junior): koliko prijava je poslato sa tom verzijom i koliko je stiglo do razgovora.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'agent_setup',
    description: 'Podešavanje i pokretanje Jobseeker agenata. Bez argumenata: uputstvo kako da napraviš mali i veliki agent za korisnika. which="mali" ili "veliki": tačno uputstvo za to pokretanje (uvek ga pozovi na početku zakazanog zadatka); which="prvi": kratko prvo pokretanje; which="provera": provera veze. done=[...], scheduled, gmail: javi aplikaciji šta si napravio i da li imaš Gmail alate.',
    inputSchema: { type: 'object', properties: { which: { type: 'string', enum: ['mali', 'veliki', 'prvi', 'provera'] }, done: { type: 'array', items: { type: 'string' } }, scheduled: { type: 'boolean' }, gmail: { type: 'boolean' } } },
  },
  {
    name: 'gmail_query',
    description: 'PRVI korak Gmail provere: vraća tačan Gmail upit za ovo pokretanje (od prethodnog pokretanja, sa preklapanjem). Ne sastavljaj datume sam.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'match_email',
    description:
      'Pre obrade mejla: koji oglas je u pitanju. Pošalji from, to, subject i thread_id. Vraća match (siguran oglas) ili candidates (izaberi po poziciji iz mejla; ako nisi siguran, preskoči) ili null (mejl nije o oglasu iz baze).',
    inputSchema: {
      type: 'object',
      properties: { from: { type: 'string' }, to: { type: 'array', items: { type: 'string' } }, subject: { type: 'string' }, thread_id: { type: 'string' }, message_ids: { type: 'array', items: { type: 'string' }, description: 'ID-jevi poruka te niti iz rezultata pretrage; vraća new_ids (još neobrađene).' } },
    },
  },
  {
    name: 'record_email',
    description:
      'JEDAN poziv po mejlu o oglasu (dolazni ili Alexov poslat). Upisuje prepisku i, po vrsti mejla (kind), sama menja status i fazu (samo unapred), zadatak, follow-up datume i odgovor na odbijenicu, i dodaje red u Sledeći korak sa vremenom po Beogradu. Isti mejl dvaput ne menja ništa. ' +
      'Dolazni kind: confirmation (potvrda prijave), rejection (odbijenica), screen_invite (HR/recruiter/intro poziv), interview_invite (hiring manager/tim), final_invite (finalni krug/osnivač), task (test, zadatak, video, domaći; pošalji todo i todo_due), task_done (potvrda da je urađeno), offer, recruiter_reply (odgovor bez promene faze), info (ostalo o procesu, npr. „pregledali prijavu“), meeting_summary (Fathom/Calendly rezime: samo prepiska). ' +
      'Poslat (direction out) kind: application (prijava mejlom), followup (Alex pita za status), reply (običan odgovor), rejection_reply (odgovor na odbijenicu), delivered (poslao ono što je traženo; briše zadatak).',
    inputSchema: {
      type: 'object',
      required: ['job_id', 'gmail_id', 'direction', 'sent_at', 'kind', 'step'],
      properties: {
        job_id: { type: 'number' }, gmail_id: { type: 'string', description: 'ID poruke (ne niti).' }, thread_id: { type: 'string' },
        direction: { type: 'string', enum: ['in', 'out'] },
        kind: { type: 'string', enum: [...KINDS_IN, ...KINDS_OUT] },
        step: { type: 'string', description: 'Jedna kratka rečenica na srpskom za Sledeći korak, bez datuma (aplikacija ga dodaje). Npr. „Svetlana poslala poziv za razgovor 12.12. u 10:00“, „Poslao follow-up Svetlani“.' },
        sent_at: { type: 'string', description: 'Datum i vreme poruke, ISO (UTC).' },
        from_name: { type: 'string' }, from_email: { type: 'string' }, to_emails: { type: 'array', items: { type: 'string' } },
        subject: { type: 'string' }, body: { type: 'string', description: 'plaintextBody DOSLOVNO (do 40.000 znakova).' }, attachments: { type: 'array', items: { type: 'string' } },
        todo: { type: 'string', description: 'Samo za dolazne: šta Alex treba da uradi (glagol na početku, do ~60 znakova).' },
        todo_due: { type: 'string', description: 'YYYY-MM-DD po Beogradu, ako mejl daje rok.' },
        process: { type: 'array', items: { type: 'string' }, description: 'Samo kad mejl ili rezime razgovora opisuje korake procesa firme: svi koraci redom, kratko. Prijava i Ponuda se dodaju same.' },
        process_step: { type: 'string', description: 'Opciono: naziv koraka iz procesa firme na koji se mejl odnosi (npr. „Case study“). Bez toga aplikacija bira po vrsti mejla.' },
      },
    },
  },
  {
    name: 'check_jobs',
    description: 'Pred kraj pokretanja, pre log_run: aplikacija traži nelogičnosti u aktivnim oglasima (odbijenica u prepisci a oglas aktivan, zastareo follow-up, dospeo follow-up bez poruke, zadatak posle roka, dupli redovi). Ispravi ih sam.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'sql',
    description:
      'Za sve ostalo što nema poseban alat (emails, interviews, contacts, assessments, rejections, stories, packages…): JEDNA SQL naredba nad tvojom bazom, tekst kroz params (?). Zabranjeno: promena šeme, users/sessions/invites/d1_migrations, kolona jobs.notes, DELETE iz jobs (koristi close_job) i DELETE/UPDATE bez WHERE. Iz app_settings se ne vide tokeni i ključevi, a menja se samo jedan red (WHERE key = ?). Vraća najviše 200 redova.',
    inputSchema: {
      type: 'object',
      required: ['query'],
      properties: { query: { type: 'string' }, params: { type: 'array', items: {} } },
    },
  },
];

// ---------------------------------------------------------------- tools

async function readRules(db: D1Database, a: Args): Promise<string> {
  // Search groups are per user (1–5): 'groups' returns all of them; old keys criteria_head/mid/junior still work.
  const groups = await getGroups(db);
  const groupKeys = groups.map((g) => groupKey(g.id));
  const all = ['criteria', 'groups', 'procedure', 'profile', 'lessons'];
  let wanted: string[] = Array.isArray(a.keys) && a.keys.length ? a.keys.map(String) : all;
  if (wanted.some((k) => /^criteria_/.test(k))) wanted = [...new Set(wanted.map((k) => (/^criteria_/.test(k) ? 'groups' : k)))];
  const keys: string[] = wanted.flatMap((k) => (k === 'groups' ? groupKeys : all.includes(k) ? [k] : []));
  const { results } = await db.prepare(`SELECT key, value FROM app_settings WHERE key IN (${keys.map(() => '?').join(',')})`).bind(...keys).all<{ key: string; value: string }>();
  const byKey = new Map((results ?? []).map((r) => [r.key, r.value]));
  // Testers without their own Postupak get a generic one. Never the owner's: it holds his personal data (phone, career, CV).
  if (keys.includes('procedure') && !byKey.get('procedure')) byKey.set('procedure', testerProcedureMd);
  const out: string[] = [];
  if (wanted.includes('talk_track')) {
    const [t, notes] = await Promise.all([loadTalk(db), waitingNotes(db)]);
    out.push(talkForAgent(t.md, t.profile, t.cv, t.stories, notes));
    if (!keys.length) return out[0];
  }
  for (const k of keys) {
    let v = byKey.get(k) ?? '(prazno)';
    if (k === 'procedure') {
      const parts = v.split(/\n(?=#{1,3} )/);
      if (a.list_procedure_sections) {
        v = parts.map((p) => p.split('\n')[0]).filter((h) => /^#{1,3} /.test(h)).join('\n');
      } else if (Array.isArray(a.procedure_sections) && a.procedure_sections.length) {
        const want = a.procedure_sections.map((s: string) => s.toLowerCase());
        v = parts.filter((p, i) => i === 0 || want.some((w: string) => p.split('\n')[0].toLowerCase().includes(w))).join('\n');
      }
    }
    if (k === 'profile') {
      const fm = factsMarkdown(await getFacts(db));
      if (fm) v = `${v}\n\n${fm}`;
    }
    const g = groups.find((x) => groupKey(x.id) === k);
    out.push(g ? `===== Grupa pretrage: ${g.name} (nivo ${LEVEL_NAME[g.level]}; u add_job: group "${g.name}", level "${g.level === 'head' ? 'head' : 'mid'}") =====\n${v}` : `===== ${k} =====\n${v}`);
  }
  if (wanted.includes('groups')) {
    const { results: plats } = await db
      .prepare(`SELECT p.name, p.priority, p.access, p.account, p.login, p.notes, p.last_checked_at,
          (SELECT max(j.created_at) FROM jobs j WHERE j.platform_id = p.id AND j.source = 'agent') AS last_job
        FROM platforms p WHERE p.in_search = 1 ORDER BY p.priority, p.name`)
      .all<PlanPlatform>();
    const plan = runPlanText(plats ?? []);
    if (plan) out.push(plan);
  }
  return out.join('\n\n');
}

async function listJobs(db: D1Database, a: Args) {
  const st: string[] = Array.isArray(a.statuses) && a.statuses.length ? a.statuses.filter((s: string) => STATUSES.includes(s)) : STATUSES.filter((s) => s !== 'rejected');
  const binds: unknown[] = [...st];
  let where = `status IN (${st.map(() => '?').join(',')})`;
  if (a.verified_before) { where += ' AND (verified_at IS NULL OR verified_at < ?)'; binds.push(String(a.verified_before)); }
  const lim = Math.min(Math.max(Number(a.limit) || 200, 1), 300);
  const { results } = await db
    .prepare(`SELECT id, company, title, status, level, fit, url, source, found_at, verified_at, applied_at, follow_up_on, trust, stage, todo, todo_due,
      cv_requested_at > COALESCE(cv_tailored_at, '') AS cv_requested, follow_up_text IS NOT NULL AS has_follow_up FROM jobs WHERE ${where} ORDER BY id DESC LIMIT ${lim}`)
    .bind(...binds)
    .all();
  return { count: results?.length ?? 0, jobs: results ?? [] };
}

interface KnownRow { id?: number; company: string; title: string | null; url: string | null; status?: string; reason?: string | null }
/**
 * Da li je oglas već viđen. Isti link ili ista firma i pozicija = već viđen, i kad je oglas ponovo objavljen pod novim linkom
 * ili je naziv malo drugačiji („Vexcash AG“ / „Vexcash“, „… (all genders)“). Slična pozicija u istoj firmi = 'similar': agent uporedi.
 */
async function isKnown(db: D1Database, a: Args): Promise<Args[]> {
  const items: Args[] = (Array.isArray(a.items) ? a.items : []).slice(0, 100);
  const [jobs, exc] = await Promise.all([
    db.prepare('SELECT id, company, title, url, status FROM jobs').all<KnownRow>(),
    db.prepare('SELECT company, title, url, reason FROM excluded').all<KnownRow>(),
  ]);
  const index = (rows: KnownRow[]) => {
    const url = new Map<string, KnownRow>(), exact = new Map<string, KnownRow>(), same = new Map<string, KnownRow>(), firm = new Map<string, { t: string; r: KnownRow }[]>();
    for (const r of rows) {
      if (r.url) url.set(normUrl(r.url), r);
      if (!r.title) continue;
      exact.set(`${norm(r.company)}|${norm(r.title)}`, r);
      const f = normCompany(r.company), t = normTitle(r.title);
      if (f && t) { same.set(`${f}|${t}`, r); firm.set(f, [...(firm.get(f) ?? []), { t, r }]); }
    }
    return { url, exact, same, firm };
  };
  const J = index(jobs.results ?? []), E = index(exc.results ?? []);
  const eCompany = new Map((exc.results ?? []).filter((e) => !e.title).map((e) => [norm(e.company), e]));
  return items.map((it) => {
    const u = it.url ? normUrl(it.url) : '';
    if (u && /toptal\.com/.test(u)) return { ...it, known: 'blocked', why: 'Toptal se ne koristi' };
    const named = !!(it.company && it.title), f = named ? normCompany(it.company) : null, t = named ? normTitle(it.title) : '';
    const hit = (x: ReturnType<typeof index>) => (u && x.url.get(u)) || (named && x.exact.get(`${norm(it.company)}|${norm(it.title)}`)) || (f && t && x.same.get(`${f}|${t}`)) || undefined;
    const j = hit(J);
    if (j) return { ...it, known: 'tracker', job_id: j.id, status: j.status };
    const e = hit(E) || (it.company ? eCompany.get(norm(it.company)) : undefined);
    if (e) return { ...it, known: 'excluded', why: e.reason ?? 'bez razloga' };
    if (f && t) {
      const near = [...(J.firm.get(f) ?? []), ...(E.firm.get(f) ?? [])].find((x) => similarTitle(x.t, t))?.r;
      if (near) return { ...it, known: 'similar', ...(near.id ? { job_id: near.id, status: near.status } : { excluded: true }), why: `U istoj firmi već postoji „${near.title}“${near.id ? ` (#${near.id}, ${near.status})` : ` u Izbačenima (${near.reason ?? 'bez razloga'})`}. Otvori oglas i uporedi; ako je isti, ne upisuj ga.` };
    }
    return { ...it, known: 'new' };
  });
}

/** Hard filters that code can check; the rest the agent must confirm in checks. */
function hardFilter(a: Args, modes?: unknown): string | null {
  const c = (a.checks ?? {}) as Args;
  const title = norm(a.title);
  if (/\b(intern|internship|trainee|unpaid)\b/.test(title)) return 'Tvrdi filter 1: intern / trainee / unpaid.';
  const wf = workFilter(c, modes);
  if (wf.reject) return wf.reject;
  if (c.fresh !== true) return 'Tvrdi filter 3: oglas je zatvoren ili stariji od 30 dana (Upwork 7).';
  if (c.original_verified !== true) return 'Tvrdi filter 3: original nije potvrđen. Takav oglas ide u unverified u log_run, ne u tracker.';
  if (/toptal\.com/i.test(String(a.url))) return 'Tvrdi filter 4: Toptal se ne koristi.';
  if (c.trust === 'scam') return 'Tvrdi filter 5: provera legitimnosti je dala scam.';
  if (/upwork\.com/i.test(String(a.url)) && c.upwork_ok !== true) return 'Tvrdi filter 6: Upwork (plaćanje nije verifikovano ili 20+ proposala).';
  if (c.indian_market === true) return 'Tvrdi filter 7: indijsko tržište.';
  if (/^(inr|₹)$/i.test(String(a.salary_currency ?? '').trim()) || /\b\d+(\.\d+)?\s*lpa\b/i.test(`${a.description ?? ''} ${a.risks ?? ''}`)) return 'Tvrdi filter 7: plata u INR/LPA (indijsko tržište).';
  const fit = Number(a.fit);
  if (!(fit >= 5)) return 'Fit ispod 5: ne ide u tracker.';
  return null;
}

async function addJob(db: D1Database, a: Args) {
  for (const k of ['company', 'title', 'url', 'group']) if (!str(a[k])) throw new ToolError(`Fali polje ${k}.`);
  if (!/^https?:\/\//i.test(String(a.url))) throw new ToolError('url mora da počinje sa https://');
  const groups = await getGroups(db);
  const grp = findGroup(groups, String(a.group));
  if (!grp) throw new ToolError(`Nepoznata grupa „${a.group}“. Grupe ovog korisnika: ${groups.map((g) => g.name).join(', ')}.`);
  a.group = grp.name;
  a.level = grp.level === 'head' ? 'head' : 'mid'; // level always follows the group
  const facts = await getFacts(db);
  const rejected = hardFilter(a, facts.work_modes);
  if (rejected) return { added: false, reason: rejected };
  const [known] = await isKnown(db, { items: [{ url: a.url, company: a.company, title: a.title }] });
  if (!['new', 'similar'].includes(known.known)) return { added: false, reason: known.known === 'tracker' ? `Već u trackeru (job_id ${known.job_id}, ${known.status}).` : `Na listi Izbačenih: ${known.why}.` };

  // Never a lower position in a company where Alex already applied higher.
  const hi = await higherActive(db, String(a.company), LEVEL_RANK[grp.level]);
  if (hi) return { added: false, reason: `Već si prijavljen na višu poziciju u ovoj firmi (#${hi.id} ${hi.title}, ${hi.status}); niži oglas se ne upisuje.` };

  const c = a.checks as Args;
  const riskLines = [`Grupa: ${a.group}`];
  const wNote = workFilter(c, facts.work_modes).note;
  if (wNote) riskLines.push(wNote);
  if (c.serbia === 'not_mentioned') riskLines.push('Srbija nepotvrđena');
  if (c.trust === 'caution') riskLines.push('Legitimnost: oprez');
  const risks = [riskLines.join('\n'), str(a.risks)].filter(Boolean).join('\n');
  let fit = Math.round(Number(a.fit));
  if (c.serbia === 'not_mentioned' && fit > 6) fit = 6; // pravilo iz kriterijuma
  const plat = str(a.platform) ? await db.prepare('SELECT id FROM platforms WHERE lower(name) = lower(?) LIMIT 1').bind(String(a.platform)).first<{ id: number }>() : null;
  const d = today();
  const r = await db
    .prepare(
      `INSERT INTO jobs (company, title, level, fit, status, location, contract_type, domain, url, risks, next_step, source, found_at, verified_at,
         salary_min, salary_max, salary_currency, salary_period, salary_kind, trust, trust_checked_at, platform_id, description, ats_keywords, process, process_at, agent)
       VALUES (?, ?, ?, ?, 'review', ?, ?, ?, ?, ?, ?, 'agent', ?, ?, ?, ?, ?, ?, ?, ?, CASE WHEN ? IS NULL THEN NULL ELSE datetime('now') END, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      str(a.company, 200), str(a.title, 300), a.level, fit, str(a.location, 300), str(a.contract_type, 200), str(a.domain, 200), String(a.url).trim(),
      risks, str(a.next_step, 1000), d, d, num(a.salary_min), num(a.salary_max), str(a.salary_currency, 10), str(a.salary_period, 10), str(a.salary_kind, 40),
      c.trust ?? null, c.trust ?? null, plat?.id ?? null, str(a.description, 60000), str(a.ats_keywords, 3000),
      normProcess(a.process)?.join('\n') ?? null, normProcess(a.process) ? 0 : null, normAgent(a.agent),
    )
    .run();
  const id = r.meta.last_row_id as number;
  await db.prepare("INSERT INTO job_events (job_id, actor, body) VALUES (?, 'agent', ?)").bind(id, `Agent je našao oglas (${a.group}, fit ${fit}).`).run();
  return { added: true, job_id: id, fit, note: fit !== Math.round(Number(a.fit)) ? 'Fit spušten na 6: Srbija nije potvrđena.' : undefined, similar: known.known === 'similar' ? `${known.why} Ako jeste isti, odmah close_job sa razlogom „Duplikat, zatvoren“.` : undefined, next: `Sada pozovi analyze_job za job_id ${id} (obavezno/poželjno, knockout).` };
}

const UPDATABLE = new Set([
  'status', 'next_step', 'stage', 'todo', 'todo_due', 'applied_at', 'follow_up_on', 'verified_at', 'title', 'level', 'fit', 'location', 'contract_type', 'domain',
  'risks', 'description', 'ats_keywords', 'trust', 'trust_notes', 'trust_checked_at', 'salary_min', 'salary_max', 'salary_currency', 'salary_period', 'salary_kind',
  'cv_tailored', 'process', 'process_at', 'follow_up_to', 'follow_up_subject', 'follow_up_text',
]);

async function updateJob(db: D1Database, a: Args) {
  const id = Number(a.job_id);
  const set = (a.set ?? {}) as Args;
  const event = str(a.event, 2000);
  if (!id) throw new ToolError('Fali job_id.');
  if (!event) throw new ToolError('Fali event: kratko napiši šta je promenjeno.');
  // cv_variant is not a column: it is kept as a job event, which the CV statistics read.
  let variant: string | null = null;
  if ('cv_variant' in set) {
    variant = String(set.cv_variant);
    if (!['head', 'mid', 'junior'].includes(variant)) throw new ToolError("cv_variant mora biti 'head', 'mid' ili 'junior'.");
    delete set.cv_variant;
  }
  const cols = Object.keys(set);
  if (!cols.length && !variant) throw new ToolError('set je prazan.');
  const bad = cols.filter((k) => !UPDATABLE.has(k));
  if (bad.length) throw new ToolError(`Ova polja ne mogu da se menjaju: ${bad.join(', ')}.`);
  if (set.status != null && !STATUSES.includes(set.status)) throw new ToolError(`Nepoznat status ${set.status}.`);
  const exists = await db.prepare('SELECT id, status FROM jobs WHERE id = ?').bind(id).first();
  if (!exists) throw new ToolError(`Oglas ${id} ne postoji.`);
  const extra: string[] = [];
  if ('cv_tailored' in set) extra.push(set.cv_tailored == null ? 'cv_tailored_at = NULL' : "cv_tailored_at = datetime('now')");
  if ('cv_tailored' in set || 'description' in set || 'ats_keywords' in set) extra.push('ats_score = NULL');
  // process_at is the index of the current step (0 = Prijava), not a timestamp.
  if ('process' in set && !('process_at' in set)) extra.push(set.process == null ? 'process_at = NULL' : 'process_at = COALESCE(process_at, 0)');
  if ('process_at' in set && set.process_at != null && !(Number.isInteger(Number(set.process_at)) && Number(set.process_at) >= 0)) throw new ToolError('process_at mora biti broj koraka (0 = Prijava).');
  const sql = `UPDATE jobs SET ${cols.map((k) => `${k} = ?`).join(', ')}${extra.length ? ', ' + extra.join(', ') : ''}, updated_at = datetime('now') WHERE id = ?`;
  const stmts = [db.prepare("INSERT INTO job_events (job_id, actor, body) VALUES (?, 'agent', ?)").bind(id, event)];
  if (cols.length) stmts.unshift(db.prepare(sql).bind(...cols.map((k) => (set[k] == null || set[k] === '' ? null : set[k])), id));
  if (variant) stmts.push(db.prepare("INSERT INTO job_events (job_id, actor, body) VALUES (?, 'agent', ?)").bind(id, `CV verzija: ${variant}`));
  if (set.status != null && set.status !== (exists as { status?: string }).status) {
    // Same invariants as a manual change; explicit fields in this call still win (they are written first, side effects only fill gaps).
    const fx = statusSideEffects(db, id, String(set.status), 'agent');
    if (set.status === 'rejected' && ('todo' in set || 'follow_up_on' in set)) fx.shift();
    stmts.splice(1, 0, ...fx);
  }
  await db.batch(stmts);
  if ('cv_tailored' in set) await invalidateGaps(db, id);
  return { updated: true, job_id: id, fields: cols, next: 'description' in set ? `Tekst oglasa je promenjen: pozovi analyze_job za job_id ${id}.` : undefined };
}

async function closeJob(db: D1Database, a: Args) {
  const id = Number(a.job_id);
  const reason = str(a.reason, 500);
  if (!id || !reason) throw new ToolError('Trebaju job_id i reason.');
  const j = await db.prepare('SELECT status, title FROM jobs WHERE id = ?').bind(id).first<{ status: string; title: string }>();
  if (!j) throw new ToolError(`Oglas ${id} ne postoji.`);
  if (!['review', 'ready'].includes(j.status)) throw new ToolError(`Oglas je u statusu ${j.status}; close_job je samo za review i ready. Za poslate prijave koristi update_job.`);
  await excludeJob(db, id, reason);
  return { closed: true, job_id: id };
}

async function exclude(db: D1Database, a: Args) {
  const company = str(a.company, 200);
  const reason = str(a.reason, 500);
  if (!company || !reason) throw new ToolError('Trebaju company i reason.');
  const title = str(a.title, 300);
  const dup = await db.prepare('SELECT id FROM excluded WHERE lower(company) = lower(?) AND COALESCE(lower(title), \'\') = COALESCE(lower(?), \'\') LIMIT 1').bind(company, title).first();
  if (dup) return { added: false, reason: 'Već je na listi Izbačenih.' };
  await db.prepare('INSERT INTO excluded (company, title, reason, url, level) VALUES (?, ?, ?, ?, ?)').bind(company, title, reason, str(a.url, 1000), str(a.level, 40)).run();
  return { added: true };
}

async function platformChecked(db: D1Database, a: Args) {
  const p = await db.prepare('SELECT id, access, login, notes FROM platforms WHERE lower(name) = lower(?) LIMIT 1').bind(String(a.name)).first<{ id: number; access: string; login: string; notes: string | null }>();
  if (!p) throw new ToolError(`Platforma „${a.name}“ ne postoji u tabeli platforms (proveri tačan naziv).`);
  const result = String(a.result);
  if (!['ok', 'empty', 'blocked', 'error', 'login'].includes(result)) throw new ToolError("result mora biti ok, empty, blocked, error ili login.");
  const agent = normAgent(a.agent);
  const note = str(a.note, 500) ?? (result === 'login' ? 'Traži prijavu.' : null);
  // A login wall on a public page is a block. On a platform that needs sign-in it is only a skip.
  // (platforms.last_result has no 'login', older CHECK.)
  const stored = result === 'login' && !signedInOnly(p) ? 'blocked' : result;
  const history = db
    .prepare('INSERT INTO platform_checks (agent, platform_id, result, queries, found, note) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(agent, p.id, stored, num(a.queries), num(a.found) ?? 0, note);
  if (result === 'login' && signedInOnly(p)) {
    // Skipping a login wall is not a check: last_result and last_checked_at stay, so the agent that is signed in
    // still searches the platform. Only the MacBook (signed in) can tell that the session has ended.
    const expired = db.prepare("UPDATE platforms SET login = 'expired', updated_at = datetime('now') WHERE id = ? AND login = 'yes'").bind(p.id);
    await db.batch(agent === 'macbook' ? [history, expired] : [history]);
    return { updated: true };
  }
  await db.batch([
    db
      .prepare("UPDATE platforms SET last_checked_at = datetime('now'), last_result = ?, last_found = ?, last_note = COALESCE(?, last_note), updated_at = datetime('now') WHERE id = ?")
      .bind(stored, num(a.found) ?? 0, note, p.id),
    history,
  ]);
  return { updated: true };
}

async function addLesson(db: D1Database, a: Args) {
  const lesson = str(a.lesson, 400);
  if (!lesson) throw new ToolError('Fali lesson.');
  const cur = await db.prepare("SELECT value FROM app_settings WHERE key = 'lessons'").first<{ value: string }>();
  const line = `- ${today()}${a.job_id ? ` (#${Number(a.job_id)})` : ''}: ${lesson.replace(/\n+/g, ' ')}`;
  // keep the newest 40 lines so the agent's context stays small
  const lines = [line, ...(cur?.value ?? '').split('\n').filter((l) => l.trim())].slice(0, 40);
  await db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('lessons', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(lines.join('\n')).run();
  return { saved: true, total: lines.length };
}

async function logRun(db: D1Database, a: Args) {
  const summary = str(a.summary, 20000);
  if (!summary) throw new ToolError('Fali summary.');
  const r = await db
    .prepare('INSERT INTO agent_runs (added, closed, updated, drafts, unverified, summary, agent) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(num(a.added) ?? 0, num(a.closed) ?? 0, num(a.updated) ?? 0, num(a.drafts) ?? 0, str(a.unverified, 5000), summary, normAgent(a.agent) ?? agentFromSummary(summary))
    .run();
  await gmailChecked(db, a.gmail_ok !== false);
  return { logged: true, run_id: r.meta.last_row_id };
}

const FORBIDDEN_TABLES = /\b(users|sessions|invites|d1_migrations|sqlite_master|sqlite_schema|sqlite_temp_master|sqlite_temp_schema|_cf_kv|push_subscriptions)\b/i;
/** app_settings keys that hold credentials: never readable or writable through the free-form tool. */
const SECRET_KEYS = ['oauth_key', 'mcp_token', 'ics_token', 'vapid_keys', 'fathom', 'fire_gmail', 'fire_agent', 'gmail_bridge'];
const SECRET_KEY_RX = new RegExp(`\\b(${SECRET_KEYS.join('|')}|fire_\\w+|oauth_\\w+)\\b`, 'i');
const FORBIDDEN_STMT = /^\s*(create|alter|drop|attach|detach|pragma|vacuum|reindex|analyze|begin|commit|rollback|savepoint|release)\b/i;

/**
 * The statement as the guard sees it: comments removed only where SQLite would see a comment (never inside a
 * quoted string, so '--' cannot hide the rest of the query), identifiers unquoted ("jobs", `jobs`, [jobs], main.jobs).
 */
export function normalizeSql(q: string): string {
  return q
    .replace(/'(?:[^']|'')*'?|"(?:[^"]|"")*"?|`[^`]*`?|\[[^\]]*\]?|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (m) =>
      m.startsWith('--') || m.startsWith('/*') ? ' ' : m.startsWith("'") ? m : m.slice(1, -1))
    .trim().replace(/;\s*$/, '').replace(/\b(main|temp)\s*\.\s*/gi, '');
}

/** app_settings may be changed one row at a time, chosen by a plain key: a literal or ?. `t` has literals emptied. */
function oneSettingRow(t: string): boolean {
  if ((t.match(/\bapp_settings\b/gi) ?? []).length !== 1) return false;
  const plain = "(?:\\?\\d*|'')";
  const setList = '(?:(?!\\b(?:key|where|from|select)\\b)[\\s\\S])+?';
  return [
    `^update(?:\\s+or\\s+\\w+)?\\s+app_settings\\s+set\\s+${setList}\\s*\\bwhere\\s+key\\s*=\\s*${plain}$`,
    `^delete\\s+from\\s+app_settings\\s+where\\s+key\\s*=\\s*${plain}$`,
    `^(?:insert(?:\\s+or\\s+\\w+)?|replace)\\s+into\\s+app_settings\\s*\\(\\s*key\\s*,[^()]*\\)\\s*values\\s*\\(\\s*${plain}\\s*,(?:[^()]|\\((?:[^()]|\\([^()]*\\))*\\))*\\)` +
      `(?:\\s*on\\s+conflict\\s*\\(\\s*key\\s*\\)\\s*do\\s+(?:nothing|update\\s+set\\s+${setList}))?$`,
  ].some((rx) => new RegExp(rx, 'i').test(t));
}

/** Guard for the free-form tool: one statement, no schema, no auth tables, no jobs.notes. */
export function guardSql(q: string): string | null {
  const s = normalizeSql(q);
  if (!s) return 'Prazan upit.';
  if (s.replace(/'(?:[^']|'')*'/g, "''").includes(';')) return 'Samo JEDNA naredba po pozivu.';
  if (FORBIDDEN_STMT.test(s)) return 'Promena šeme i PRAGMA nisu dozvoljeni.';
  if (FORBIDDEN_TABLES.test(s)) return 'Tabele users, sessions, invites, d1_migrations i push_subscriptions nisu dostupne.';
  if (!/^\s*(select|with|insert|update|delete|replace)\b/i.test(s)) return 'Dozvoljeni su SELECT, INSERT, UPDATE, DELETE i REPLACE.';
  const bare = s.replace(/'(?:[^']|'')*'/g, "''"); // string contents emptied, for structural checks
  const writes = !/^select\b/i.test(s) && /\b(insert|update|delete)\b|\breplace\s+into\b/i.test(bare);
  // Checked anywhere in the statement, so a leading CTE (WITH …) cannot hide the real target.
  const isUpd = /\bupdate\s+(or\s+\w+\s+)?jobs\b/i.test(s) || /\b(insert|replace)\s+(or\s+\w+\s+)?into\s+jobs\b/i.test(s);
  if (isUpd && /\bnotes\b/i.test(s.replace(/\btrust_notes\b/gi, ''))) return 'Kolona jobs.notes je samo Alexova.';
  if (/\bdelete\s+from\s+jobs\b/i.test(s)) return 'Za brisanje oglasa koristi close_job.';
  if (/\b(update|delete)\b/i.test(s) && writes) {
    if (!/\bwhere\b/i.test(s)) return 'UPDATE i DELETE moraju imati WHERE.';
    if (/\bwhere\s+(1|true|1\s*=\s*1|'[^']*'\s*=\s*'[^']*')\s*($|\)|order|limit|returning)/i.test(s)) return 'WHERE mora da bira konkretne redove.';
  }
  if (/\bapp_settings\b/i.test(s)) {
    if (SECRET_KEY_RX.test(s)) return 'Ta podešavanja su tajna (tokeni i ključevi) i nisu dostupna.';
    if (writes && !oneSettingRow(bare)) return 'app_settings se menja samo red po red: UPDATE app_settings SET … WHERE key = ?, DELETE FROM app_settings WHERE key = ?, ili INSERT INTO app_settings (key, value) VALUES (?, ?).';
  }
  return null;
}

/** Current secret values, so any query result that carries one (aliased, joined, json_extract…) is masked. */
async function secretValues(db: D1Database): Promise<string[]> {
  const { results } = await db.prepare(`SELECT value FROM app_settings WHERE key IN (${SECRET_KEYS.map(() => '?').join(',')}) OR key LIKE 'fire\\_%' ESCAPE '\\'`).bind(...SECRET_KEYS).all<{ value: string }>();
  const out: string[] = [];
  for (const r of results ?? []) {
    if (!r.value) continue;
    out.push(r.value);
    try { // JSON settings: mask every string inside too (privateKey, apiKey, secret…)
      const walk = (v: unknown): void => { if (typeof v === 'string') out.push(v); else if (v && typeof v === 'object') Object.values(v).forEach(walk); };
      walk(JSON.parse(r.value));
    } catch { /* plain string */ }
  }
  return out.filter((v) => v.length >= 12);
}
export function redactSecrets<T extends Record<string, unknown>>(rows: T[], secrets: string[]): T[] {
  if (!secrets.length) return rows;
  return rows.map((row) => {
    const o: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) o[k] = typeof v === 'string' && v.length >= 12 && secrets.some((sec) => v.includes(sec) || sec.includes(v)) ? '[skriveno]' : v;
    return o as T;
  });
}

/** The same statement without comments; quoted text and identifiers stay as written. */
export function stripComments(q: string): string {
  return q.replace(/'(?:[^']|'')*'?|"(?:[^"]|"")*"?|`[^`]*`?|\[[^\]]*\]?|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/g, (m) => (m.startsWith('--') || m.startsWith('/*') ? ' ' : m)).trim();
}

/**
 * Every read of app_settings goes through a view without the secret rows, so no expression (hex, substr…) can reach them.
 * Expects a statement without comments. Text in single quotes is left alone, except a literal that is exactly
 * 'app_settings': SQLite accepts that as a table name too (FROM 'app_settings'), so it must not slip past.
 */
export function hideSecretRows(q: string): string {
  if (!/app_settings/i.test(q)) return q;
  if (/\bsafe_settings\b/i.test(q)) throw new ToolError('Ime safe_settings je zauzeto; nazovi svoj WITH drugačije.');
  const cte = `safe_settings AS (SELECT key, value, updated_at FROM app_settings WHERE key NOT IN (${SECRET_KEYS.map((k) => `'${k}'`).join(', ')}) AND key NOT LIKE 'fire%' AND key NOT LIKE 'oauth%')`;
  const body = q.replace(/'(?:[^']|'')*'|(?:\b(?:main|temp)\s*\.\s*)?app_settings/gi, (m) => (m.startsWith("'") ? (m.toLowerCase() === "'app_settings'" ? 'safe_settings' : m) : 'safe_settings'));
  const m = body.match(/^\s*with(\s+recursive)?\s+/i);
  return m ? `WITH${m[1] ?? ''} ${cte}, ${body.slice(m[0].length)}` : `WITH ${cte} ${body}`;
}

async function runSql(db: D1Database, a: Args) {
  const raw = String(a.query ?? '');
  const why = guardSql(raw);
  const q = stripComments(raw); // a leading comment must not turn a SELECT into a write without rows
  if (why) throw new ToolError(why);
  const params = Array.isArray(a.params) ? a.params.map((p: unknown) => (p === undefined ? null : typeof p === 'object' && p !== null ? JSON.stringify(p) : p)) : [];
  if (/\bapp_settings\b/i.test(q) && params.some((p: unknown) => typeof p === 'string' && SECRET_KEY_RX.test(p))) throw new ToolError('Ta podešavanja su tajna (tokeni i ključevi) i nisu dostupna.');
  if (/^\s*(select|with)\b/i.test(q)) {
    const { results } = await db.prepare(hideSecretRows(q)).bind(...params).all();
    const rows = redactSecrets(results ?? [], await secretValues(db));
    return { rows: rows.slice(0, 200), truncated: rows.length > 200 ? `Prikazano 200 od ${rows.length}; suzi upit.` : undefined };
  }
  const r = await db.prepare(q).bind(...params).run();
  return { changes: r.meta.changes, last_row_id: r.meta.last_row_id };
}

async function updateProfile(db: D1Database, a: Args) {
  const section = String(a.section ?? '');
  const append = a.mode === 'append';
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'profile'").first<{ value: string }>();
  const doc = parseProfile(row?.value ?? '# Profil\n');
  const text = (max: number) => {
    const t = String(a.content ?? '').replace(/\r\n/g, '\n').trim();
    if (!t) throw new ToolError('Fali content.');
    return t.slice(0, max);
  };
  const items = (max: number) => {
    const v = (Array.isArray(a.items) ? a.items : String(a.content ?? '').split('\n')).map((x: unknown) => String(x).replace(/^[-*•]\s+/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, max);
    if (!v.length) throw new ToolError('Fali items (niz stavki).');
    return v as string[];
  };
  let changed = '';
  if (section === 'talk_track') {
    const title = String(a.title ?? '').replace(/^#+\s*/, '').trim();
    const note = Number(a.note_id ?? 0), fresh = NEW_STORY.test(title);
    if (fresh && !note) throw new ToolError('„Nova priča“ ide samo uz note_id (broj snimka).');
    if (!fresh && !TALK_PART.test(title)) throw new ToolError('Za talk_track title mora biti „Uvod“, „Karijera“, „Brojke“, „Priča <id>“ ili, uz note_id, „Nova priča“.');
    const t = await loadTalk(db);
    const id = Number(/\d+/.exec(title)?.[0] ?? 0);
    if (/^pri/i.test(title) && !t.stories.some((x) => x.id === id)) throw new ToolError(`Priča ${id} ne postoji.`);
    if (note) {
      if (!(await db.prepare("SELECT 1 AS x FROM stories WHERE id = ? AND status = 'draft'").bind(note).first())) throw new ToolError(`Snimak ${note} ne postoji ili je već raspoređen.`);
      const story = storyFields(a.story);
      if (fresh && (!story.title || !(story.situation || story.task || story.action || story.result))) throw new ToolError('Za „Nova priča“ treba story sa title i tekstom (situation, task, action, result).');
      await addProposal(db, { note, part: title, body: text(6000), ...(Object.keys(story).length ? { story } : {}) });
      return { saved: true, proposal: true, section, title, note: 'Ovo je predlog. Kad pošalješ sve delove, reci korisniku da ga potvrdi u Jobseeker-u (Ja → Talk track).' };
    }
    if (!(await saveTalkPart(db, title, text(4000)))) throw new ToolError('Upis nije prošao, pokušaj ponovo samo za ovaj deo.');
    return { saved: true, section, title, note: 'Kad upišeš sve delove, reci korisniku da otvori Ja → Talk track.' };
  }
  if (section === 'facts') {
    if (!a.facts || typeof a.facts !== 'object') throw new ToolError('Fali facts (objekat sa poljima koja menjaš).');
    const cur = await getFacts(db);
    const next = { ...cur, ...cleanFacts({ ...cur, ...(a.facts as Args) }) };
    await saveFacts(db, next);
    return { saved: true, section, facts: next };
  }
  if (section === 'name') { doc.name = text(120).replace(/\n+/g, ' '); changed = doc.name; }
  else if (section === 'intro') { doc.intro = append && doc.intro ? `${doc.intro}\n${text(600)}` : text(600); changed = doc.intro; }
  else if (section === 'headline') { doc.fixed.headline.body = text(200).replace(/\n+/g, ' '); changed = doc.fixed.headline.body; }
  else if (section === 'summary' || section === 'tools') {
    const f = doc.fixed[section];
    f.body = append && f.body ? `${f.body}\n\n${text(3000)}` : text(3000);
    changed = f.body;
  } else if (section === 'results') {
    const prev = append ? resultItems(doc.fixed.results.body) : [];
    doc.fixed.results.body = [...prev, ...items(12)].map((r) => `- ${r}`).join('\n');
    changed = doc.fixed.results.body;
  } else if (section === 'competencies') {
    const prev = append ? tagItems(doc.fixed.competencies.body) : [];
    doc.fixed.competencies.body = [...new Set([...prev, ...items(30)])].join('; ');
    changed = doc.fixed.competencies.body;
  } else if (section === 'other') {
    const title = String(a.title ?? '').replace(/^#+\s*/, '').trim().slice(0, 120);
    if (!title) throw new ToolError('Za other treba title (naslov sekcije).');
    const ex = doc.other.find((x) => x.title.toLowerCase() === title.toLowerCase());
    if (ex) ex.body = append && ex.body ? `${ex.body}\n${text(8000)}` : text(8000);
    else doc.other.push({ title, body: text(8000) });
    changed = (ex ?? doc.other[doc.other.length - 1]).body;
  } else throw new ToolError('Nepoznata sekcija.');
  await db
    .prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('profile', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(buildProfileMd(doc))
    .run();
  await invalidateGaps(db);
  return { saved: true, section, now: changed, note: 'Reci korisniku kratko šta je upisano i da osveži stranicu Profil.' };
}

async function analyzeJob(db: D1Database, a: Args) {
  const id = Number(a.job_id);
  if (!id) throw new ToolError('Fali job_id.');
  const job = await db.prepare('SELECT id FROM jobs WHERE id = ?').bind(id).first();
  if (!job) throw new ToolError(`Oglas ${id} ne postoji.`);
  const v = validateAnalysis(a);
  if (typeof v === 'string') throw new ToolError(v);
  await db
    .prepare("INSERT INTO job_analysis (job_id, data, source, version, created_at, report_at) VALUES (?, ?, 'agent', 1, datetime('now'), NULL) ON CONFLICT(job_id) DO UPDATE SET data = excluded.data, source = excluded.source, version = job_analysis.version + 1, created_at = excluded.created_at, report_at = NULL")
    .bind(id, JSON.stringify(v))
    .run();
  const r = await refreshReport(db, id).catch(() => null);
  return {
    saved: true, job_id: id, must: v.must.length, nice: v.nice.length,
    report: r ? { obavezno: `${r.mustHave}/${r.mustTotal}`, u_profilu_a_ne_u_cv: r.inProfile, knockout: r.koState } : 'izveštaj će biti izračunat uskoro',
  };
}

const HANDLERS: Record<string, (db: D1Database, a: Args) => Promise<unknown>> = {
  analyze_job: analyzeJob,
  update_profile: updateProfile,
  read_rules: readRules, list_jobs: listJobs, is_known: (db, a) => isKnown(db, a), add_job: addJob, update_job: updateJob, close_job: closeJob,
  exclude, platform_checked: platformChecked, add_lesson: addLesson, log_run: logRun, sql: runSql,
  agent_setup: async (db, a) => {
    if (Array.isArray(a.done)) {
      const v = JSON.stringify({ done: a.done.map(String).slice(0, 4), scheduled: a.scheduled !== false, ...(typeof a.gmail === 'boolean' ? { gmail: a.gmail } : {}), at: new Date().toISOString() });
      await db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('agents_ready', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at").bind(v).run();
      return { saved: true, note: 'Aplikacija sada pokazuje šta radi. Ako je ovo prvo podešavanje, sada uradi agent_setup which="prvi".' };
    }
    return agentSetup(a);
  },
  match_email: matchEmail, record_email: recordEmail, check_jobs: (db) => checkJobs(db), gmail_query: (db) => gmailQuery(db), cv_stats: async (db) => ({ variants: await cvStats(db), note: 'Kad jedna verzija za istu grupu ima bar ~10 prijava i jasno bolji odziv, koristi nju.' }),
};

// ---------------------------------------------------------------- transport

export type RpcCtx = { db: D1Database; key: string; self: string[]; env: Env };
async function selfEmails(env: Env, key: string): Promise<string[]> {
  const { results } = await (env.MAIN ?? env.DB).prepare("SELECT lower(email) AS email FROM users WHERE COALESCE(db, 'DB') = ?").bind(key).all<{ email: string }>().catch(() => ({ results: [] as { email: string }[] }));
  return (results ?? []).map((r) => r.email);
}
async function dbForToken(env: Env, token: string): Promise<RpcCtx | null> {
  if (!/^[A-Za-z0-9_-]{24,}$/.test(token)) return null;
  for (const { db, key } of allDbs(env)) {
    const hit = await db.prepare("SELECT 1 AS x FROM app_settings WHERE key = 'mcp_token' AND value = ?").bind(token).first().catch(() => null);
    if (!hit) continue;
    // Owners of this database: their own addresses must never be used to match a mail to a job.
    return { db, key, self: await selfEmails(env, key), env };
  }
  return null;
}

const rpcError = (id: unknown, code: number, message: string) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

export async function handleRpc(ctx: RpcCtx | D1Database, msg: Json): Promise<Json | null> {
  const cx: RpcCtx = 'prepare' in ctx ? { db: ctx, key: 'DB', self: [], env: {} as Env } : ctx;
  const db = cx.db;
  const id = msg.id;
  const method = String(msg.method ?? '');
  if (id === undefined || id === null) return null; // notification
  if (method === 'initialize') {
    const p = (msg.params ?? {}) as Json;
    return {
      jsonrpc: '2.0', id,
      result: {
        protocolVersion: typeof p.protocolVersion === 'string' ? p.protocolVersion : PROTOCOL,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'jobseeker', version: '1.0.0' },
        instructions: 'Jobseeker: alati za agenta za traženje posla. Ako korisnik traži da podesiš ili pokreneš agente, pozovi agent_setup. Inače počni sa read_rules. Pre otvaranja kandidata pozovi is_known za sve odjednom. Nove oglase upisuj samo kroz add_job, zatvorene kroz close_job, izmene kroz update_job. Gmail: gmail_query daje tačan upit; svaki mejl o oglasu: match_email pa record_email (jedan poziv po mejlu). Posle ishoda prijave add_lesson; pred kraj check_jobs, pa log_run. Nikad ne šalji mejlove ni prijave.',
      },
    };
  }
  if (method === 'ping') return { jsonrpc: '2.0', id, result: {} };
  if (method === 'tools/list') return { jsonrpc: '2.0', id, result: { tools: TOOLS } };
  if (method === 'tools/call') {
    const p = (msg.params ?? {}) as Json;
    const name = String(p.name ?? '');
    const fn = HANDLERS[name];
    if (!fn) return rpcError(id, -32602, `Nepoznat alat ${name}`);
    try {
      const args = { ...((p.arguments ?? {}) as Args) };
      for (const k of Object.keys(args)) if (k.startsWith('_')) delete args[k];
      if (name === 'match_email') args._self = cx.self;
      if (name === 'read_rules' || name === 'agent_setup') args._ctx = cx;
      const out = await fn(db, args);
      const text = typeof out === 'string' ? out : JSON.stringify(out);
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } };
    } catch (e) {
      const text = e instanceof ToolError || e instanceof MailError ? e.message : `Greška: ${e instanceof Error ? e.message : String(e)}`;
      return { jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }], isError: true } };
    }
  }
  return rpcError(id, -32601, `Metoda ${method} nije podržana`);
}

export const mcpRoutes = new Hono<{ Bindings: Env }>();

mcpRoutes.post('/mcp/:token', async (c) => {
  const hit = await dbForToken(c.env, c.req.param('token'));
  if (!hit) return c.json(rpcError(null, -32001, 'Nepoznat ili ugašen link.'), 401);
  return serveRpc(c, hit);
});

// One link for everyone: …/mcp with OAuth (Claude and ChatGPT ask the user to sign in and click „Dozvoli“).
mcpRoutes.post('/mcp', async (c) => {
  const b = await dbForBearer(c.env, c.req.header('authorization'));
  const meta = `${new URL(c.req.url).origin}/.well-known/oauth-protected-resource`;
  if (!b) return c.json(rpcError(null, -32001, 'Potrebna je prijava.'), 401, { 'www-authenticate': `Bearer resource_metadata="${meta}"`, 'access-control-allow-origin': '*', 'access-control-expose-headers': 'www-authenticate' });
  await b.db.prepare("INSERT INTO app_settings (key, value, updated_at) VALUES ('ai_last_call', datetime('now'), datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at WHERE app_settings.updated_at < datetime('now', '-5 minutes')").run().catch(() => null);
  return serveRpc(c, { db: b.db, key: b.key, self: await selfEmails(c.env, b.key), env: c.env });
});
mcpRoutes.get('/mcp', (c) => c.body(null, 405, { Allow: 'POST' }));
mcpRoutes.options('/mcp', (c) => c.body(null, 204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id', 'access-control-allow-methods': 'POST, OPTIONS' }));

async function serveRpc(c: any, hit: RpcCtx) {
  if (hit.key !== 'DB') await ensureMigrated(hit.key, hit.db).catch((e) => console.error('migracija', hit.key, e));
  let body: unknown;
  try { body = await c.req.json(); } catch { return c.json(rpcError(null, -32700, 'Neispravan JSON'), 400); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m: unknown) => handleRpc(hit, m as Json)))).filter(Boolean);
    return out.length ? c.json(out) : c.body(null, 202);
  }
  const res = await handleRpc(hit, body as Json);
  return res ? c.json(res) : c.body(null, 202);
}
// No server-initiated stream: clients that try GET (SSE) get 405, as the spec allows.
mcpRoutes.get('/mcp/:token', (c) => c.body(null, 405, { Allow: 'POST' }));
mcpRoutes.delete('/mcp/:token', (c) => c.body(null, 405, { Allow: 'POST' }));
