// Serbian vocative (vokativ) for a first name: "Aleksandar" -> "Aleksandre".
// Covers the common patterns; unknown or foreign-looking names are returned unchanged
// rather than guessed (better "Dobar dan, Alex" than a wrong ending).

const EXCEPTIONS: Record<string, string> = {
  aleksandar: 'Aleksandre',
  petar: 'Petre',
  dimitar: 'Dimitre',
  bogdan: 'Bogdane',
  lazar: 'Lazare',
  isak: 'Isače',
  marko: 'Marko',
  luka: 'Luka',
  nikola: 'Nikola',
  sava: 'Sava',
};

const keepCase = (orig: string, out: string) => (orig === orig.toUpperCase() ? out.toUpperCase() : out.charAt(0).toUpperCase() + out.slice(1));

export function vocative(name: string): string {
  const n = (name ?? '').trim();
  if (!n) return n;
  const low = n.toLowerCase();
  if (EXCEPTIONS[low]) return keepCase(n, EXCEPTIONS[low]);
  // Only Serbian Latin letters; anything else (Alex, Chris, Joy) stays as written.
  if (!/^[a-zčćđšž]+$/.test(low) || /[qwxy]/.test(low)) return n;

  // Female and male names in -a: only -ica changes (Milica -> Milice); the rest stay.
  if (low.endsWith('ica')) return n.slice(0, -1) + 'e';
  if (/[aeiou]$/.test(low)) return n;

  // Fleeting "a" before -r in -tar/-dar (Petar, Aleksandar are in EXCEPTIONS; this catches the rest).
  if (/[td]ar$/.test(low)) return n.slice(0, -2) + 're';
  // Palatalisation: Vuk -> Vuče, Bog -> Bože, Vlah -> Vlaše.
  if (low.endsWith('k')) return n.slice(0, -1) + 'če';
  if (low.endsWith('g')) return n.slice(0, -1) + 'že';
  if (low.endsWith('h')) return n.slice(0, -1) + 'še';
  // -j takes -u: Andrej -> Andreju, Aleksej -> Alekseju.
  if (low.endsWith('j')) return n + 'u';
  // Default for consonant endings: Milan -> Milane, Stefan -> Stefane, Miloš -> Miloše.
  return n + 'e';
}
