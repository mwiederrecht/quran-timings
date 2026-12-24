import type { SurahTimings, TimedWord } from "./types.js";
import { wordAt } from "./time.js";

/** The parts of HTMLMediaElement this needs (so it also works with any similar player). */
export interface MediaLike {
  currentTime: number;
  paused: boolean;
  /** ms to look words up by, when it is not currentTime * 1000 (createPlayer() has it) */
  readonly position?: number;
  addEventListener(type: string, fn: () => void): void;
  removeEventListener(type: string, fn: () => void): void;
}

export interface SyncOptions {
  /** add to the audio clock before looking up (ms); use if your file starts later/earlier */
  offsetMs?: number;
  /** keep the last word lit through the pause after it, within the same ayah (default true) */
  hold?: boolean;
  /** follow the reciter back over repeated words (default true) */
  repeats?: boolean;
}

/**
 * Call `onChange(word, previous)` whenever the recited word changes while `audio` plays.
 * Uses requestAnimationFrame while playing (smooth, ~60 Hz) and timeupdate otherwise.
 * Returns a function that stops it.
 *
 *   const stop = syncAudio(audio, timings, (w) => highlight(w && `${w.ayah}:${w.word}`));
 */
export function syncAudio(
  audio: MediaLike,
  timings: SurahTimings,
  onChange: (word: TimedWord | null, previous: TimedWord | null) => void,
  opts: SyncOptions = {},
): () => void {
  let current: TimedWord | null = null;
  let raf = 0;
  const raf_ = (globalThis as any).requestAnimationFrame as ((cb: () => void) => number) | undefined;
  const caf_ = (globalThis as any).cancelAnimationFrame as ((h: number) => void) | undefined;

  const tick = () => {
    const ms = (audio.position ?? audio.currentTime * 1000) + (opts.offsetMs || 0);
    const w = wordAt(timings, ms, { hold: opts.hold !== false, repeats: opts.repeats });
    const same = w && current && w.ayah === current.ayah && w.word === current.word && w.start === current.start;
    if (!same && (w || current)) { const prev = current; current = w; onChange(w, prev); }
  };
  const loop = () => { tick(); if (!audio.paused && raf_) raf = raf_(loop); };
  const onPlay = () => { if (raf_) { if (caf_) caf_(raf); raf = raf_(loop); } };
  const events = ["timeupdate", "seeked", "loadedmetadata"];
  for (const e of events) audio.addEventListener(e, tick);
  audio.addEventListener("play", onPlay);
  if (!audio.paused) onPlay();
  tick();
  return () => {
    for (const e of events) audio.removeEventListener(e, tick);
    audio.removeEventListener("play", onPlay);
    if (caf_) caf_(raf);
  };
}

/**
 * Check that an audio file is the exact file the timings were made on (SHA-256).
 * A re-encoded or trimmed file shifts every timestamp. Uses Web Crypto (browsers, Node 18+).
 */
export async function verifyAudio(timings: SurahTimings, data: ArrayBuffer | Uint8Array): Promise<boolean> {
  const subtle = (globalThis as any).crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto not available");
  const buf = await subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  return hex === timings.audio.sha256;
}
