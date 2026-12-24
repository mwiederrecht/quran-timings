import type { JumpPoint, JumpTable } from "./types.js";

/** index of the last point at or before `ms` */
export function pointIndex(points: JumpPoint[], ms: number): number {
  let lo = 0, hi = points.length - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (points[m][0] <= ms) lo = m; else hi = m - 1; }
  return lo;
}

/**
 * Where to start reading the audio file to hear it from `ms`, or from the last place in the table before it
 * (at most about 8 s before). `ms` in the answer is the time of the first sound you get from `byte` on.
 * For players of your own: ask for `Range: bytes={byte}-` and set your clock to `ms`.
 */
export function jumpPoint(table: JumpTable, ms: number): { ms: number; byte: number } {
  const [at, byte] = table.points[pointIndex(table.points, ms)];
  return { ms: at, byte };
}

const SILENT = 18, BREATH = 8; // dB under the reciter's usual loudness

/**
 * Where a piece that starts at point `i` ends (an index; points.length = the end of the file): the first silence
 * between min and max ms after `from`, or else the quietest moment there.
 */
export function pieceEnd(t: JumpTable, i: number, from: number, min: number, max: number): number {
  const p = t.points, end = t.end[0], ms = (k: number) => (k < p.length ? p[k][0] : end);
  let j = i + 1;
  for (let best = 0; j < p.length; j++) {
    const quiet = p[j][2];
    if (ms(j) >= from + min) {
      if (quiet >= SILENT) break;
      if (quiet > 0 && (!best || quiet > p[best][2])) best = j;
    }
    // no breath yet: look on, up to twice as far
    if (ms(j + 1) > from + (best && p[best][2] >= BREATH ? max : 2 * max)) { if (best) j = best; break; }
  }
  // never leave a scrap for the piece after: a browser cannot play one or two frames alone
  return end - ms(j) < 2000 ? p.length : j;
}
