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
   Ako Gmail nije povezan: log_run sa summary „Gmail nije povezan – poveži Gmail u podešavanjima svog AI-ja.“ i završi.
3. Za svaku nit koja liči na posao (ne job alertovi ni newsletteri): match_email sa from, to, subject, thread_id i message_ids. Ako vrati new_ids, otvori nit i za svaki novi mejl o oglasu pozovi record_email (jedan poziv po mejlu, sa kind i kratkim step).
4. check_jobs i reši ono što možeš alatima (update_job, close_job). Follow-up i odgovore piši samo kao Gmail NACRTE.
5. log_run sa kratkim rezimeom na srpskom (šta se promenilo, šta korisnik treba da uradi).
${NEVER}`,
  veliki: `VELIKI JOBSEEKER AGENT (traženje oglasa).
1. read_rules bez argumenata: kriterijumi, grupe pretrage, profil, Postupak i lekcije. To su pravila; drži ih se tačno.
2. sql: SELECT name, url, search_url, kind, login, notes FROM platforms WHERE in_search = 1 ORDER BY COALESCE(last_checked_at, '') LIMIT 12 – uzmi do 12 platformi koje su najduže neproverene.
3. Za svaku platformu: pretraži je po grupama pretrage koristeći web pretragu i otvaranje javnih stranica (bez logovanja; ako stranica traži prijavu, platform_checked sa result "login" i idi dalje).
4. Kandidate skupi, pa JEDNOM pozovi is_known za sve linkove. Otvori samo nepoznate, proveri ih po kriterijumima (remote, nivo, plata, jezik, zemlja) i upiši prolazne kroz add_job (sa level, fit, risks, description). Ako add_job odbije oglas, poštuj razlog.
5. Posle svake platforme: platform_checked (ok / empty / blocked / login / error, found).
6. Na kraju check_jobs, pa log_run (added, summary: koliko platformi, koliko novih oglasa i najbolji među njima).
${NEVER}`,
} as const;

export function agentSetup(a: Args) {
  const which = String(a.which ?? '');
  if (which === 'mali' || which === 'veliki') return { which, instructions: AGENT_PROMPTS[which] };
  return {
    goal: 'Podesi dva agenta za ovog korisnika Jobseeker-a. Korisnik ne mora ništa da zna o agentima: uradi sve sam i samo mu reci šta da odobri.',
    steps: [
      'Ako imaš alat za zakazane zadatke (scheduled tasks), napravi DVA zakazana zadatka sa ovim tačnim porukama i rasporedom, u vremenskoj zoni korisnika (ako je ne znaš, uzmi Europe/Belgrade). Uključi im Jobseeker konektor i Gmail, ako je Gmail povezan.',
      'Zadatak 1 – naziv „Jobseeker · mali agent“, svaki dan u 8:20 i 16:20, poruka: „Pokreni mali Jobseeker agent: pozovi Jobseeker alat agent_setup sa which=\"mali\" i uradi tačno uputstvo koje vrati.“',
      'Zadatak 2 – naziv „Jobseeker · veliki agent“, radnim danima u 7:20, poruka: „Pokreni veliki Jobseeker agent: pozovi Jobseeker alat agent_setup sa which=\"veliki\" i uradi tačno uputstvo koje vrati.“',
      'Ako nemaš alat za zakazane zadatke (npr. ChatGPT), ne pravi ništa: reci korisniku da agente pokreće porukom „Pokreni mali agent“ ili „Pokreni veliki agent“ u ovom razgovoru, a ti tada pozoveš agent_setup sa which i uradiš uputstvo.',
      'Proveri da li je Gmail povezan (da li imaš Gmail alate). Ako nije, reci korisniku jednom rečenicom da ga poveže u podešavanjima konektora, jer bez njega mali agent ne vidi mejlove.',
      'Kad završiš, pozovi agent_setup sa done=["mali","veliki"] (ili šta si stvarno napravio) i scheduled=true/false. Aplikacija tada korisniku pokaže zeleno „Agenti rade“.',
      'Na kraju korisniku napiši 2–3 rečenice: šta je napravljeno, kada se pokreće, i da može odmah da pokrene veliki agent jednom porukom ako želi prve oglase danas.',
    ],
  };
}

/** For testers without their own Postupak: the owner's, minus what is only about him. */
export function testerProcedure(ownerProcedure: string | null | undefined): string {
  const parts = String(ownerProcedure ?? '').split(/\n(?=#{1,3} )/);
  const kept = parts.filter((p) => !/quickbase|loopwrk/i.test(p.split('\n')[0]));
  return `NAPOMENA: Ovaj Postupak je napisan za vlasnika aplikacije (Alex). Za tebe „Alex“ znači korisnika ove baze (vidi profile). Lična pravila o Alexovim rezultatima, firmi i platformama ne važe; važe kriterijumi i profil ovog korisnika.\n\n${kept.join('\n')}`;
}
