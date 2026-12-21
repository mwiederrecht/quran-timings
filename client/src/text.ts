/**
 * Word text for display, from the Tanzil Uthmani text (tanzil.net, CC BY 3.0, verbatim copies
 * only: "This Quran text can be used in any website or application, provided that its source
 * (Tanzil Project) is clearly indicated, and a link is made to tanzil.net").
 *
 * This package ships no Quran text. tanzilWords() splits a verbatim Tanzil file ("Text (with
 * aya numbers)", lines "surah|ayah|text") that you load yourself, e.g. from
 * https://quran.software/timings/text/quran-uthmani.txt, into words numbered the way the
 * timings are numbered (Quran Foundation word positions). Checked on all 6,236 ayahs: the
 * split matches except in four ayahs, where one QF word is two Tanzil tokens (MERGES below).
 */

/** ayah key -> QF word positions made of two Tanzil tokens (this one and the next) */
export const MERGES: Record<string, number[]> = { "2:181": [3], "8:6": [4], "13:37": [8], "37:130": [3] };

const hasLetter = (s: string) => /\p{L}/u.test(s);

/**
 * Split one ayah's Tanzil text into display words. Pause marks (ۖ ۗ ۚ …) that Tanzil writes as
 * separate tokens are attached to the word before them, so nothing is dropped from the text.
 * For ayah 1 of every surah except 1 and 9, Tanzil's text starts with the basmala: it is
 * removed here, because the timings put the basmala in `preamble`, not in ayah 1.
 */
export function splitAyah(surah: number, ayah: number, text: string): string[] {
  const out: string[] = [];
  for (const tok of text.trim().split(/\s+/)) {
    if (!tok) continue;
    if (hasLetter(tok) || !out.length) out.push(tok);
    else out[out.length - 1] += " " + tok;
  }
  let words = out;
  if (ayah === 1 && surah !== 1 && surah !== 9) words = words.slice(4);
  const m = MERGES[`${surah}:${ayah}`];
  if (m) {
    words = words.slice();
    for (const p of m.slice().sort((a, b) => b - a)) words.splice(p - 1, 2, words[p - 1] + " " + words[p]);
  }
  return words;
}

/**
 * Parse a verbatim Tanzil "surah|ayah|text" file. Returns words[surah][ayah] = string[], where
 * word position p (as in the timings) is index p - 1.
 */
export function tanzilWords(file: string, only?: number): Record<number, Record<number, string[]>> {
  const res: Record<number, Record<number, string[]>> = {};
  for (const line of file.split("\n")) {
    const p = line.split("|");
    if (p.length !== 3) continue;
    const s = Number(p[0]), a = Number(p[1]);
    if (!s || !a || (only && s !== only)) continue;
    (res[s] ||= {})[a] = splitAyah(s, a, p[2]);
  }
  return res;
}
