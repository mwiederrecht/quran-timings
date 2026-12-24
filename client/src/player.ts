import type { JumpTable, SurahTimings } from "./types.js";
import type { MediaLike } from "./sync.js";
import { TimingsError } from "./client.js";
import { pieceEnd, pointIndex } from "./jump.js";
import { frames, withSilence } from "./mp3.js";

/*
 * Starting an mp3 in the middle, exactly.
 *
 * A browser finds a moment in an mp3 of changing bitrate by guessing, and may land seconds away while its clock claims
 * to be right. It does count correctly from wherever a file begins. So for such a file we ask the publisher's server for
 * the bytes from the right place on, in pieces that end where the reciter is silent, and give each piece to an <audio>
 * element as a file of its own. Nothing is sought inside an mp3, and the sound is the publisher's own, unchanged.
 * A file of constant bitrate is played by one <audio> element in the usual way.
 */

/** a moment in ms, or the start of an ayah, or of a word in it */
export type Place = number | { ayah: number; word?: number };
export type PlayerEvent = "play" | "playing" | "pause" | "waiting" | "timeupdate" | "seeking" | "seeked" | "ended" | "error" | "loadedmetadata" | "canplay";

/** Plays one surah at a time; the parts of an <audio> element most players use, with jumps that land where they should. */
export interface Player extends MediaLike {
  /** Take a surah (and its jump table, from getJumpTable()). Stops what was playing, with a "pause" event. */
  open(timings: SurahTimings, table?: JumpTable | null): void;
  /**
   * Go to a place; it goes on playing if it was playing. Resolves to true when it is there, to false when a newer jump
   * (or another surah) has taken its place meanwhile; rejects only when the audio cannot be had.
   * Starts a little early so that the first letter is not cut: `leadMs`, by default 150 before an ayah, 50 before a word,
   * 0 for a time in ms.
   */
  jumpTo(place: Place, opts?: { leadMs?: number }): Promise<boolean>;
  /** Call it straight from a tap or click the first time (browsers want that); it may come right after jumpTo().
   * Rejects when the browser does not allow sound yet (NotAllowedError) or the audio cannot be had; not when you pause meanwhile. */
  play(): Promise<void>;
  pause(): void;
  /** seconds from the start of the surah's file, as in <audio>; set it to jump */
  currentTime: number;
  /** The time in ms to look up words and ayahs by: currentTime * 1000, but already the start of the ayah or word you jumped to
   * during the moment of lead before it. syncAudio() uses it. */
  readonly position: number;
  /** seconds; NaN until it is known */
  readonly duration: number;
  readonly paused: boolean;
  readonly ended: boolean;
  readonly seeking: boolean;
  /** why it stopped, after an "error" event. play() or jumpTo() tries again. */
  readonly error: Error | null;
  playbackRate: number;
  volume: number;
  muted: boolean;
  /** true while this surah is played through its jump table */
  readonly usesTable: boolean;
  /** the two <audio> elements inside, for Web Audio (set crossOrigin = "anonymous" on both before open()) or settings of your own */
  readonly elements: readonly [HTMLAudioElement, HTMLAudioElement];
  addEventListener(type: PlayerEvent | (string & {}), fn: () => void): void;
  removeEventListener(type: PlayerEvent | (string & {}), fn: () => void): void;
  /** stop, and let go of everything held in memory */
  close(): void;
}

interface Piece {
  bytes: Uint8Array; at: [number, number][];
  /** ms in the surah: where its first and last sound are */
  from: number; to: number;
  /** the point it ends at (points.length: the end of the file) */
  next: number;
  /** ms of sound received per ms of waiting */
  speed: number;
}
/** a piece in an element: its sound starts at `from`, after `lead` ms of silence; its clock is never shown below `floor` */
interface Loaded { piece: Piece; from: number; to: number; lead: number; floor: number }

const EVENTS: PlayerEvent[] = ["play", "playing", "pause", "waiting", "timeupdate", "seeking", "seeked", "ended", "error", "loadedmetadata", "canplay"];
// A piece ends between these (ms after the place asked for): the first is short, so that the sound starts soon.
const FIRST = [6000, 14000], NEXT = [60000, 150000];
const aborted = () => Object.assign(new Error("replaced by a newer jump"), { name: "AbortError" });
const isAbort = (e: any) => e?.name === "AbortError";
const now = () => performance.now();

