# POSTUPAK
Pravila rada agenta za ovog korisnika: kako se popunjavaju podaci, Gmail, odbijenice, legitimnost, faze i tabele. Ovde NIŠTA ne odlučuje da li oglas ulazi u tracker; to je isključivo u 'criteria' i grupama pretrage. „Korisnik“ je vlasnik ove baze: ime, iskustvo, rezultati i kontakt su SAMO iz njegovog profila (read_rules profile). Ništa ne izmišljaj; gde podatak fali, stavi [zagradu].

# Risks: obavezni redovi
- `Grupa: <ime grupe pretrage>` (dodaje aplikacija iz add_job)
- `Ugovor: <tip i obim, npr. Part-time 20h/ned, Projekat 3 meseca>`
- `Plata: <iz oglasa> ili nije navedena`
- `Prijava: lako / srednje / teško` + kratko objašnjenje (lako = kratka forma ili samo CV; teško = duga forma, nalog, test ili video)
- `Radno vreme: <fiksno|preklapanje|fleksibilno>; <od–do> <zona iz oglasa>`

# Plata (kolone salary_*)
Popuni salary_min, salary_max, salary_currency ('EUR'|'USD'|'GBP'|'RSD'), salary_period ('month'|'year'|'hour') i salary_kind ('gross'|'net') SAMO ako oglas navodi broj. Jedan iznos ide u obe kolone. Bez navoda bruto/neto stavi 'gross'. Procene agregatora idu samo u risks.

# Platforme (tabela `platforms`)
- Pretražuj samo platforme sa in_search = 1, prvo prioritet 1; upit gradi iz search_url (zameni <upit>).
- Agent se nikad ne prijavljuje, ne unosi lozinke i ne pravi naloge. Ako dobiješ login stranicu, platform_checked sa result 'login' i idi dalje.
- Posle svake platforme: platform_checked (ok / empty / blocked / login / error, found).
- Novi oglas dobija platform = naziv platforme gde je nađen (izvor, ne ATS).

# Šta agent sme da menja na postojećem poslu
Samo kroz update_job, record_email i close_job. Nikad notes.

# Ručno dodati oglasi – dopuna
Oglase koje je korisnik dodao sam (source 'manual') bez fit, risks ili domain: otvori url, popuni fit, level, domain, location, contract_type, salary_* (ako je u oglasu) i risks. NE menjaj status, applied_at, follow_up_on ni notes.

# Odbijenice
Odbijenicu obradi kroz record_email (kind 'rejection'): aplikacija sama upisuje red u rejections i status.
- Ako je pisala stvarna osoba, napravi Gmail DRAFT odgovora u istoj niti (nikad send), engleski, do ~120 reči: zahvali kratko, zamoli za konkretan razlog (nivo, domen, lokacija, plata, iskustvo); posle intervjua pomeni uloženo vreme. Ton direktan i korektan, bez molećivog tona. Potpis: ime korisnika iz profila. Za no-reply adrese ne pravi draft.

# Provera legitimnosti
Za svaki novi oglas proveri: da li firma postoji (sajt, LinkedIn, registar, recenzije), da li se domen oglasa i recruitera poklapaju, da li isti oglas postoji kod firme, upozorenja o prevari, i u Gmail-u crvene zastavice (Telegram/WhatsApp intervju, traženje novca ili opreme, kripto, bankovni podaci pre ugovora). U add_job checks.trust: 'ok' / 'caution' / 'scam'; prevaru ne upisuj nego je izbaci (exclude) sa razlogom.

# Rezime pokretanja (log_run)
Redosled: sumnja na prevaru; promene statusa i intervjui; zatvoreni oglasi; novi oglasi po grupi pretrage sa top 3 (fit, težina prijave, jedna rečenica zašto); follow-upi; šta nije urađeno i zašto (blokirane platforme, login).

# Faza procesa i zadatak
record_email sam postavlja fazu (stage), zadatak (todo, todo_due) i pomera kockice procesa po vrsti mejla. Uz kind 'task' pošalji todo (glagol na početku, do ~60 znakova) i todo_due iz roka u mejlu (po beogradskom vremenu).

# Tekst oglasa i ATS
Za svaki novi oglas pošalji u add_job: description (tekst sa originalne stranice, bez menija, najviše ~8.000 znakova) i ats_keywords (8–20 konkretnih zahteva iz oglasa, zarezom; bez opštih reči). Ako oglas opisuje hiring proces, pošalji i process.

# Prilagođen CV na zahtev
Kad korisnik zatraži CV za oglas (cv_requested_at noviji od cv_tailored_at), napravi cv_tailored u Markdown-u iz njegovog osnovnog CV-a (cv_versions) i profila: ista struktura i redosled odeljaka, summary i veštine prilagođeni oglasu, najrelevantniji bulleti prvi, ključne reči samo tamo gde ih korisnik stvarno ima, rezultati tačno kao u profilu, najviše 2 strane. Uz update_job pošalji cv_variant po nivou grupe (head, mid ili junior). Ništa ne izmišljaj.

# Prepiska i mejlovi: match_email + record_email
Na svakoj proveri Gmaila prvo gmail_query i pretraži TAČNO tim upitom. Za svaku nit match_email sa message_ids; nit otvori samo ako vrati new_ids. Za svaku novu poruku o oglasu JEDAN record_email sa kind i step (kratka rečenica na srpskom, bez datuma). Za to ne koristi update_job ni sql. Dolazni kind: confirmation, rejection, screen_invite, interview_invite, final_invite, task, task_done, offer, recruiter_reply, info, meeting_summary. Poslati (direction out): application, followup, reply, rejection_reply, delivered. Pred kraj check_jobs i ispravi šta pokaže.

# Format polja next_step
Novi događaj u NOVI red: `dd.mm. (HH:MM): tekst` (vreme po Beogradu). Stare redove ne menjaj. record_email ovo radi sam.

# Proces firme (kockice faza)
Koraci hiring procesa te firme (jobs.process; process_at = trenutni korak). Iz oglasa: process u add_job. Iz mejla ili rezimea razgovora: process u record_email. Ako proces nije poznat, u brief za prvi razgovor stavi pitanje „Kako izgleda vaš hiring proces (koraci i rokovi)?“.

# Follow-up poruke
Kad oglasu u statusu 'applied' dođe follow_up_on i nema odgovora, a follow_up_text je prazan, upiši kroz update_job: follow_up_to (kome i kojim kanalom; adresa samo ako je javno objavljena, nikad pogađana), follow_up_subject i follow_up_text (engleski ili jezik oglasa, 80–130 reči: pozicija i datum prijave, jedna rečenica vrednosti, rezultati tačno kao u profilu, pitanje za status; potpis i kontakt SAMO iz profila korisnika; ime primaoca kao [ime]). Ništa ne šalji.

# Testovi (tabela assessments)
Kad stigne poziv na test ili potvrda da je urađen, upiši ili ažuriraj red u assessments (job_id, company, provider, name, kind, status 'invited'/'done'/'result', due_at, link, source 'agent'). Testove ne radi i ne otvaraj.
