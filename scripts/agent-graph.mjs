#!/usr/bin/env node
// Jobseeker – 3D graf agenata: čita repo i piše public/spatial/graph-data.json.
//   npm run graph            (posle izmene agenata, alata ili prompta)
//
// Izvori (sve se čita iz koda, bez AI-ja):
//   agents/*.md                     – zakazani zadaci (orkestratori), frontmatter + prompt
//   src/modules/mcp/setup.ts        – AGENT_PROMPTS (agenti testera) i agent_setup
//   src/modules/mcp/routes.ts       – MCP alati (TOOLS, HANDLERS) i njihov SQL
//   src/**/*.ts(x)                  – tela funkcija (SQL tabele, app_settings ključevi, pozivi drugih alata)
//   src/index.ts scheduled()        – cron radnici
//   funkcije sa Workers AI pozivom  – AI unutar aplikacije
//   migrations/*.sql                – tabele (samo one sa bar jednom vezom)
// Raspored (x, y, z) računa se ovde, po slojevima (kolone po tipu čvora), pa je prikaz uvek isti i strana ne vrti simulaciju.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { execSync } from 'node:child_process';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const OUT = join(ROOT, 'public/spatial/graph-data.json');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const rel = (abs) => relative(ROOT, abs);

function walk(dir, out = []) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(f) && !/\.d\.ts$/.test(f)) out.push(p);
  }
  return out;
}

// ------------------------------------------------------------------ tela funkcija (globalni indeks)

/** Od pozicije '{' do odgovarajuće '}' (preskače stringove, template literale i komentare dovoljno dobro za ovaj kod). */
function blockAt(src, open) {
  let depth = 0;
  let q = null;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '\\') { i++; continue; }
      if (ch === q) q = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') { q = ch; continue; }
    if (ch === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); if (i < 0) break; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) return src.slice(open, i + 1); }
  }
  return src.slice(open);
}

/** Komentar neposredno iznad pozicije (/** … *\/ ili // redovi). */
function docAbove(src, pos) {
  const before = src.slice(0, pos).replace(/\s*(export\s+)?(async\s+)?$/, '');
  const m = before.match(/\/\*\*([\s\S]*?)\*\/\s*$/) || before.match(/((?:^|\n)\s*\/\/[^\n]*)+\s*$/);
  if (!m) return '';
  return m[0].replace(/^\s*\/\*\*|\*\/\s*$/g, '').split('\n').map((l) => l.replace(/^\s*(\*|\/\/)\s?/, '').trim()).filter(Boolean).join(' ').slice(0, 300);
}

const FILES = walk(join(ROOT, 'src'));
const FN = new Map(); // ime → { body, file, doc }
for (const abs of FILES) {
  const src = readFileSync(abs, 'utf8');
  const rx = /(?:^|\n)\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z0-9_]+)\s*(?:<[^>]*>)?\s*\(/g;
  let m;
  while ((m = rx.exec(src))) {
    const open = src.indexOf('{', src.indexOf(')', m.index + m[0].length - 1));
    if (open < 0) continue;
    if (!FN.has(m[1])) FN.set(m[1], { body: blockAt(src, open), file: rel(abs), doc: docAbove(src, m.index + 1) });
  }
}

/** Telo funkcije + tela funkcija koje zove (do dubine 2), da se vide i pomoćne funkcije. */
function deepBody(name, depth = 2, seen = new Set()) {
  const f = FN.get(name);
  if (!f || seen.has(name)) return '';
  seen.add(name);
  let out = f.body;
  if (depth > 0) for (const [, callee] of f.body.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g)) if (FN.has(callee)) out += '\n' + deepBody(callee, depth - 1, seen);
  return out;
}

// ------------------------------------------------------------------ tabele i ključevi podešavanja