/** `lead` of Safari: its clock runs for up to a second before the first sound of a new file is heard, so the first word
 * would be lost. There each piece starts with this much true silence, and a following piece starts that much earlier,
 * under the end of the one before. */
function silenceNeeded(): number {
  const ua = globalThis.navigator?.userAgent || "";
  return /AppleWebKit/.test(ua) && !/Chrome|Chromium|Android/.test(ua) ? 1000 : 0;
}

/** a tenth of a second of nothing, as a wav */
function silence(): Blob {
  const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer), s = (o: number, t: string) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  s(0, "RIFF"); v.setUint32(4, 36 + n, true); s(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); s(36, "data"); v.setUint32(40, n, true);
  b.fill(128, 44);
  return new Blob([b], { type: "audio/wav" });
}

/**
 * A player for the library's recordings, in the browser.
 *
 *   const player = createPlayer();
 *   player.open(t, await qt.getJumpTable(id, n));     // t from getSurahTimings(id, n)
 *   syncAudio(player, t, highlight);
 *   button.onclick = () => { player.jumpTo({ ayah: 5 }); player.play(); };
 */
export function createPlayer(): Player {
  if (typeof Audio === "undefined") throw new TimingsError("createPlayer() needs a browser. Elsewhere, use getJumpTable() and jumpPoint() with your own player.");
  return new TablePlayer();
}

class TablePlayer implements Player {
  readonly elements: [HTMLAudioElement, HTMLAudioElement] = [new Audio(), new Audio()];
  error: Error | null = null;
  private k = 0;                                  // the element that sounds now
  private listeners = new Map<string, Set<() => void>>();
  private timings: SurahTimings | null = null;
  private table: JumpTable | null = null;
  private rate = 1;
  private aim: [from: number, to: number] | null = null;  // the lead before the place jumped to, in ms
  private lead = silenceNeeded();
  private unlocked = false;
  private nothing = "";
  // --- playing through a table ---
  private gen = 0;                                // every jump makes the work of the one before void
  private stop: AbortController | null = null;
  private job: Promise<boolean> | null = null;
  private on = false;                             // should it be playing?
  private over = false;
  private pending = false;                        // on the way to `pos`
  private pos = 0;                                // ms
  private cur: Loaded | null = null;
  private following: Loaded | null = null;        // the next piece, ready in the other element
  private starved = false;                        // a piece ended before the next one had come
  private early = false;                          // the next piece already runs, in its silence
  private joining: Loaded | null = null;
  private joinTimer: any;
  private retryTimer: any;
  private lag = 0;                                // how long an element takes from play() to its first sound

  constructor() {
    this.elements.forEach((e, i) => { e.preload = "auto"; for (const t of EVENTS) e.addEventListener(t, () => this.heard(t, e, i)); });
  }

  private get el(): HTMLAudioElement { return this.elements[this.k]; }
  private get other(): HTMLAudioElement { return this.elements[1 - this.k]; }

  addEventListener(type: string, fn: () => void): void { let s = this.listeners.get(type); if (!s) this.listeners.set(type, (s = new Set())); s.add(fn); }
  removeEventListener(type: string, fn: () => void): void { this.listeners.get(type)?.delete(fn); }
  private emit(type: PlayerEvent): void { for (const fn of [...(this.listeners.get(type) || [])]) fn(); }

  // what the elements say, and what of it our listeners should hear
  private heard(t: PlayerEvent, e: HTMLAudioElement, i: number): void {
    if (i !== this.k) return;
    if (!this.table) {
      if (!this.timings) return;
      if (t === "error") this.error = this.mediaError(e);
      return this.emit(t);
    }
    if (!this.cur || this.pending || !this.hasPiece(e)) return;
    if (t === "ended") return this.advance();
    if (t === "pause") {
      if (e.ended || !this.on || !e.paused) return;     // the end of a piece, or our own pause(), which has said so already
      this.on = false;                                   // the phone paused it: a call, another app
      return this.emit("pause");
    }
    if (t === "error") return this.fail(this.mediaError(e));
    if (t === "timeupdate") this.prepareJoin(e);
    if (t === "timeupdate" || t === "playing" || t === "waiting") this.emit(t);
  }
  private mediaError(e: HTMLAudioElement): Error { return new TimingsError(`The audio could not be played: ${e.error?.message || "code " + e.error?.code}`, undefined, this.timings?.audio.url); }

