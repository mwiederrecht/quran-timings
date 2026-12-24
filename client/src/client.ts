import type { Bundle, Index, Lookup, Recording, RecordingSummary, SurahCoverage, SurahTimings, AyahTiming, Name, SurahAyahs, RecordingAyahs, SurahAyahsAllRecordings, JumpTable } from "./types.js";

/** The API root. Mirrors with the same layout: the jsDelivr URL below, or a local copy of v1/. */
export const DEFAULT_BASE_URL = "https://quran.software/timings/v1/";
export const JSDELIVR_BASE_URL = "https://cdn.jsdelivr.net/gh/mwiederrecht/quran-timings@main/v1/";

export interface ClientOptions {
  /** API root ending in "/". Default DEFAULT_BASE_URL. */
  baseUrl?: string;
  /** a fetch implementation (default globalThis.fetch: browsers, Node 18+, Deno, Bun, React Native) */
  fetch?: typeof fetch;
  /** keep fetched JSON in memory (default true) */
  cache?: boolean;
}

export interface LookupQuery {
  /** mp3quran.net moshaf id (API v3 `moshaf[].id`) */
  mp3quranMoshaf?: number;
  /** Quran Foundation recitation id */
  qfRecitation?: number;
  /** QUL (qul.tarteel.ai) recitation id */
  qulRecitation?: number;
  /** an audio file URL you already play: matched against each recording's audio folder.
   * A match means "same folder"; compare the file's SHA-256 (verifyAudio) to be sure. */
  audioUrl?: string;
}

export class TimingsError extends Error {
  constructor(message: string, readonly status?: number, readonly url?: string) {
    super(message);
    this.name = "TimingsError";
  }
}

export interface Client {
  baseUrl: string;
  getIndex(): Promise<Index>;
  /** every recording, newest data first in `updated` */
  getRecordings(): Promise<RecordingSummary[]>;
  /** reciters (people), each with the ids of their recordings */
  getReciters(): Promise<(Name & { recordings: string[] })[]>;
  getRecording(id: string): Promise<Recording>;
  /** one surah of one recording: audio file + ayah and word timings */
  getSurahTimings(recording: string, surah: number): Promise<SurahTimings>;
  /** ayah starts and ends of one surah (small file, no word timings) */
  getAyahTimings(recording: string, surah: number): Promise<SurahAyahs>;
  /** one ayah with its words (fetches the surah, then picks the ayah) */
  getAyahTimings(recording: string, surah: number, ayah: number): Promise<AyahTiming>;
  /** exact places to start in a surah whose file a browser cannot jump in by itself; null when a plain jump is right */
  getJumpTable(recording: string, surah: number): Promise<JumpTable | null>;
  /** every ayah of a whole recording, in one small file */
  getRecordingAyahs(recording: string): Promise<RecordingAyahs>;
  /** one surah's ayah timings in every recording that has it */
  getSurahAyahsAllRecordings(surah: number): Promise<SurahAyahsAllRecordings>;
  /** which recordings cover a surah */
  getSurahCoverage(surah: number): Promise<SurahCoverage>;
  /** find a recording id from an id or audio URL you already use; null if not in the library */
  lookup(q: LookupQuery): Promise<string | null>;
  /** all surahs of one recording in one file (about 2 MB, ~400 kB gzipped), to store for offline use */
  getBundle(recording: string): Promise<Bundle>;
}

