# PRETRAGA: zajednička pravila za sve tri grupe
Pretraga je podeljena na grupe pretrage (1–5, svaka sa svojim imenom i nivoom); agent ih dobija iz read_rules (`groups`). Svaka grupa ima svoje uloge, ocenu, upite i izvore. Ovde su pravila koja važe za sve. Kako se podaci popunjavaju i sve ostalo je u 'procedure' (Postupak).

- Svaki oglas pripada tačno jednoj grupi. Ako odgovara u dva, uzmi viši (Head/Senior pre Mid pre Junior ops/admin).
- U risks upiši činjenicu „Grupa“ sa nazivom grupe (npr. „Grupa: Junior ops/admin“). level: 'head' za Head/Senior, 'mid' za Mid i Junior ops/admin.
- Tip ugovora (full-time, part-time, contract, freelance, fractional, interim, projekat) nije grupa. Svi tipovi su dobrodošli.

# Tvrdi filteri: SAMO ovo izbacuje oglas (važi za sve grupe)
1. Intern, trainee ili unpaid.
2. Srbija je izričito isključena (samo EU/EEA, samo jedna druga zemlja, potrebna radna dozvola u drugoj zemlji) ili se traži relokacija. Hibrid i on-site ne dolaze u obzir ni u kom slučaju: samo potpuno remote.
3. Oglas je zatvoren ili stariji od 30 dana (Upwork: 7 dana). Oglas koji ne može da se potvrdi na originalnoj stranici (poslodavac, ATS ili sama platforma) ne ide u tracker, nego u unverified. Agregatori služe samo za pronalaženje.
4. Firma ili pozicija je u excluded, ili je oglas sa Toptala (Toptal se ne koristi).
5. Provera legitimnosti je dala 'scam'.
6. Upwork: plaćanje klijenta nije verifikovano, ili oglas ima 20 ili više proposala.

**Sve ostalo NE izbacuje oglas.** Ručno dodati oglasi (source 'manual' ili na Alexov zahtev) ne prolaze kroz ove filtere.

# Ocena (fit 1–10): opšta pravila
- **Osnova:** koliko uloga, nivo, domen i lokacija odgovaraju Alexu. Bonusi zavise od grupe (vidi grupu), ukupno najviše +2.
- **Umanjenja**, uvek sa razlogom u risks:
  - Srbija nije pomenuta ni kao dozvoljena ni kao isključena: upiši „Srbija nepotvrđena“, fit najviše 6;
  - Upwork: 15–19 proposala, ili klijent već intervjuiše 3 ili više ljudi ili je već zaposlio na tom oglasu: fit najviše 5.
- **Plata ne utiče ni na ulazak ni na fit**, ni na jednom oglasu i ni na jednoj platformi. Samo se upisuje (kolone salary_* i risks) ako je navedena.
- Fit se NE spušta zbog plate, prekvalifikovanosti, zabrane dodatnog posla, monitoringa, fiksnog radnog vremena ili sastanaka. To se samo beleži u risks.
- U tracker ide sve sa fit 5 ili više. **Kad nisi siguran da li oglas prolazi neko pravilo, upiši ga sa nižim fitom i razlogom u risks; nemoj ga izbaciti.**
- Kod jednakog fita prednost ima oglas sa lakšom prijavom.

# Firme
Svaka tech firma (SaaS, e-commerce, marketplace, healthtech, logistics tech, gaming i dr.), kao i servisne, konsultantske i outsourcing firme, Quickbase partneri i agencije za zapošljavanje, uz obaveznu proveru legitimnosti.

# Izvori: opšta pravila
Koje platforme se pretražuju određuje tabela `platforms` (in_search = 1, vidi Postupak, odeljak Platforme). Svaka grupa ima svoje upite i naglašene izvore.
WebSearch je samo dopuna, jer uglavnom vraća stare i zatvorene oglase. Glavni izvori se pretražuju direktno u browseru:
- **Himalayas API (samo MacBook agent sa browserom; cloud agenti ga preskaču jer je iz clouda blokiran):** https://himalayas.app/jobs/api/search?q=<upit>&country=RS&sort=recent (stranice 1–2). Stranice poslova na Himalayas-u su iza Cloudflare-a, pa original nađi preko ATS-a.
- **ATS API-ji za proveru originala, datuma i pitanja:** Greenhouse (boards-api.greenhouse.io/v1/boards/<firma>/jobs i /jobs/<id>?questions=true), Lever (api.lever.co i api.eu.lever.co/v0/postings/<firma>), Ashby (api.ashbyhq.com/posting-api/job-board/<firma>), Workable (apply.workable.com/api/v2/accounts/<firma>/jobs/<shortcode>), Recruitee (<firma>.recruitee.com/api/offers/), Breezy, Teamtailor, Rippling, applytojob.
- **Infostud:** https://poslovi.infostud.com/oglasi-za-posao?q=<upit>. Oglas na Infostud-u je original ako ga je poslodavac tamo objavio.
- **Feedovi:** We Work Remotely RSS (/categories/<kategorija>.rss), Remote OK API (remoteok.com/api), Working Nomads API (workingnomads.com/api/exposed_jobs/). Remotive API kasni, pa samo kao dopuna.
- **Ostali boardovi i agregatori (za pronalaženje):** remoterocketship.com/country/serbia, jobgether.com/remote-jobs/serbia, dailyremote, remoteanywherejob, Wellfound, EU Remote Jobs, Welcome to the Jungle (Otta), Arc.dev, HelloWorld, Jobicy API (jobicy.com/api/v2/remote-jobs?geo=europe&tag=<upit>), Jobspresso, Remote.co, NoDesk, JustRemote, Remote First Jobs, Startit poslovi. Joberty: samo brz pregled.
- **Braintrust, Contra:** samo remote.
- **Koliko upita (24.12.):** iz kartica grupa oko 30 po pokretanju (Head/Senior 12, Mid 10, Junior 8). Svaki jednom na glavnom izvoru (MacBook: Himalayas; cloud: platforme iz „Plana pokretanja“ koje primaju upit). Na svaku ostalu platformu iz plana po jedan upit (feed se otvori jednom; Upwork po svom pravilu). Od upita iz kartica bar 5 sa „part-time“, „contract“, „freelance“, „fractional“, „project-based“ ili „interim“.

# Preskočeni oglasi u rezimeu
Svako pokretanje u rezimeu navodi do 10 preskočenih oglasa koji su imali odgovarajuću ulogu (bilo koja grupa): firma, pozicija, link i koji tvrdi filter je presudio (broj iz odeljka Tvrdi filteri). Očigledno nebitni oglasi se ne navode. Ako nijedan nije preskočen, napiši to u jednoj rečenici.
