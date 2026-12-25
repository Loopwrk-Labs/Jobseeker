// Platforme za testera (25.12.): polazi od Alexovog AKTUELNOG spiska (ne od starog spiska iz migracije), a bira
// samo ono što agent testera stvarno može da pročita: javno, bez prijave i bez browsera. Koje su uključene zavisi
// od uloga, načina rada i tipa ugovora iz uvoda. Alexove beleške i nalozi se nikad ne prenose.

export interface OwnerPlatform {
  name: string; url: string | null; search_url: string | null; kind: string; account: string; login: string; access: string;
  priority: number; in_search: number; last_result: string | null; notes: string | null;
}
export interface TesterWish { roles?: string; workMode?: string; countries?: string; contracts?: string[]; location?: string; avoid?: string }
export interface TesterPlatform { name: string; url: string | null; search_url: string | null; kind: string; access: string; priority: number; in_search: 0 | 1; notes: string | null }

const TECH = /develop|engineer|programer|softver|software|frontend|backend|full.?stack|devops|\bqa\b|tester|data|analyst|analiti|machine learning|\bai\b|\bml\b|\bux\b|\bui\b|dizajn|design|product|sysadmin|cloud|security/i;
const PM = /project|program|delivery|pmo|scrum|projekat|projekt|isporuk/i;
const OPS = /support|podrš|podrs|assistant|asisten|admin|operat|customer|klijent|korisni|\bva\b|back.?office|recep/i;
const GULF = /\buae\b|dubai|emirat|gulf|zaliv|saudi|qatar|katar/i;
const WEB3 = /crypto|kripto|web3|blockchain/i;
const SERBIA = /srbij|serbia|beograd|belgrade|novi sad|niš|nis\b|kragujevac|subotica/i;

/** Tehničke napomene koje vrede svakom agentu (Alexove lične beleške ostaju kod njega). */
const HINT: Record<string, string> = {
  'ATS API-ji': 'Greenhouse, Lever, Ashby, Workable, Recruitee, Breezy, Teamtailor, Personio. Traži preko web pretrage „site:<ats domen> <upit> remote“; ovde se proverava i original i datum oglasa.',
  'We Work Remotely': 'RSS po kategoriji.',
  'Working Nomads': 'Ceo feed; filtriraj po nazivu uloge.',
  Jobgether: 'Agregator, samo za pronalaženje; original nađi kod poslodavca.',
  Arbeitnow: 'Javni API (Nemačka i EU). Filtriraj remote = true i oglase na engleskom.',
  Indeed: 'Uglavnom US; strogo proveri da li prima tvoju zemlju, original nađi kod poslodavca.',
  'Remote First Jobs': 'Nema /search. Kategorije: business, product, hr, finance-legal, customer-service.',
  'Remote.co': 'Samo za pronalaženje. Kategorije: project-manager, operations, administrative, virtual-assistant, account-manager.',
  Infostud: 'Oglas je original ako ga je poslodavac tamo objavio.',
};
const SERBIAN = new Set(['Infostud', 'HelloWorld.rs', 'Joberty', 'Startit poslovi']);
const ALWAYS = new Set(['ATS API-ji', 'Jobgether', 'We Work Remotely', 'Remote OK', 'Working Nomads', 'Jobicy', 'EU Remote Jobs']);

/** Može li da ga pročita agent bez browsera i bez naloga. Srpski sajtovi su javni i kad vlasnik ima nalog. */
function readable(p: OwnerPlatform): boolean {
  if (p.account === 'excluded' || /quickbase/i.test(p.name)) return false;
  if (!['api', 'board', 'ats', 'freelance', 'fractional'].includes(p.kind)) return false;
  if (SERBIAN.has(p.name)) return true;
  if (!['public', 'api', 'partial'].includes(p.access) || p.login === 'yes' || p.login === 'expired') return false;
  return p.last_result !== 'blocked' && !/^\s*(SAMO MacBook|Izbačen iz pretrage)/i.test(p.notes ?? '');
}