export function createClient(opts: ClientOptions = {}): Client {
  const base = (opts.baseUrl || DEFAULT_BASE_URL).replace(/\/?$/, "/");
  const f = opts.fetch || (globalThis.fetch?.bind(globalThis) as typeof fetch);
  if (!f) throw new TimingsError("No fetch available: pass { fetch } (Node < 18?)");
  const memo = new Map<string, Promise<unknown>>();

  function get<T>(path: string): Promise<T> {
    const url = base + path;
    if (opts.cache !== false && memo.has(url)) return memo.get(url) as Promise<T>;
    const p = f(url).then(async (r) => {
      if (!r.ok) throw new TimingsError(r.status === 404 ? `Not in the library: ${path}` : `HTTP ${r.status} for ${url}`, r.status, url);
      return (await r.json()) as T;
    });
    if (opts.cache !== false) { memo.set(url, p); p.catch(() => memo.delete(url)); }
    return p;
  }
  const checkSurah = (n: number) => { if (!Number.isInteger(n) || n < 1 || n > 114) throw new TimingsError(`Surah must be 1-114, got ${n}`); };
  const enc = encodeURIComponent;

  const client: Client = {
    baseUrl: base,
    getIndex: () => get<Index>("index.json"),
    getRecordings: () => get<{ recordings: RecordingSummary[] }>("recordings.json").then((r) => r.recordings),
    getReciters: () => get<{ reciters: (Name & { recordings: string[] })[] }>("reciters.json").then((r) => r.reciters),
    getRecording: (id) => get<Recording>(`recordings/${enc(id)}.json`),
    getSurahTimings: async (id, n) => { checkSurah(n); return get<SurahTimings>(`recordings/${enc(id)}/surahs/${n}.json`); },
    async getAyahTimings(id: string, n: number, a?: number): Promise<any> {
      if (a === undefined) { checkSurah(n); return get<SurahAyahs>(`recordings/${enc(id)}/surahs/${n}/ayahs.json`); }
      const t = await client.getSurahTimings(id, n);
      const x = t.ayahs.find((v) => v.ayah === a);
      if (!x) throw new TimingsError(`No ayah ${n}:${a} in ${id}`, 404);
      return x;
    },
    async getJumpTable(id, n) {
      const t = await client.getSurahTimings(id, n);
      return t.jump === "table" ? get<JumpTable>(`recordings/${enc(id)}/surahs/${n}/jump.json`) : null;
    },
    getRecordingAyahs: (id) => get<RecordingAyahs>(`recordings/${enc(id)}/ayahs.json`),
    getSurahAyahsAllRecordings: async (n) => { checkSurah(n); return get<SurahAyahsAllRecordings>(`surahs/${n}/ayahs.json`); },
    getSurahCoverage: async (n) => { checkSurah(n); return get<SurahCoverage>(`surahs/${n}.json`); },
    async lookup(q) {
      const L = await get<Lookup>("lookup.json");
      if (q.mp3quranMoshaf != null) return L.mp3quran_moshaf[String(q.mp3quranMoshaf)] ?? null;
      if (q.qfRecitation != null) return L.qf_recitation[String(q.qfRecitation)] ?? null;
      if (q.qulRecitation != null) return L.qul_recitation[String(q.qulRecitation)] ?? null;
      if (q.audioUrl) {
        const u = q.audioUrl.replace(/^http:/, "https:");
        for (const [prefix, id] of Object.entries(L.audio_base)) if (u.startsWith(prefix.replace(/^http:/, "https:"))) return id;
      }
      return null;
    },
    getBundle: (id) => get<Bundle>(`recordings/${enc(id)}/bundle.json`),
  };
  return client;
}

/**
 * A client that answers from a bundle you stored earlier (getBundle()), with no network.
 * Only that recording's calls work; the others throw.
 */
export function createOfflineClient(bundle: Bundle): Pick<Client, "getRecording" | "getSurahTimings" | "getAyahTimings" | "getJumpTable"> {
  const id = bundle.recording.id;
  const surah = (r: string, n: number) => {
    const t = r === id ? bundle.surahs[String(n)] : undefined;
    if (!t) throw new TimingsError(`Not in this bundle: ${r} surah ${n}`, 404);
    return t;
  };
  return {
    getRecording: async (r) => { if (r !== id) throw new TimingsError(`Not in this bundle: ${r}`, 404); return bundle.recording; },
    getSurahTimings: async (r, n) => surah(r, n),
    getJumpTable: async (r, n) => {
      if (surah(r, n).jump !== "table") return null;
      const j = bundle.jumps?.[String(n)];
      if (!j) throw new TimingsError(`No jump table in this bundle: ${r} surah ${n}`, 404);
      return j;
    },
    getAyahTimings: async (r: string, n: number, a?: number): Promise<any> => {
      const t = surah(r, n);
      if (a === undefined) {
        const { url, bytes, sha256, duration_ms } = t.audio;
        return { recording: r, surah: n, version: t.version, audio: { url, bytes, sha256, duration_ms }, preamble: t.preamble, ayahs: t.ayahs.map((v) => [v.ayah, v.start, v.end]), ...(t.jump ? { jump: t.jump } : {}) };
      }
      const x = t.ayahs.find((v) => v.ayah === a);
      if (!x) throw new TimingsError(`No ayah ${n}:${a} in ${r}`, 404);
      return x;
    },
  };
}
