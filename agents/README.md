# Agenti (zakazani zadaci u Claude-u)

Kopije promptova za verzionisanje. Kad menjaš prompt zakazanog zadatka, izmeni i ovde.

| Fajl | Zadatak | Gde radi | Model |
|---|---|---|---|
| morning.md | Jutarnji agent za poslove (v2, MCP) – trig_01Qa3VEqC2UANXcwQzdY7Raj | Alexov MacBook (built-in browser), radnim danima 7:43 | podrazumevani |
| gmail-check.md | Jobseeker – brza Gmail provera (v2, MCP) – trig_01TvCAqHAqRyYPSd6t8gFRtG | cloud, ručno ili dugme u aplikaciji | Sonnet |

Oba agenta bazu menjaju samo preko Jobseeker MCP konektora (src/modules/mcp/routes.ts). Pravila (kriterijumi, Postupak, profil, lekcije) su u bazi i čitaju se alatom read_rules.
Stari zadaci (trig_01LHhVjUsDnt7YjLv3T2QYQ9, trig_018XMfyQUMJarDDQMask9FoQ) su ugašeni 09.12.2026, nisu obrisani.
