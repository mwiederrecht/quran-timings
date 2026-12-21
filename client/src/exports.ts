import type { SurahTimings } from "./types.js";
import { words } from "./time.js";

export type CueText = (ayah: number, word?: number) => string;

export interface ExportOptions {
  /** "word" (one cue per word, the default) or "ayah" (one cue per ayah) */
  level?: "word" | "ayah";
  /**
   * The cue text. Default: the verse key and word number, e.g. "112:1:3", because this
   * package ships no Quran text. Pass your own text, e.g. with tanzilWords():
   * `(a, w) => w ? text[a][w - 1] : text[a].join(" ")`.
   */
  text?: CueText;
  /** follow the reciter back over repeated words (word level only; default true) */
  repeats?: boolean;
}

/** The attribution CC BY 4.0 asks for. Keep it with the timings (in a file, a video description, an app's credits). */
export const CREDIT = "Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0";

const pad = (n: number, w = 2) => String(n).padStart(w, "0");
function clock(ms: number, sep: "." | ",") {
  ms = Math.max(0, Math.round(ms));
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1000, 3)}`;
}

function cues(t: SurahTimings, o: ExportOptions) {
  const text: CueText = o.text || ((a, w) => (w ? `${t.surah}:${a}:${w}` : `${t.surah}:${a}`));
  if (o.level === "ayah") return t.ayahs.map((a) => ({ start: a.start, end: a.end, text: text(a.ayah), id: `${t.surah}:${a.ayah}` }));
  const seen = new Map<string, number>();
  return words(t, { repeats: o.repeats !== false }).map((w) => {
    // a word the reciter says again gets "#2", "#3"... so cue ids stay unique
    const key = `${t.surah}:${w.ayah}:${w.word}`;
    const k = (seen.get(key) || 0) + 1;
    seen.set(key, k);
    return { start: w.start, end: w.end, text: text(w.ayah, w.word), id: k > 1 ? `${key}#${k}` : key };
  });
}

/** WebVTT, for <track>, video players and editors. Cue ids are verse keys ("112:1:3"). */
export function toVTT(t: SurahTimings, o: ExportOptions = {}): string {
  const body = cues(t, o).map((c) => `${c.id}\n${clock(c.start, ".")} --> ${clock(c.end, ".")}\n${c.text}`).join("\n\n");
  return `WEBVTT\n\nNOTE Timings: ${CREDIT}. Recording ${t.recording}, surah ${t.surah}, version ${t.version}. Audio (not included, belongs to its publisher): ${t.audio.url}\n\n${body}\n`;
}

/** SubRip (.srt), for most video editors. */
export function toSRT(t: SurahTimings, o: ExportOptions = {}): string {
  return cues(t, o).map((c, i) => `${i + 1}\n${clock(c.start, ",")} --> ${clock(c.end, ",")}\n${c.text}`).join("\n\n") + "\n";
}

/** LRC (lyrics) with word-level "enhanced" tags <mm:ss.xx>; one line per ayah. */
export function toLRC(t: SurahTimings, o: Omit<ExportOptions, "level"> = {}): string {
  const text: CueText = o.text || ((a, w) => (w ? `${t.surah}:${a}:${w}` : `${t.surah}:${a}`));
  const tag = (ms: number) => {
    const cs = Math.max(0, Math.round(ms / 10));
    return `${pad(Math.floor(cs / 6000))}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
  };
  const lines = t.ayahs.map((a) => `[${tag(a.start)}]` + a.words.map((w) => `<${tag(w[1])}>${text(a.ayah, w[0])}`).join(" ") + `<${tag(a.end)}>`);
  return [`[ti:Surah ${t.surah}]`, `[re:${CREDIT}]`, `[ve:${t.recording} ${t.version}]`, ...lines].join("\n") + "\n";
}

/**
 * The Quran Foundation / quran.com `chapter_recitations` shape (audio_file.verse_timings with
 * segments), so code written for QF's API can read these timings unchanged.
 */
export function toQF(t: SurahTimings) {
  return {
    audio_file: {
      chapter_id: t.surah,
      file_size: t.audio.bytes,
      format: "mp3",
      audio_url: t.audio.url,
      duration: t.audio.duration_ms,
      verse_timings: t.ayahs.map((a) => ({
        verse_key: `${t.surah}:${a.ayah}`,
        timestamp_from: a.start,
        timestamp_to: a.end,
        duration: a.end - a.start,
        segments: a.words.map((w) => [w[0], w[1], w[2]]),
      })),
    },
  };
}

/** Tanzil's recitation timing format: one ayah start time (ms) per line, ayah 1 first. */
export function toTanzil(t: SurahTimings): string {
  return t.ayahs.map((a) => a.start).join("\n") + "\n";
}