  // ------------------------------------------------------------------ the public part
  get usesTable(): boolean { return !!this.table; }

  open(t: SurahTimings, table: JumpTable | null = null): void {
    if (t.jump === "table" && !table) throw new TimingsError(`Surah ${t.surah} of ${t.recording} needs its jump table: player.open(t, await qt.getJumpTable("${t.recording}", ${t.surah}))`);
    if (table && table.audio.sha256 !== t.audio.sha256) throw new TimingsError("This jump table belongs to another audio file");
    const was = !!this.timings && !this.paused;
    this.drop();
    this.timings = null;                                 // the old surah is silent now, and says no more
    this.table = null;
    if (was) this.emit("pause");
    this.timings = t;
    this.table = table;
    if (table) {
      for (const e of this.elements) if (e.src && e.src !== this.nothing) { e.removeAttribute("src"); e.load(); }  // a whole file from before
      this.pos = 0;
      this.pending = true;
      return this.emit("loadedmetadata");
    }
    const e = this.el;
    e.preload = "metadata";
    e.src = t.audio.url;
    e.defaultPlaybackRate = e.playbackRate = this.rate;
  }

  async jumpTo(place: Place, opts: { leadMs?: number } = {}): Promise<boolean> {
    const t = this.need();
    let ms: number, to: number, lead = 0;
    if (typeof place === "number") ms = to = place;
    else {
      const a = t.ayahs.find((x) => x.ayah === place.ayah);
      const w = place.word == null ? undefined : a?.words.find((x) => x[0] === place.word);
      if (!a || (place.word != null && !w)) throw new TimingsError(`No ${t.surah}:${place.ayah}${place.word != null ? ":" + place.word : ""} in ${t.recording}`, 404);
      ms = w ? w[1] : a.words.length ? Math.min(a.start, a.words[0][1]) : a.start;
      to = w ? ms : Math.max(a.start, a.words[0]?.[1] ?? 0);   // the first word may begin a few ms after its ayah
      lead = w ? 50 : 150;
    }
    ms = Math.max(0, ms - (opts.leadMs ?? lead));
    this.aim = to > ms ? [ms, to] : null;
    if (this.table) return this.go(ms);
    const e = this.el, g = ++this.gen, sec = ms / 1000;
    this.reload();
    e.currentTime = sec;                                 // before the file is known this is where it will start...
    if (e.readyState < 1) {
      if (!(await this.next(e, "loadedmetadata")) || g !== this.gen) return false;
      if (!e.seeking && Math.abs(e.currentTime - sec) > 0.05) e.currentTime = sec;   // ...in most browsers
    }
    return !e.seeking || ((await this.next(e, "seeked")) && g === this.gen);
  }
  /** wait for an event of an element: true; false if its file is taken away meanwhile */
  private next(e: HTMLAudioElement, type: string): Promise<boolean> {
    return new Promise((ok, no) => {
      const done = (ev: Event) => { for (const t of [type, "error", "emptied"]) e.removeEventListener(t, done); ev.type === "error" ? no(this.mediaError(e)) : ok(ev.type === type); };
      for (const t of [type, "error", "emptied"]) e.addEventListener(t, done);
    });
  }
  /** a constant file after an error: ask for it again */
  private reload(): void {
    if (!this.error) return;
    const e = this.el, s = e.currentTime;
    this.error = null;
    e.load();
    e.currentTime = s;
  }

  play(): Promise<void> {
    this.need();
    this.unlock();
    const quietly = (e: any) => { if (!isAbort(e)) throw e; };
    if (!this.table) { this.reload(); return this.el.play().catch(quietly); }
    const was = this.on;
    if (this.over) this.go(0);
    this.on = true;
    if (!was) this.emit("play");
    if (!this.pending && this.cur) return this.start().catch(quietly);
    if (this.job) this.emit("waiting");
    return (this.job || this.go(this.pos)).then(() => {});  // a jump starts the sound itself when it arrives
  }

  pause(): void {
    if (!this.table) return this.el.pause();
    const was = this.on;
    this.on = false;
    this.unjoin();
    for (const e of this.elements) e.pause();
    if (was) this.emit("pause");
  }