const TABLES = new Set();
for (const f of readdirSync(join(ROOT, 'migrations'))) for (const [, t] of read(`migrations/${f}`).matchAll(/^\s*CREATE TABLE(?: IF NOT EXISTS)?\s+([a-z_]{2,})\s*\(/gm)) TABLES.add(t);
const SKIP_TABLES = new Set(['users', 'sessions', 'invites', 'd1_migrations', 'app_settings']);

function tablesIn(body) {
  const writes = new Set();
  const reads = new Set();
  for (const [, t] of body.matchAll(/\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|UPDATE|DELETE\s+FROM)\s+([a-z_]+)/gi)) if (TABLES.has(t) && !SKIP_TABLES.has(t)) writes.add(t);
  for (const [, t] of body.matchAll(/\b(?:FROM|JOIN)\s+([a-z_]+)/gi)) if (TABLES.has(t) && !SKIP_TABLES.has(t) && !writes.has(t)) reads.add(t);
  return { writes, reads };
}

// Pravila i stanje u app_settings (ono što agent čita kao „pravila“).
const SETTINGS = {
  criteria: { name: 'Kriterijumi (zajednička pravila)', keys: ["'criteria'"] },
  groups: { name: 'Grupe pretrage', keys: ['getGroups', 'search_groups', 'groupKey'] },
  procedure: { name: 'Postupak', keys: ["'procedure'"] },
  profile: { name: 'Profil', keys: ["'profile'"] },
  profile_facts: { name: 'Uslovi (knockout)', keys: ['profile_facts', 'getFacts', 'saveFacts'] },
  lessons: { name: 'Lekcije', keys: ["'lessons'"] },
};
function settingsIn(body) {
  const out = [];
  for (const [id, s] of Object.entries(SETTINGS)) if (s.keys.some((k) => body.includes(k))) out.push(id);
  return out;
}
const writesSettings = (body, id) =>
  (id === 'profile_facts' && /saveFacts\(/.test(body)) ||
  (id === 'lessons' && /'lessons'[\s\S]{0,200}(INSERT|UPDATE)|(INSERT|UPDATE)[\s\S]{0,200}'lessons'/.test(body)) ||
  (id === 'profile' && /INSERT INTO app_settings[^']*'profile'/.test(body));

// ------------------------------------------------------------------ graf

const nodes = new Map();
const edges = [];
const node = (n) => { if (!nodes.has(n.id)) nodes.set(n.id, { metadata: {}, ...n }); return nodes.get(n.id); };
const edge = (source, target, relationType, label) => {
  if (source === target || edges.some((e) => e.source === source && e.target === target && e.relationType === relationType)) return;
  edges.push({ source, target, relationType, label });
};
const excerpt = (t, n = 1500) => (t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + ' …' : t);

// --- MCP alati
const routes = read('src/modules/mcp/routes.ts');
const toolsBlock = routes.slice(routes.indexOf('const TOOLS = ['), routes.indexOf('// ---------------------------------------------------------------- tools'));
const TOOLS = [];
for (const m of toolsBlock.matchAll(/name:\s*'([a-z_]+)',\s*description:\s*((?:'(?:[^'\\]|\\.)*'\s*\+?\s*)+)/g)) {
  const desc = [...m[2].matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((x) => x[1]).join('').replace(/\\'/g, "'");
  TOOLS.push({ name: m[1], desc });
}
const hStart = routes.indexOf('const HANDLERS');
const hBlock = blockAt(routes, routes.indexOf('{', routes.indexOf('=', hStart)));
const toolNames = TOOLS.map((t) => t.name);
for (const t of TOOLS) {
  const keyAt = hBlock.search(new RegExp(`\\b${t.name}\\s*[:,]`));
  let impl = '';
  if (keyAt >= 0) {
    const after = hBlock.slice(keyAt + t.name.length);
    const nextKey = after.search(new RegExp(`\\n\\s*(?:${toolNames.join('|')})\\s*[:,]|,\\s*(?:${toolNames.join('|')})\\s*[:,]`));
    impl = nextKey >= 0 ? after.slice(0, nextKey) : after;
  }
  const fns = [...impl.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)\b/g)].map((x) => x[1]).filter((x) => FN.has(x));
  const body = impl + '\n' + fns.map((f) => deepBody(f)).join('\n');
  const file = fns.length ? FN.get(fns[0]).file : 'src/modules/mcp/routes.ts';
  t.body = body;
  node({
    id: `tool:${t.name}`, name: t.name, type: 'tool', filePath: file,
    description: t.desc.split(/(?<=\.)\s/)[0].slice(0, 220),
    instructions: excerpt(t.desc, 900),
    metadata: { handler: fns[0] ?? null, transport: 'MCP (Worker)' },
  });
}
for (const t of TOOLS) {
  const { writes, reads } = tablesIn(t.body);
  for (const tb of writes) edge(`tool:${t.name}`, `data:${tb}`, 'writes_to', `upisuje u ${tb}`);
  for (const tb of reads) edge(`tool:${t.name}`, `data:${tb}`, 'reads_from', `čita ${tb}`);
  for (const s of settingsIn(t.body)) edge(`tool:${t.name}`, `config:${s}`, writesSettings(t.body, s) ? 'writes_to' : 'reads_from', `${writesSettings(t.body, s) ? 'menja' : 'čita'}: ${SETTINGS[s].name}`);
  // Alat koji u odgovoru traži drugi alat (npr. add_job → „pozovi analyze_job“).
  if (!['read_rules', 'agent_setup', 'sql'].includes(t.name)) for (const other of toolNames) if (other !== t.name && new RegExp(`['\`][^'\`]*\\b${other}\\b[^'\`]*['\`]`).test(t.body) && !/^(sql|read_rules|log_run)$/.test(other)) edge(`tool:${t.name}`, `tool:${other}`, 'triggers', `traži ${other}`);
}

// --- seed šabloni pravila
for (const f of readdirSync(join(ROOT, 'src/seed')).filter((f) => f.endsWith('.md'))) {
  const id = `config:seed-${f.replace('.md', '')}`;
  const txt = read(`src/seed/${f}`);
  node({ id, name: `Šablon: ${f}`, type: 'config', filePath: `src/seed/${f}`, description: (txt.split('\n').find((l) => l.trim() && !l.startsWith('#')) ?? txt.split('\n')[0]).replace(/^#+\s*/, '').slice(0, 200), instructions: excerpt(txt, 900) });
  const target = /procedure/.test(f) ? 'config:procedure' : /common/.test(f) ? 'config:criteria' : 'config:groups';
  edge(id, target, 'template_for', 'početni tekst za nove korisnike');
}

// --- agenti testera (AGENT_PROMPTS) i agent_setup
const setup = read('src/modules/mcp/setup.ts');
const prompts = {};
for (const m of setup.matchAll(/\n\s{2}([a-z]+):\s*`([\s\S]*?)`,/g)) prompts[m[1]] = m[2].replace(/\$\{NEVER\}/g, (setup.match(/const NEVER = `([\s\S]*?)`/) ?? [, ''])[1]);
const AGENT_LABEL = { veliki: 'Veliki agent (oglasi)', mali: 'Mali agent (mejlovi)' };
function linkPrompt(id, text) {
  for (const t of toolNames) if (new RegExp(`\\b${t}\\b`).test(text)) edge(id, `tool:${t}`, 'uses_tool', `koristi ${t}`);
  if (/gmail/i.test(text)) edge(id, 'external:gmail', 'calls_external', 'Gmail: čitanje i nacrti');
  if (/web pretrag|WebSearch|WebFetch|javnih stranica/i.test(text)) edge(id, 'external:web', 'calls_external', 'web pretraga i javne stranice');
  if (/built-in browser|BUILT-IN BROWSER|Claude_Browser/i.test(text)) edge(id, 'external:browser', 'calls_external', 'built-in browser na MacBook-u');
}
for (const [k, text] of Object.entries(prompts)) {
  const id = `agent:${k}`;
  node({
    id, name: AGENT_LABEL[k] ?? k, type: 'agent', filePath: 'src/modules/mcp/setup.ts',
    description: text.split('\n')[0].replace(/^[A-ZČĆŠĐŽ ]+\(/, '(').slice(0, 220),
    instructions: excerpt(text),
    metadata: { model: 'Claude ili ChatGPT korisnika', triggers: [`agent_setup which="${k}"`] },
  });
  linkPrompt(id, text);
}
if (/AGENT_PROMPTS/.test(FN.get('agentSetup')?.body ?? '')) for (const k of Object.keys(prompts)) edge('tool:agent_setup', `agent:${k}`, 'delegates_to', `vraća uputstvo „${k}“`);

// --- orkestratori: zakazani zadaci (agents/*.md)
function frontmatter(txt) {
  const m = txt.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: txt };
  const meta = {};
  for (const l of m[1].split('\n')) {
    const kv = l.match(/^([a-z_]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (/^\[.*\]$/.test(v)) v = v.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean);
    meta[kv[1]] = v;
  }
  return { meta, body: m[2].replace(/<!--[\s\S]*?-->/g, '').trim() };
}
for (const f of readdirSync(join(ROOT, 'agents')).filter((f) => f.endsWith('.md') && f !== 'README.md')) {
  const { meta, body } = frontmatter(read(`agents/${f}`));
  const id = `orchestrator:${f.replace('.md', '')}`;
  node({
    id, name: meta.name ?? f, type: 'orchestrator', filePath: `agents/${f}`,
    description: meta.description ?? body.split('\n')[0],
    instructions: excerpt(body),
    metadata: { model: meta.model ?? null, triggers: [meta.schedule].filter(Boolean), where: meta.where ?? null, scheduledTask: meta.id ?? null },
  });
  if (meta.variant_of) edge(id, `agent:${meta.variant_of}`, 'variant_of', `Alexova verzija agenta „${meta.variant_of}“`);
  linkPrompt(id, body);
}
// Tester: njegov AI (Claude/ChatGPT) pokreće agente preko agent_setup.
const goal = (setup.match(/goal:\s*'([^']*)'/) ?? [, ''])[1];
node({ id: 'orchestrator:tester-ai', name: 'AI testera (Claude / ChatGPT)', type: 'orchestrator', filePath: 'src/modules/mcp/setup.ts', description: goal || 'Korisnikov AI pokreće agente preko agent_setup.', instructions: excerpt(setup.slice(setup.indexOf('steps: ['), setup.indexOf('],', setup.indexOf('steps: [')))), metadata: { model: 'korisnikov nalog', triggers: ['zakazani zadatak (Claude) ili poruka (ChatGPT)'] } });
edge('orchestrator:tester-ai', 'tool:agent_setup', 'uses_tool', 'agent_setup which=mali|veliki');
for (const k of Object.keys(prompts)) edge('orchestrator:tester-ai', `agent:${k}`, 'delegates_to', `pokreće „${k}“`);
if (nodes.has('tool:update_profile')) edge('orchestrator:tester-ai', 'tool:update_profile', 'uses_tool', 'dugme „Pričaj“ na profilu');

// --- spoljni sistemi
for (const [id, name, d] of [
  ['external:gmail', 'Gmail', 'Mejlovi o prijavama: čitanje i nacrti, nikad slanje.'],
  ['external:web', 'Web i platforme', 'Oglasi sa javnih stranica i web pretrage (bez logovanja).'],
  ['external:browser', 'Built-in browser (MacBook)', 'Alexov browser na MacBook-u, samo za MacBook agenta.'],
  ['external:workers-ai', 'Workers AI (Cloudflare)', 'Besplatni modeli na Alexovom Cloudflare nalogu: CV u onboardingu, prevod, model ukusa.'],
]) node({ id, name, type: 'external', filePath: '', description: d, instructions: '' });

// --- cron radnici (src/index.ts scheduled)
const idx = read('src/index.ts');
const schedBody = blockAt(idx, idx.indexOf('{', idx.indexOf('async scheduled(')));
const cron = (read('wrangler.toml').match(/crons\s*=\s*\["([^"]+)"\]/) ?? [, ''])[1];
for (const [, fn] of schedBody.matchAll(/\b([a-z][A-Za-z0-9]*)\s*\(/g)) {
  const f = FN.get(fn);
  if (!f || ['allDbs', 'ensureMigrated'].includes(fn)) continue;
  const id = `worker:${fn}`;
  const body = deepBody(fn);
  node({ id, name: fn, type: 'worker', filePath: f.file, description: f.doc || `Cron radnik ${fn}`, instructions: '', metadata: { triggers: [`cron ${cron}`], where: 'Worker (Free plan, 10 ms CPU)' } });
  const { writes, reads } = tablesIn(body);
  for (const tb of writes) edge(id, `data:${tb}`, 'writes_to', `upisuje u ${tb}`);
  for (const tb of reads) edge(id, `data:${tb}`, 'reads_from', `čita ${tb}`);
  for (const s of settingsIn(body)) edge(id, `config:${s}`, 'reads_from', `čita: ${SETTINGS[s].name}`);
  if (/\bai\.run\(|\bAI\.run\(|\.AI\b/.test(body) && /run\(/.test(body)) edge(id, 'external:workers-ai', 'calls_external', 'Workers AI model');
}

// --- AI unutar aplikacije (funkcije koje zovu Workers AI)
for (const [name, f] of FN) {
  if (!/\b(ai|AI|env\.AI)\.run\(\s*['"@a-zA-Z]/.test(f.body) || /^(scheduled)$/.test(name)) continue;
  if (/how\/spatial/.test(f.file)) continue;
  const id = `agent:ai-${name}`;
  if ([...nodes.keys()].some((k) => k === `worker:${name}`)) continue;
  const model = (f.body.match(/@cf\/[a-z0-9\-/.]+/i) ?? [null])[0];
  node({ id, name: `AI: ${name}`, type: 'agent', filePath: f.file, description: f.doc || `Workers AI poziv u ${f.file}`, instructions: '', metadata: { model: model ?? 'Workers AI', where: 'Worker, Alexov Cloudflare nalog' } });
  edge(id, 'external:workers-ai', 'calls_external', model ?? 'Workers AI');
}

// --- pravila (config) i tabele (data): samo one sa vezama
for (const [id, s] of Object.entries(SETTINGS)) node({ id: `config:${id}`, name: s.name, type: 'config', filePath: id === 'profile_facts' ? 'src/lib/gaps.ts' : 'app_settings (D1)', description: `app_settings · ${id}`, instructions: '', metadata: { storage: 'app_settings' } });
const used = new Set(edges.flatMap((e) => [e.source, e.target]));
for (const t of TABLES) {
  const id = `data:${t}`;
  if (!used.has(id)) continue;
  const mig = readdirSync(join(ROOT, 'migrations')).find((f) => new RegExp(`CREATE TABLE(?: IF NOT EXISTS)?\\s+${t}\\b`, 'i').test(read(`migrations/${f}`)));
  const sql = mig ? read(`migrations/${mig}`) : '';
  const at = sql.search(new RegExp(`CREATE TABLE(?: IF NOT EXISTS)?\\s+${t}\\b`, 'i'));
  const doc = at > 0 ? sql.slice(0, at).split('\n').reverse().filter((l) => /^--/.test(l.trim())).slice(0, 2).reverse().map((l) => l.replace(/^--\s*/, '')).join(' ') : '';
  node({ id, name: t, type: 'data', filePath: mig ? `migrations/${mig}` : '', description: doc || `D1 tabela ${t}`, instructions: '' });
}
// Veze ka čvorovima koji ne postoje (npr. preskočene tabele) se brišu.
const ids = new Set(nodes.keys());
const finalEdges = edges.filter((e) => ids.has(e.source) && ids.has(e.target));
// Izolovani čvorovi (bez ijedne veze) ne ulaze, osim spoljnih sistema koje neko koristi.
const linked = new Set(finalEdges.flatMap((e) => [e.source, e.target]));
const finalNodes = [...nodes.values()].filter((n) => linked.has(n.id));

// ------------------------------------------------------------------ važnost i raspored

const deg = new Map(finalNodes.map((n) => [n.id, 0]));
for (const e of finalEdges) { deg.set(e.source, deg.get(e.source) + 1); deg.set(e.target, deg.get(e.target) + 1); }
const maxDeg = Math.max(...deg.values());
const TYPE_BOOST = { orchestrator: 0.35, agent: 0.25, tool: 0, worker: 0, config: 0.05, data: 0, external: 0.05 };
for (const n of finalNodes) n.importance = Math.min(1, +(deg.get(n.id) / maxDeg * 0.8 + (TYPE_BOOST[n.type] ?? 0)).toFixed(3));

// Raspored po slojevima (arhitektonski dijagram): kolone s leva na desno redom kojim teče rad,
// unutar kolone podgrupe (npr. alati po nameni), a redosled u podgrupi bira barycenter metoda
// (nekoliko prolaza levo↔desno) da veze budu što pravije i da se što manje ukrštaju. Sve je
// determinističko: isti kod daje isti crtež. z = 0: graf je ravan, 3D je samo pogled na njega.
const LANES = [
  { type: 'orchestrator', label: 'Orkestratori' },
  { type: 'agent', label: 'Agenti' },
  { type: 'tool', label: 'MCP alati' },
  { type: 'config', label: 'Pravila i config' },
  { type: 'data', label: 'Podaci (D1)' },
  { type: 'worker', label: 'Radnici (cron)' },
  { type: 'external', label: 'Spoljno' },
];
const SUBGROUPS = {
  tool: [
    ['Oglasi', ['is_known', 'add_job', 'analyze_job', 'update_job', 'close_job', 'exclude', 'list_jobs', 'check_jobs']],
    ['Gmail', ['gmail_query', 'match_email', 'record_email']],
    ['Pravila i profil', ['read_rules', 'update_profile', 'add_lesson', 'agent_setup']],
    ['Evidencija', ['log_run', 'platform_checked', 'cv_stats', 'sql']],
  ],
  config: [
    ['Pravila', ['criteria', 'groups', 'procedure', 'profile', 'profile_facts', 'lessons']],
    ['Šabloni', ['seed-']],
  ],
  data: [
    ['Oglasi', ['jobs', 'job_events', 'job_analysis', 'excluded', 'ml_vectors', 'cv_versions']],
    ['Prepiska i procesi', ['emails', 'contacts', 'interviews', 'interview_feedback', 'rejections']],
    ['Agenti', ['agent_runs', 'platforms', 'platform_checks']],
    ['Ostalo', ['']],
  ],
};
const LANE_DX = 290, ROW_DY = 40, GROUP_GAP = 46;
const local = (n) => n.id.slice(n.id.indexOf(':') + 1);
function subgroupOf(n) {
  const gs = SUBGROUPS[n.type];
  if (!gs) return { i: 0, label: null };
  const key = local(n);
  const i = gs.findIndex(([, keys]) => keys.some((k) => (k.endsWith('-') ? key.startsWith(k) : k === '' || k === key)));
  return i < 0 ? { i: gs.length, label: null } : { i, label: gs[i][0] };
}
const laneOf = new Map(LANES.map((l, i) => [l.type, i]));
const nbrs = new Map(finalNodes.map((n) => [n.id, []]));
for (const e of finalEdges) { nbrs.get(e.source).push(e.target); nbrs.get(e.target).push(e.source); }
const lanes = LANES.map((l) => finalNodes.filter((n) => n.type === l.type));
for (const ns of lanes) for (const n of ns) n.group = subgroupOf(n);
// Početni redosled: podgrupa, pa važnost, pa ime.
for (const ns of lanes) ns.sort((a, b) => a.group.i - b.group.i || (b.importance ?? 0) - (a.importance ?? 0) || a.name.localeCompare(b.name));
const rank = new Map();
const setRanks = () => lanes.forEach((ns) => ns.forEach((n, i) => rank.set(n.id, i / Math.max(1, ns.length - 1))));
setRanks();
for (let pass = 0; pass < 8; pass++) {
  const order = pass % 2 === 0 ? lanes.keys() : [...lanes.keys()].reverse();
  for (const li of order) {
    const ns = lanes[li];
    const bc = new Map(ns.map((n) => {
      const other = nbrs.get(n.id).filter((m) => laneOf.get(nodes.get(m)?.type) !== li);
      return [n.id, other.length ? other.reduce((s, m) => s + rank.get(m), 0) / other.length : rank.get(n.id)];
    }));
    ns.sort((a, b) => a.group.i - b.group.i || bc.get(a.id) - bc.get(b.id) || a.name.localeCompare(b.name));
    ns.forEach((n, i) => rank.set(n.id, i / Math.max(1, ns.length - 1)));
  }
}
// Koordinate: kolone centrirane oko x = 0, svaka kolona vertikalno centrirana oko y = 0.
const laneMeta = [];
lanes.forEach((ns, li) => {
  if (!ns.length) return;
  const x = (li - (LANES.length - 1) / 2) * LANE_DX;
  const groups = [];
  let y = 0, prev = null;
  for (const n of ns) {
    if (prev !== null && n.group.i !== prev) y += GROUP_GAP;
    if (n.group.label && n.group.i !== prev) groups.push({ label: n.group.label, y });
    n.x = x; n.y = y; n.z = 0;
    prev = n.group.i; y += ROW_DY;
  }
  const h = y - ROW_DY;
  for (const n of ns) n.y = Math.round((h / 2 - n.y) * 10) / 10;
  laneMeta.push({ type: LANES[li].type, label: LANES[li].label, x, count: ns.length, top: h / 2, bottom: -h / 2, groups: groups.map((g) => ({ label: g.label, y: Math.round((h / 2 - g.y) * 10) / 10 })) });
});

// ------------------------------------------------------------------ izlaz

let commit = null;
try { commit = execSync('git rev-parse --short HEAD', { cwd: ROOT }).toString().trim(); } catch { /* not a git checkout */ }
const order = { orchestrator: 0, agent: 1, tool: 2, worker: 3, config: 4, data: 5, external: 6 };
finalNodes.sort((a, b) => order[a.type] - order[b.type] || a.name.localeCompare(b.name));
const out = {
  generatedAt: new Date().toISOString(),
  repo: { name: 'Loopwrk-Labs/Jobseeker', commit },
  types: ['orchestrator', 'agent', 'tool', 'worker', 'config', 'data', 'external'],
  lanes: laneMeta,
  relationTypes: [...new Set(finalEdges.map((e) => e.relationType))].sort(),
  nodes: finalNodes.map(({ id, name, type, filePath, description, instructions, metadata, importance, x, y, z, group }) => ({ id, name, type, filePath, description, instructions, metadata, importance, group: group?.label ?? undefined, x, y, z })),
  edges: finalEdges,
};
writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
const count = (t) => out.nodes.filter((n) => n.type === t).length;
console.log(`graph-data.json: ${out.nodes.length} čvorova (${out.types.map((t) => `${t} ${count(t)}`).join(', ')}), ${out.edges.length} veza → ${rel(OUT)}`);
if (!existsSync(join(ROOT, 'agents'))) console.warn('Upozorenje: nema foldera agents/');
