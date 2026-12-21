import type { AyahTiming, SurahTimings, TimedWord, SurahAyahs } from "./types.js";

const cache = new WeakMap<SurahTimings, { words: TimedWord[]; withRepeats: TimedWord[] }>();

/**
 * Every timed word of a surah, sorted by start time.
 * By default this includes the passes where the reciter goes back over words
 * (`repeat: true`), so a highlighter follows him back. Pass `{ repeats: false }`
 * to get each word's main reading only.
 */
export function words(t: SurahTimings, opts: { repeats?: boolean } = {}): TimedWord[] {
  let c = cache.get(t);
  if (!c) {
    const main: TimedWord[] = [];
    for (const a of t.ayahs) for (const [word, start, end] of a.words) main.push({ ayah: a.ayah, word, start, end, repeat: false });
    const rep: TimedWord[] = [];
    for (const p of t.repeats || []) for (const [ayah, word, start, end] of p.words) rep.push({ ayah, word, start, end, repeat: true });
    const byStart = (x: TimedWord, y: TimedWord) => x.start - y.start || x.end - y.end;
    c = { words: main.slice().sort(byStart), withRepeats: main.concat(rep).sort(byStart) };
    cache.set(t, c);
  }
  return opts.repeats === false ? c.words : c.withRepeats;
}

/** last index i with list[i].start <= ms, or -1 */
function floorIndex<T extends { start: number }>(list: T[], ms: number): number {
  let lo = 0, hi = list.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].start <= ms) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/**
 * The word being recited at `ms` (milliseconds from the start of the audio file),
 * or null in a pause, before the first word or after the last.
 * With `{ hold: true }` the last word stays current through the pause that follows it
 * (what a karaoke highlighter usually wants).
 */
export function wordAt(t: SurahTimings, ms: number, opts: { repeats?: boolean; hold?: boolean } = {}): TimedWord | null {
  const list = words(t, opts);
  const i = floorIndex(list, ms);
  if (i < 0) return null;
  const w = list[i];
  if (ms < w.end) return w;
  if (!opts.hold) return null;
  const a = ayahAt(t, ms);
  return a && a.ayah === w.ayah ? w : null;
}

/** The ayah being recited at `ms`, or null (during the isti'adha/basmala, or after the end). */
export function ayahAt(t: SurahTimings, ms: number): AyahTiming | null {
  const i = floorIndex(t.ayahs, ms);
  if (i < 0) return null;
  const a = t.ayahs[i];
  return ms < a.end ? a : null;
}

/** One ayah's timing, or undefined if this recording does not have it. */
export function ayah(t: SurahTimings, n: number): AyahTiming | undefined {
  return t.ayahs.find((a) => a.ayah === n);
}

/**
 * Where to seek to play a span: an ayah ({ayah}), a word ({ayah, word}), or a range of ayahs
 * ({ayah, toAyah}). Returns [start, end] in ms. Handy for "repeat this ayah 5 times" in hifz apps.
 */
export function span(t: SurahTimings, q: { ayah: number; word?: number; toAyah?: number }): [number, number] | null {
  const a = ayah(t, q.ayah);
  if (!a) return null;
  if (q.word != null) {
    const seg = a.words.find((w) => w[0] === q.word);
    return seg ? [seg[1], seg[2]] : null;
  }
  const b = q.toAyah != null ? ayah(t, q.toAyah) : a;
  return b ? [a.start, b.end] : null;
}

/**
 * Ayah start times in ms, in order: from a surah's word timings or from its small ayahs.json.
 * `ayahStarts(t)[0]` is ayah 1. Handy for seeking, an ayah list, or Tanzil-style players.
 */
export function ayahStarts(t: SurahTimings | SurahAyahs): number[] {
  return (t.ayahs as (AyahTiming | [number, number, number])[]).map((a) => (Array.isArray(a) ? a[1] : a.start));
}