  get currentTime(): number {
    if (!this.table) return this.el.currentTime;
    if (this.pending || !this.cur) return this.pos / 1000;
    const p = this.cur;
    return Math.min(p.to, Math.max(p.floor, p.from - p.lead + this.el.currentTime * 1000)) / 1000;
  }
  set currentTime(s: number) {
    this.aim = null;
    if (!this.table) this.el.currentTime = s;
    else this.go(Math.max(0, s) * 1000);
  }
  get position(): number {
    const ms = this.currentTime * 1000, a = this.aim;
    // (a file starts on a whole frame, up to 30 ms before the place asked for)
    return a && ms > a[0] - 60 && ms < a[1] ? a[1] : ms;
  }
  get duration(): number { return this.table ? this.table.end[0] / 1000 : this.el.duration; }
  get paused(): boolean { return this.table ? !this.on : this.el.paused; }
  get ended(): boolean { return this.table ? this.over : this.el.ended; }
  get seeking(): boolean { return this.table ? !!this.job : this.el.seeking; }
  get playbackRate(): number { return this.rate; }
  set playbackRate(r: number) { this.rate = r; this.unjoin(); for (const e of this.elements) e.defaultPlaybackRate = e.playbackRate = r; }
  get volume(): number { return this.el.volume; }
  set volume(v: number) { for (const e of this.elements) e.volume = v; }
  get muted(): boolean { return this.el.muted; }
  set muted(v: boolean) { for (const e of this.elements) e.muted = v; }

  close(): void {
    this.drop();
    this.timings = this.table = null;
    for (const e of this.elements) { e.removeAttribute("src"); e.load(); }
  }

  private need(): SurahTimings { if (!this.timings) throw new TimingsError("Open a surah first: player.open(timings, table)"); return this.timings; }

  /** A phone lets an element sound only after play() was called on it inside a tap. The second one has to start by
   * itself later, and the first only when its bytes have come: so call play() on both now, on silence. */
  private unlock(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    const nothing = (this.nothing = URL.createObjectURL(silence()));
    this.elements.forEach((e, i) => {
      if (!e.src) { e.src = nothing; e.play().then(() => { if (e.src === nothing) e.pause(); }).catch(() => {}); }
      else if (this.table) { e.play().catch(() => {}); if (i !== this.k) e.pause(); }
    });
  }
  private hasPiece(e: HTMLAudioElement): boolean { return e.src.startsWith("blob:") && e.src !== this.nothing; }

  // ------------------------------------------------------------------ pieces
  private drop(): void {
    this.gen++;
    this.stop?.abort();
    this.stop = null;
    this.unjoin();
    clearTimeout(this.retryTimer);
    for (const e of this.elements) {
      e.pause();
      if (this.hasPiece(e)) { URL.revokeObjectURL(e.src); e.removeAttribute("src"); }
    }
    this.cur = this.following = null;
    this.job = this.aim = null;
    this.error = null;
    this.on = this.over = this.pending = this.early = this.starved = false;
  }

  /** the bytes from point i up to a silence between min and max ms after `from` */
  private async fetchPiece(i: number, from: number, [min, max]: number[], signal: AbortSignal): Promise<Piece> {
    const t = this.table!, { url, bytes: size } = t.audio, next = pieceEnd(t, i, from, min, max);
    const [a, first] = t.points[i], [b, last] = next < t.points.length ? t.points[next] : t.end, t0 = now();
    const r = await fetch(url, { headers: { Range: `bytes=${first}-${last - 1}` }, signal }).catch((e) => {
      throw isAbort(e) ? e : new TimingsError("The audio could not be fetched: no connection, or the publisher's server does not let web pages read its files (source.audio_server.cross_origin in the recording)", undefined, url);
    });
    if (r.status !== 206) { r.body?.cancel().catch(() => {}); throw new TimingsError(r.status === 200 ? "The publisher's server did not give a part of the file" : `HTTP ${r.status} for ${url}`, r.status, url); }
    const total = r.headers.get("Content-Range")?.split("/")[1];
    const bytes = new Uint8Array(await r.arrayBuffer()), f = frames(bytes);
    // the right sound or none
    if (bytes.length !== last - first || (total && total !== "*" && +total !== size) || f.at.length < 2 || Math.abs(f.ms - (b - a)) > 300) throw new TimingsError("The publisher's file is not the file these timings were made on", 409, url);
    return { bytes, at: f.at, from: a, to: b, next, speed: f.ms / Math.max(1, now() - t0) };
  }

