/** A word segment: [word position (1-based, Quran Foundation numbering), start ms, end ms]. */
export type WordSegment = [position: number, start: number, end: number];

/** A word heard again when the reciter goes back: [ayah, word position, start ms, end ms]. */
export type RepeatSegment = [ayah: number, position: number, start: number, end: number];

export interface AudioFile {
  /** The publisher's own file. The timings fit only this exact file. */
  url: string;
  bytes: number;
  sha256: string;
  duration_ms: number;
  format: "mp3";
}

export interface AyahTiming {
  ayah: number;
  start: number;
  end: number;
  /** In time order. When the reciter goes back inside the ayah, positions go back too
   * (e.g. 5, 6, 7, 5, 6, 7, 8): the repeated words have more than one segment. */
  words: WordSegment[];
}

export interface Preamble {
  /** "istiadha" | "basmala" */
  type: string;
  start: number;
  end: number;
}

export interface RepeatPass {
  start: number;
  end: number;
  words: RepeatSegment[];
}

/**
 * "plain": the file has one constant bitrate, so any player jumps to the right place by itself.
 * "table": it has not, and a browser may land seconds away; get the jump table.
 * Missing: not checked.
 */
export type Jump = "plain" | "table";

/** [ms, byte, quiet]: the audio from `byte` on starts at `ms`. `quiet`: how many dB the sound there lies under the
 * reciter's usual loudness (18 or more: silence, a good place to join two pieces). */
export type JumpPoint = [ms: number, byte: number, quiet: number];

/** GET {base}/recordings/{id}/surahs/{n}/jump.json: exact places in a file whose `jump` is "table". */
export interface JumpTable {
  recording: string;
  surah: number;
  audio: AudioRef;
  /** where the audio ends: [ms, byte] (the byte after the last one) */
  end: [ms: number, byte: number];
  /** in time order: a place just before every ayah, and one at least every 8 s */
  points: JumpPoint[];
}

/** One surah of one recording: GET {base}/recordings/{id}/surahs/{n}.json */
export interface SurahTimings {
  recording: string;
  surah: number;
  version: string;
  audio: AudioFile;
  preamble: Preamble[];
  ayahs: AyahTiming[];
  repeats: RepeatPass[];
  /** Why the automatic checks say a person should listen to this surah (empty if none). */
  flags: string[];
  machine_aligned: true;
  /** can a player jump in this file by itself? */
  jump?: Jump;
}

export interface Name {
  id: string;
  name_en: string;
  name_ar: string;
}

export interface RecordingSummary {
  id: string;
  reciter: Name;
  riwayah: string;
  style: string;
  source: string;
  surahs: number;
  complete: boolean;
  words_timed: number;
  surahs_flagged: number;
  version: string;
  updated: string;
  url: string;
}

export interface SurahEntry {
  surah: number;
  url: string;
  audio: AudioFile;
  ayahs: number;
  words: number;
  fit_median: number | null;
  flags: string[];
  jump?: Jump;
  hash: string;
  version: string;
}

/** GET {base}/recordings/{id}.json */
export interface Recording {
  id: string;
  reciter: Name;
  riwayah: { id: string; name_en: string; name_ar: string };
  style: string;
  source: {
    name: string;
    site: string;
    audio_base: string;
    mp3quran: { reciter_id: number; moshaf_id: number | null } | null;
    qf_recitation_id: number | null;
    qul_recitation_id: number | null;
    name_as_published: string;
    /** what the publisher's server allows: parts of a file (HTTP Range), and reading from a web page (CORS) */
    audio_server?: { byte_ranges: boolean; cross_origin: boolean };
  };
  licence: { timings: string; credit: string; audio: string };
  coverage: { surahs: number[]; count: number; complete: boolean; note?: string };
  stats: { words_timed: number; audio_hours: number };
  quality: {
    machine_aligned: true;
    human_checked: boolean;
    gate: { passed: boolean; thresholds: Record<string, number>; measured: Record<string, number> };
    fit_median: number | null;
    surahs_flagged: number;
    boundaries_in_pause: number;
    repeats_found: number | null;
  };
  method: { aligner: string; model: string; word_numbering: string; source_commit: string };
  version: string;
  updated: string;
  changelog: { version: string; date: string; changes: string; source_commit: string }[];
  surahs: SurahEntry[];
}

export interface Index {
  name: string;
  api: "v1";
  docs: string;
  base_url: string;
  licence: string;
  updated: string;
  counts: { recordings: number; reciters: number; surah_files: number; words_timed: number; audio_hours: number };
  endpoints: Record<string, string>;
  recordings: { id: string; version: string; updated: string }[];
}

export interface Lookup {
  mp3quran_moshaf: Record<string, string>;
  qf_recitation: Record<string, string>;
  qul_recitation: Record<string, string>;
  audio_base: Record<string, string>;
}

/** GET {base}/surahs/{n}.json: who covers a surah. */
export interface SurahCoverage {
  surah: number;
  count: number;
  recordings: { recording: string; reciter: Name; style: string; url: string; audio: string; duration_ms: number; flags: number }[];
}

/** GET {base}/recordings/{id}/bundle.json: every surah of one recording, for offline use. */
export interface Bundle {
  recording: Recording;
  surahs: Record<string, SurahTimings>;
  /** the jump tables of the surahs whose `jump` is "table" */
  jumps?: Record<string, JumpTable>;
}

/** An ayah's timing in the ayah-level files: [ayah, start ms, end ms]. */
export type AyahRow = [ayah: number, start: number, end: number];

/** The audio file block of the ayah-level files. */
export interface AudioRef { url: string; bytes: number; sha256: string; duration_ms: number }

/** GET {base}/recordings/{id}/surahs/{n}/ayahs.json: ayah starts and ends only (small). */
export interface SurahAyahs {
  recording: string;
  surah: number;
  version: string;
  audio: AudioRef;
  preamble: Preamble[];
  ayahs: AyahRow[];
  /** can a player jump in this file by itself? */
  jump?: Jump;
}

/** GET {base}/recordings/{id}/ayahs.json: every ayah of a whole recording. */
export interface RecordingAyahs {
  recording: string;
  reciter: Name;
  version: string;
  surahs: Omit<SurahAyahs, "recording">[];
}

/** GET {base}/surahs/{n}/ayahs.json: one surah's ayah timings in every recording that has it. */
export interface SurahAyahsAllRecordings {
  surah: number;
  recordings: (Omit<SurahAyahs, "surah"> & { reciter: Name; style: string })[];
}

/** A word on the timeline, as returned by wordAt() and words(). */
export interface TimedWord {
  ayah: number;
  word: number;
  start: number;
  end: number;
  /** true when this is the reciter going back over a word he already read */
  repeat: boolean;
}