export function testerPlatforms(rows: OwnerPlatform[], w: TesterWish = {}): TesterPlatform[] {
  const roles = w.roles ?? '';
  const place = `${w.location ?? ''} ${w.countries ?? ''}`;
  const serbia = !w.location?.trim() || SERBIA.test(place);
  const local = w.workMode === 'hybrid' || w.workMode === 'any';
  const contracts = w.contracts ?? [];
  const web3 = WEB3.test(roles) && !WEB3.test(w.avoid ?? '');
  const wants = (p: OwnerPlatform): boolean => {
    const n = p.name;
    if (ALWAYS.has(n)) return true;
    if (SERBIAN.has(n)) return serbia && (n === 'Infostud' || TECH.test(roles) || PM.test(roles));
    if (/web3|crypto/i.test(n)) return web3;
    if (/uae|gulf|bayt/i.test(n)) return GULF.test(place);
    if (n === 'PMI Career Center') return PM.test(roles);
    if (['Arc.dev', 'Landing.Jobs', 'EuroTechJobs', 'Just Join IT', 'HN Who is Hiring'].includes(n)) return TECH.test(roles) || (n === 'Just Join IT' && PM.test(roles));
    if (['Remote.co', 'Remote First Jobs', 'DailyRemote', 'Jobspresso', 'JustRemote', 'NoDesk'].includes(n)) return OPS.test(roles) || !(TECH.test(roles) || PM.test(roles)) || n === 'Jobspresso';
    if (p.kind === 'fractional') return contracts.includes('fractional');
    if (p.kind === 'freelance') return contracts.includes('contract') || contracts.includes('fractional');
    return n === 'Indeed' || n === 'Arbeitnow';
  };
  return rows.filter(readable).map((p) => ({
    name: p.name, url: p.url, search_url: p.search_url, kind: p.kind,
    access: SERBIAN.has(p.name) ? 'public' : p.access,
    priority: p.name === 'ATS API-ji' || p.name === 'Jobgether' || (p.name === 'Infostud' && serbia) || (local && serbia && SERBIAN.has(p.name) && wants(p)) ? 1 : p.priority === 1 ? 2 : p.priority,
    in_search: wants(p) ? 1 : 0,
    notes: HINT[p.name] ?? null,
  }));
}

/** Upisuje spisak u bazu testera. Platforme vezane za njegove oglase se ne brišu. */
export async function syncTesterPlatforms(main: D1Database, db: D1Database, w: TesterWish): Promise<number> {
  const { results } = await main
    .prepare('SELECT name, url, search_url, kind, account, login, access, priority, in_search, last_result, notes FROM platforms')
    .all<OwnerPlatform>();
  const list = testerPlatforms(results ?? [], w);
  if (!list.length) return 0;
  // One batch = one transaction: if the insert fails, the old list stays. „WHERE true“ separates SELECT from ON CONFLICT.
  await db.batch([
    db.prepare('DELETE FROM platforms WHERE id NOT IN (SELECT platform_id FROM jobs WHERE platform_id IS NOT NULL)'),
    db.prepare(`INSERT INTO platforms (name, url, search_url, kind, account, login, access, priority, in_search, notes)
        SELECT value ->> 'name', value ->> 'url', value ->> 'search_url', value ->> 'kind', 'none', 'unknown', value ->> 'access', value ->> 'priority', value ->> 'in_search', value ->> 'notes' FROM json_each(?) WHERE true
        ON CONFLICT(name) DO UPDATE SET url = excluded.url, search_url = excluded.search_url, kind = excluded.kind, account = 'none', login = 'unknown', access = excluded.access, priority = excluded.priority, in_search = excluded.in_search, notes = excluded.notes`)
      .bind(JSON.stringify(list)),
  ]);
  return list.filter((p) => p.in_search).length;
}
