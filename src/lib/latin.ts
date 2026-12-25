// Srpska ćirilica → latinica (Whisper srpski ponekad vrati ćirilicom, a cela aplikacija je na latinici).
const M: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', ђ: 'đ', е: 'e', ж: 'ž', з: 'z', и: 'i', ј: 'j', к: 'k', л: 'l', љ: 'lj', м: 'm', н: 'n', њ: 'nj', о: 'o', п: 'p', р: 'r', с: 's', т: 't', ћ: 'ć', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'č', џ: 'dž', ш: 'š' };
export function toLatin(t: string): string {
  return t.replace(/[А-Яа-яЂЈЉЊЋЏђјљњћџ]/g, (ch) => {
    const low = ch.toLowerCase(), l = M[low];
    return !l ? ch : ch === low ? l : l.charAt(0).toUpperCase() + l.slice(1);
  });
}