  /** put a piece, from its frame at or before `ms` on, into an element */
  private put(e: HTMLAudioElement, p: Piece, ms: number, lead: number): Loaded {
    let a = 0, z = p.at.length - 1;
    while (a < z) { const m = (a + z + 1) >> 1; if (p.from + p.at[m][1] <= ms + 0.5) a = m; else z = m - 1; }
    const old = this.hasPiece(e) ? e.src : "";
    e.preload = "auto";
    const q = lead && a + 1 < p.at.length ? withSilence(p.bytes, p.at, a, lead) : { parts: [p.bytes.subarray(p.at[a][0])], lead: 0 };
    e.src = URL.createObjectURL(new Blob(q.parts as BlobPart[], { type: "audio/mpeg" }));
    if (old) URL.revokeObjectURL(old);
    e.defaultPlaybackRate = e.playbackRate = this.rate;
    e.load();
    const from = p.from + p.at[a][1];
    return { piece: p, from, to: p.to, lead: q.lead, floor: q.lead ? from : 0 };
  }

  /** An iPhone may load nothing before play(), not even from memory: the bytes are here, so go on after a moment anyway. */
  private ready(e: HTMLAudioElement, signal: AbortSignal): Promise<void> {
    return new Promise((ok, no) => {
      const types = ["canplay", "loadeddata", "error"];
      const end = (f: () => void) => { clearTimeout(timer); for (const t of types) e.removeEventListener(t, look); signal.removeEventListener("abort", look); f(); };
      const look = () => { if (signal.aborted) end(() => no(aborted())); else if (e.error) end(() => no(this.mediaError(e))); else if (e.readyState >= 3) end(ok); };
      const timer = setTimeout(() => end(ok), 1200);
      for (const t of types) e.addEventListener(t, look);
      signal.addEventListener("abort", look);
      look();
    });
  }

  private go(ms: number): Promise<boolean> {
    const t = this.table!;
    ms = Math.min(ms, t.end[0] - 100);
    const have = [this.cur?.piece, this.following?.piece].find((p) => p && ms >= p.from && ms < p.to - 50);
    const g = ++this.gen;
    this.stop?.abort();
    const { signal } = (this.stop = new AbortController());
    clearTimeout(this.retryTimer);
    this.unjoin();
    this.pending = true;                                 // before the elements are paused: that is not news
    for (const e of this.elements) e.pause();
    this.following = null;
    this.error = null;
    this.over = this.early = this.starved = false;
    this.pos = ms;
    if (!have && this.on) this.emit("waiting");
    const job = (async () => {
      const p = have || (await this.fetchPiece(pointIndex(t.points, ms), ms, FIRST, signal));
      if (g !== this.gen) throw aborted();
      this.cur = this.put(this.el, p, ms, this.lead);
      await this.ready(this.el, signal);
      if (g !== this.gen) throw aborted();
      this.pending = false;
      this.job = null;
      this.emit("canplay");
      this.emit("seeked");
      this.emit("timeupdate");
      this.fetchNext();
      if (this.on) await this.start();
      return true;
    })().catch((e) => {
      if (g !== this.gen) return false;
      if (isAbort(e)) return true;                       // it is there, and was paused before it sounded
      if (e?.name !== "NotAllowedError") this.fail(e);
      throw e;
    });
    this.job = job;
    this.emit("seeking");
    job.catch(() => {});                                 // whoever does not wait for it hears of it by the "error" event
    return job;
  }

  private fail(e: Error): void {
    this.pos = this.currentTime * 1000;
    this.stop?.abort();
    this.gen++;
    this.unjoin();
    clearTimeout(this.retryTimer);
    this.pending = true;                                 // play() then starts again from here
    this.cur = this.following = null;
    this.job = null;
    this.starved = this.early = false;
    for (const x of this.elements) x.pause();
    const was = this.on;
    this.on = false;
    this.error = e;
    this.emit("error");
    if (was) this.emit("pause");
  }

  private start(): Promise<void> {
    const e = this.el, t0 = now();
    e.playbackRate = this.rate;
    if (this.early) this.other.play().catch(() => {});    // the next one was already running in its silence
    return e.play().then(() => this.measureLag(e, t0)).catch((err) => {
      if (err?.name === "NotAllowedError" && this.on) { this.on = false; this.emit("pause"); }
      throw err;
    });
  }

