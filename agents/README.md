# Agenti (zakazani zadaci u Claude-u)

Kopije promptova za verzionisanje i za mapu arhitekture (Kako radi → Spatial Architecture).
**Kad menjaš prompt zakazanog zadatka u Claude-u, izmeni i fajl ovde, pa pokreni `npm run graph`.**

| Fajl | Zadatak | Gde radi | Model |
|---|---|---|---|
| veliki-macbook.md | Veliki Agent (MacBook) – trig_01Qa3VEqC2UANXcwQzdY7Raj | Alexov MacBook (built-in browser), uto i čet 7:43 | Opus 5.5 |
| veliki-cloud.md | Veliki Agent (cloud) – trig_01B5VJP91dTxhFiQw34G4owj | cloud, pon, sre i pet 7:20 | Opus 5.5 |
| mali.md | Mali Agent (Gmail) – trig_01TvCAqHAqRyYPSd6t8gFRtG | cloud, ručno ili dugme u aplikaciji | Sonnet 5.5 |

Zaglavlje svakog fajla (frontmatter): `id`, `name`, `type`, `schedule`, `where`, `model`, `variant_of` (koji agent iz `src/modules/mcp/setup.ts` je osnova), `external`, `description`. Skripta `scripts/agent-graph.mjs` iz njih pravi čvorove grafa, a veze ka alatima izvlači iz teksta prompta.

Testeri nemaju ove fajlove: njihov AI (Claude ili ChatGPT) zove `agent_setup`, a uputstva su u `src/modules/mcp/setup.ts` (AGENT_PROMPTS).

Svi agenti bazu menjaju samo preko Jobseeker MCP konektora (`src/modules/mcp/routes.ts`). Pravila (kriterijumi, grupe, Postupak, profil, uslovi, lekcije) su u bazi i čitaju se alatom `read_rules`.
Stari zadaci (trig_01LHhVjUsDnt7YjLv3T2QYQ9, trig_018XMfyQUMJarDDQMask9FoQ) su ugašeni 09.12.2026, nisu obrisani.
