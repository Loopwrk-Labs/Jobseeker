// Tvrdi filter 2 po korisniku (15.12.2026): način rada koji korisnik prihvata (Uslovi u profilu,
// profile_facts.work_modes) umesto zakucanog „samo potpuno remote“ za sve.
// Ko nema podešavanje, prihvata samo remote (Alexovo pravilo), pa se za njega ništa ne menja.

export const WORK_MODES = [
  ['remote', 'Remote (rad iz moje zemlje)'],
  ['hybrid', 'Hibrid u mom gradu / zemlji'],
  ['onsite', 'Kancelarija u mom gradu / zemlji'],
  ['relocation', 'Relokacija (preseljenje u drugu zemlju)'],
  ['visa', 'Vizno sponzorstvo / radna dozvola'],
] as const;
export type WorkMode = (typeof WORK_MODES)[number][0];
const KEYS = new Set<string>(WORK_MODES.map(([k]) => k));

export function cleanModes(v: unknown): WorkMode[] {
  const arr = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;\s]+/) : [];
  return [...new Set(arr.map((x) => String(x).trim().toLowerCase()).filter((x) => KEYS.has(x)))] as WorkMode[];
}

export const allowedModes = (m?: unknown): Set<WorkMode> => {
  const c = cleanModes(m);
  return new Set(c.length ? c : ['remote']);
};

export const modesLabel = (m?: unknown) => [...allowedModes(m)].map((k) => WORK_MODES.find(([x]) => x === k)?.[1] ?? k).join(', ');

export interface WorkChecks {
  work_mode?: unknown;        // 'remote' | 'hybrid' | 'onsite'
  local?: unknown;            // hibrid/kancelarija je u korisnikovoj zemlji (i gradu)
  relocation?: unknown;       // oglas nudi relokaciju
  visa_sponsorship?: unknown; // oglas nudi vizno sponzorstvo / radnu dozvolu
  fully_remote?: unknown;     // staro polje (agenti pre 15.12.)
  serbia?: unknown;           // 'allowed' | 'not_mentioned' | 'excluded' (korisnikova zemlja)
}

/** null = prolazi; inače razlog odbijanja (tekst koji agent vidi). Druga vrednost: kratka beleška za risks. */
export function workFilter(c: WorkChecks, modes?: unknown): { reject: string | null; note: string | null } {
  const ok = allowedModes(modes);
  const mode = typeof c.work_mode === 'string' && ['remote', 'hybrid', 'onsite'].includes(c.work_mode) ? c.work_mode : c.fully_remote === true ? 'remote' : c.fully_remote === false ? 'nonremote' : null;
  const reloc = c.relocation === true && ok.has('relocation');
  const visa = c.visa_sponsorship === true && ok.has('visa');
  const abroad = reloc || visa;
  const abroadNote = reloc && visa ? 'Relokacija + vizno sponzorstvo' : reloc ? 'Relokacija' : visa ? 'Vizno sponzorstvo' : null;
  const wanted = `Korisnik prihvata: ${modesLabel(modes)}.`;
  if (!mode) return { reject: 'Fali checks.work_mode (remote, hybrid ili onsite).', note: null };
  if (mode === 'nonremote') {
    if (abroad) return { reject: null, note: abroadNote };
    return { reject: ok.size === 1 ? 'Tvrdi filter 2: nije potpuno remote (hibrid, on-site ili relokacija).' : `Tvrdi filter 2: nije remote, a nedostaju checks.work_mode, local i relocation da se proveri prema korisnikovim uslovima. ${wanted}`, note: null };
  }
  if (mode === 'remote') {
    if (c.serbia !== 'excluded' && ok.has('remote')) return { reject: null, note: null };
    if (abroad) return { reject: null, note: abroadNote };
    return { reject: c.serbia === 'excluded' ? 'Tvrdi filter 2: korisnikova zemlja je isključena, a oglas ne nudi relokaciju ili vizu koju korisnik prihvata.' : `Tvrdi filter 2: remote nije među uslovima korisnika. ${wanted}`, note: null };
  }
  // hybrid / onsite
  const label = mode === 'hybrid' ? 'hibrid' : 'kancelarija';
  if (c.local === true && c.serbia !== 'excluded' && ok.has(mode as WorkMode)) return { reject: null, note: `Način rada: ${label} (lokalno)` };
  if (abroad) return { reject: null, note: `${abroadNote} · ${label}` };
  if (c.local === true && !ok.has(mode as WorkMode)) return { reject: `Tvrdi filter 2: ${label} nije među uslovima korisnika. ${wanted}`, note: null };
  return { reject: `Tvrdi filter 2: ${label} van korisnikove zemlje, bez relokacije ili vize koju korisnik prihvata. ${wanted}`, note: null };
}
