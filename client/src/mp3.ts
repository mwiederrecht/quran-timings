const KBPS1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const KBPS2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/** Every mp3 frame of a piece, as [byte, ms] from its start, and how long the piece lasts in ms. */
export function frames(b: Uint8Array): { at: [byte: number, ms: number][]; ms: number } {
  const at: [number, number][] = [];
  let i = 0, ms = 0;
  while (i + 4 <= b.length) {
    const v = (b[i + 1] >> 3) & 3, rate = b[i + 2] >> 4, hz = (b[i + 2] >> 2) & 3;
    // not the first bytes of a layer III frame: look one byte on
    if (b[i] !== 255 || (b[i + 1] & 0xe6) !== 0xe2 || v === 1 || !rate || rate === 15 || hz === 3) { i++; continue; }
    const sr = [44100, 48000, 32000][hz] / (v === 3 ? 1 : v === 2 ? 2 : 4), samples = v === 3 ? 1152 : 576;
    at.push([i, ms]);
    ms += (samples * 1000) / sr;
    i += Math.floor(((samples / 8) * (v === 3 ? KBPS1 : KBPS2)[rate] * 1000) / sr) + ((b[i + 2] >> 1) & 1);
  }
  return { at, ms };
}

/** The bytes from frame `a` on, after about `ms` of silent frames: the parts, and the exact length of that silence. */
export function withSilence(b: Uint8Array, at: [number, number][], a: number, ms: number): { parts: Uint8Array[]; lead: number } {
  const base = at[a][0], body = b.slice(base), v1 = ((body[1] >> 3) & 3) === 3, mono = body[3] >> 6 === 3;
  const side = v1 ? (mono ? 17 : 32) : mono ? 9 : 17;
  const size = (k: number) => (at[k + 1]?.[0] ?? b.length) - at[k][0];
  const one = at[a + 1][1] - at[a][1], n = Math.ceil(ms / one);
  // The first frames may lean on bytes of frames before the cut, which are not here (a decoder drops such a frame).
  // Now silent frames stand there, so make those frames silent themselves; their bytes still serve the next ones.
  for (let k = a, have = 0; k < at.length && k < a + 12; k++) {
    const o = at[k][0] - base, crc = body[o + 1] & 1 ? 0 : 2, i = o + 4 + crc;
    const back = v1 ? (body[i] << 1) | (body[i + 1] >> 7) : body[i];
    if (back > have) { body[o + 1] |= 1; body.fill(0, o + 4, o + 4 + side); have += crc; }
    have += size(k) - 4 - crc - side;
    if (have >= 511 + 1441) break;
  }
  const quiet = new Uint8Array(size(a) * n);
  for (let k = 0; k < n; k++) { quiet.set(b.subarray(base, base + 4), k * size(a)); quiet[k * size(a) + 1] |= 1; }
  return { parts: [quiet, body], lead: n * one };
}