  /** fetch the piece after this one while it plays */
  private fetchNext(tries = 0): void {
    const c = this.cur, g = this.gen, e = this.other;
    if (!c || !this.stop || c.piece.next >= this.table!.points.length) return;
    // on a slow line a shorter piece, which is here well before this one ends
    const max = Math.max(10000, Math.min(NEXT[1], (c.to - this.currentTime * 1000) * c.piece.speed * 0.4));
    const good = () => g === this.gen && c === this.cur;
    // (the element may still be sounding the last moment of the piece before: leave it that)
    Promise.all([this.fetchPiece(c.piece.next, c.to, [(max * NEXT[0]) / NEXT[1], max], this.stop.signal), new Promise((k) => setTimeout(k, 700))]).then(([p]) => {
      if (!good()) return;
      // its silence runs under the end of this piece, so it may be longer when there is time for it
      this.following = this.put(e, p, p.from, this.lead && c.to - this.currentTime * 1000 > 3500 * this.rate ? 2 * this.lead : this.lead);
      if (this.starved) { this.starved = false; this.advance(); }
    }).catch((err) => {
      if (!good() || isAbort(err)) return;
      const hopeless = err?.status === 200 || err?.status === 409 || err?.status === 416 || err?.status === 404;
      if (this.starved && (tries > 1 || hopeless)) return this.fail(err);
      this.retryTimer = setTimeout(() => { if (good()) this.fetchNext(tries + 1); }, this.starved ? 1000 : 4000);
    });
  }

  /** An element needs a moment before it sounds (`lag`): start the next piece that much before this one's end, so that
   * no gap is heard. When the timer comes late (a phone in the pocket), "ended" does it. */
  private prepareJoin(e: HTMLAudioElement): void {
    const c = this.cur!, f = this.following;
    if (!f || this.joining === c || this.early || e.paused) return;
    const left = (c.to - c.from + c.lead - f.lead) / 1000 - e.currentTime;
    if (left > (f.lead ? 1.6 : 0.7) * Math.max(1, this.rate)) return;
    this.joining = c;
    this.joinTimer = setTimeout(() => {
      if (this.cur === c && this.on && !this.pending && this.following === f && !e.paused) f.lead ? this.startEarly() : this.advance();
    }, Math.max(0, (left * 1000) / this.rate - this.lag - (f.lead ? 0 : 40)));   // 40: from "playing" to sound
  }
  private unjoin(): void { clearTimeout(this.joinTimer); this.joining = null; }

  /** the next piece runs through its silence while this one sounds to its end ("ended" then moves the clock over) */
  private startEarly(): void {
    this.early = true;
    const e = this.other, t0 = now();
    e.playbackRate = this.rate;
    e.play().then(() => this.measureLag(e, t0)).catch(() => {});
  }

  /** How long after play() an element sounds. Safari says "playing" long before its clock moves, and may hold a file back
   * a second time: look at the clock itself there, once it has settled. */
  private measureLag(e: HTMLAudioElement, t0: number): void {
    if (!this.lead) { this.lag = Math.min(250, now() - t0); return; }
    const src = e.src, c0 = e.currentTime, rate = this.rate;
    if (c0 >= 0.1) return;
    let same = true;
    const no = () => { same = false; };
    for (const t of ["pause", "seeking"]) e.addEventListener(t, no);
    setTimeout(() => {
      for (const t of ["pause", "seeking"]) e.removeEventListener(t, no);
      if (same && e.src === src && !e.paused && this.rate === rate) this.lag = Math.max(0, Math.min(1000, now() - t0 - ((e.currentTime - c0) * 1000) / rate - 80));
    }, 1800);
  }

  /** a piece has played to its end, at a breath: the next one carries on */
  private advance(): void {
    const c = this.cur;
    if (!c) return;
    if (c.piece.next >= this.table!.points.length) { this.on = false; this.over = true; this.emit("pause"); return this.emit("ended"); }
    if (!this.following) { this.starved = true; return this.emit("waiting"); }
    this.k = 1 - this.k;
    this.cur = this.following;
    this.following = null;
    this.early = false;
    this.unjoin();
    if (this.on) this.start().catch((e) => { if (!isAbort(e) && this.on) { this.on = false; this.emit("pause"); } });
    this.fetchNext();
  }
}
