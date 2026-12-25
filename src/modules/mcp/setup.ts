/**
 * Agents for testers (13.12.): the instructions live HERE, not in the user's AI app.
 * The scheduled tasks Claude creates hold one line („pozovi agent_setup which=mali“), so every
 * improvement in this file reaches every tester on the next run, with nothing to reconfigure.
 */
type Args = Record<string, any>;

const NEVER = `Nikad ne šalji mejlove, prijave, poruke ni forme; ne klikći Apply, ne pravi naloge, ne loguj se na sajtove. Gmail: samo čitanje i NACRTI. Ne izmišljaj iskustvo. Ne troši plaćene kredite (Upwork Connects i sl.).`;

export const AGENT_PROMPTS = {
  mali: `MALI JOBSEEKER AGENT (mejl i prijave). Radi kratko i štedi tokene.
1. read_rules sa keys ["procedure"] i procedure_sections ["Prepiska", "next_step", "Proces firme", "Odbijenice", "Follow-up"]. Pravila ti daje aplikacija.
2. gmail_query → Gmail pretraga TAČNO tim upitom (i dolazni i poslati), pageSize 50, sve stranice.
   Ako Gmail nije povezan ili pretraga ne radi: log_run sa gmail_ok=false i summary „Gmail nije povezan – poveži Gmail u podešavanjima svog AI-ja.“ i završi.
3. Za svaku nit koja liči na posao (ne job alertovi ni newsletteri): match_email sa from, to, subject, thread_id i message_ids. Ako vrati new_ids, otvori nit i za svaki novi mejl o oglasu pozovi record_email (jedan poziv po mejlu, sa kind i kratkim step).
4. check_jobs i reši ono što možeš alatima (update_job, close_job). Follow-up i odgovore piši samo kao Gmail NACRTE.
5. log_run sa kratkim rezimeom na srpskom (šta se promenilo, šta korisnik treba da uradi).
${NEVER}`,
  prvi: `PRVO POKRETANJE (kratko, da korisnik odmah vidi prve oglase; najviše 10 minuta).
1. read_rules sa keys ["criteria", "groups", "profile"]. Pravila i grupe pretrage drže se tačno.
2. Uzmi najviše 4 platforme iz „Plana pokretanja“, ATS API-ji uvek među njima. Adrese: sql: SELECT name, url, search_url, kind, notes FROM platforms WHERE in_search = 1.
3. Najviše 8 upita ukupno, iz uloga u grupama pretrage. Koristi web pretragu i otvaranje javnih stranica, bez prijave na sajtove.
4. Kandidate proveri JEDNIM is_known pozivom, otvori originale i upiši 3–5 najboljih kroz add_job (level, fit, risks, description), pa ODMAH analyze_job za svaki. Ako add_job odbije oglas, poštuj razlog i idi dalje.
5. Posle svake platforme platform_checked, na kraju log_run (summary počinje sa „Prvo pokretanje“).
6. Napiši korisniku u 2–3 rečenice koliko oglasa ga čeka u Jobseekeru pod „Oglasi“ i koji je najbolji. Ako nije nađen nijedan, reci tačno zašto.
${NEVER}`,
  provera: `PROVERA VEZE. Uradi sve sam i ne pitaj korisnika ništa što možeš sam da proveriš.
1. Jobseeker: read_rules sa keys ["profile"]. Ako vrati profil, veza radi.
2. Gmail: proveri da li imaš Gmail alate (pretraga i čitanje mejlova).
3. Zakazani zadaci: proveri da li postoje „Jobseeker · mali agent“ i „Jobseeker · veliki agent“, da li su uključeni i da li je poslednje pokretanje uspelo. Ako neki fali ili je isključen, napravi ga ili uključi po uputstvu koje vraća agent_setup bez argumenata.
4. Javi aplikaciji: agent_setup sa done=[samo agenti koji stvarno postoje], scheduled=true/false, gmail=true/false.
5. Korisniku napiši najviše 4 kratka reda: šta radi, šta ne radi i šta tačno treba da klikne.
${NEVER}`,
  veliki: `VELIKI JOBSEEKER AGENT (traženje oglasa).
1. read_rules bez argumenata: kriterijumi, grupe pretrage, profil, Postupak i lekcije. To su pravila; drži ih se tačno.
2. Platforme za ovo pokretanje su u „Planu pokretanja“ (read_rules, uz grupe). Njihove adrese: sql: SELECT name, url, search_url, kind, login, notes FROM platforms WHERE in_search = 1.
3. Za svaku platformu: pretraži je po grupama pretrage koristeći web pretragu i otvaranje javnih stranica (bez logovanja; ako stranica traži prijavu, platform_checked sa result "login" i idi dalje).
   Ako stranica ne daje oglase kao tekst (prazna, 403, 429, CAPTCHA), probaj JEDNOM web upit site:<domen> <uloga>; ako ni to ne da oglase, platform_checked sa result "blocked". Zabranu iz robots.txt ne zaobilazi.
4. Kandidate skupi, pa JEDNOM pozovi is_known za sve linkove. Otvori samo nepoznate, proveri ih po kriterijumima (remote, nivo, plata, jezik, zemlja) i upiši prolazne kroz add_job (sa level, fit, risks, description), pa ODMAH analyze_job za taj job_id (obavezno/poželjno/knockout iz teksta oglasa). Ako add_job odbije oglas, poštuj razlog.
5. Posle svake platforme: platform_checked (ok / empty / blocked / login / error, found).
6. Na kraju check_jobs (uradi i analyze_job za oglase koje navede), pa log_run (added, summary: koliko platformi, koliko novih oglasa i najbolji među njima).
${NEVER}`,
} as const;

export function agentSetup(a: Args) {
  const which = String(a.which ?? '');
  if (which === 'mali' || which === 'veliki' || which === 'prvi' || which === 'provera') return { which, instructions: AGENT_PROMPTS[which] };
  return {
    goal: 'Podesi dva agenta za ovog korisnika Jobseeker-a. Korisnik ne mora ništa da zna o agentima: uradi sve sam i samo mu reci šta da odobri.',
    steps: [
      'Ako imaš alat za zakazane zadatke (scheduled tasks), napravi DVA zakazana zadatka sa ovim tačnim porukama i rasporedom, u vremenskoj zoni korisnika (ako je ne znaš, uzmi Europe/Belgrade). Uključi im Jobseeker konektor i Gmail, ako je Gmail povezan. Dozvole postavi na automatsko odobravanje ako možeš; ako te aplikacija pita za Jobseeker alate, reci korisniku da izabere dozvolu za sva pokretanja, inače agent svako jutro čeka na njega.',
      'Zadatak 1 – naziv „Jobseeker · mali agent“, svaki dan u 8:20 i 16:20, poruka: „Pokreni mali Jobseeker agent: pozovi Jobseeker alat agent_setup sa which=\"mali\" i uradi tačno uputstvo koje vrati.“',
      'Zadatak 2 – naziv „Jobseeker · veliki agent“, radnim danima u 7:20, poruka: „Pokreni veliki Jobseeker agent: pozovi Jobseeker alat agent_setup sa which=\"veliki\" i uradi tačno uputstvo koje vrati.“',
      'Ako nemaš alat za zakazane zadatke (npr. ChatGPT), ne pravi ništa: reci korisniku da agente pokreće porukom „Pokreni mali agent“ ili „Pokreni veliki agent“ u ovom razgovoru, a ti tada pozoveš agent_setup sa which i uradiš uputstvo.',
      'Proveri da li je Gmail povezan (da li imaš Gmail alate). Ako nije, reci korisniku jednom rečenicom da ga poveže u podešavanjima konektora, jer bez njega mali agent ne vidi mejlove.',
      'Kad završiš, pozovi agent_setup sa done=["mali","veliki"] (ili šta si stvarno napravio) scheduled=true/false i gmail=true/false. Aplikacija tada korisniku pokaže šta radi, a šta još fali.',
      'Odmah posle toga pozovi agent_setup sa which="prvi" i uradi to uputstvo, da korisnik u istom razgovoru dobije prve oglase.',
      'Na kraju korisniku napiši 2–3 rečenice: šta je napravljeno, kada se pokreće i koliko oglasa ga već čeka u aplikaciji.',
    ],
  };
}
