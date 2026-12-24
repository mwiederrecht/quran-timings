// src/client.ts
var DEFAULT_BASE_URL = "https://quran.software/timings/v1/";
var JSDELIVR_BASE_URL = "https://cdn.jsdelivr.net/gh/mwiederrecht/quran-timings@main/v1/";
var TimingsError = class extends Error {
  constructor(message, status, url) {
    super(message);
    this.status = status;
    this.url = url;
    this.name = "TimingsError";
  }
};
function createClient(opts = {}) {
  const base = (opts.baseUrl || DEFAULT_BASE_URL).replace(/\/?$/, "/");
  const f = opts.fetch || globalThis.fetch?.bind(globalThis);
  if (!f) throw new TimingsError("No fetch available: pass { fetch } (Node < 18?)");
  const memo = /* @__PURE__ */ new Map();
  function get(path) {
    const url = base + path;
    if (opts.cache !== false && memo.has(url)) return memo.get(url);
    const p = f(url).then(async (r) => {
      if (!r.ok) throw new TimingsError(r.status === 404 ? `Not in the library: ${path}` : `HTTP ${r.status} for ${url}`, r.status, url);
      return await r.json();
    });
    if (opts.cache !== false) {
      memo.set(url, p);
      p.catch(() => memo.delete(url));
    }
    return p;
  }
  const checkSurah = (n) => {
    if (!Number.isInteger(n) || n < 1 || n > 114) throw new TimingsError(`Surah must be 1-114, got ${n}`);
  };
  const enc = encodeURIComponent;
  const client = {
    baseUrl: base,
    getIndex: () => get("index.json"),
    getRecordings: () => get("recordings.json").then((r) => r.recordings),
    getReciters: () => get("reciters.json").then((r) => r.reciters),
    getRecording: (id) => get(`recordings/${enc(id)}.json`),
    getSurahTimings: async (id, n) => {
      checkSurah(n);
      return get(`recordings/${enc(id)}/surahs/${n}.json`);
    },
    async getAyahTimings(id, n, a) {
      if (a === void 0) {
        checkSurah(n);
        return get(`recordings/${enc(id)}/surahs/${n}/ayahs.json`);
      }
      const t = await client.getSurahTimings(id, n);
      const x = t.ayahs.find((v) => v.ayah === a);
      if (!x) throw new TimingsError(`No ayah ${n}:${a} in ${id}`, 404);
      return x;
    },
    async getJumpTable(id, n) {
      const t = await client.getSurahTimings(id, n);
      return t.jump === "table" ? get(`recordings/${enc(id)}/surahs/${n}/jump.json`) : null;
    },
    getRecordingAyahs: (id) => get(`recordings/${enc(id)}/ayahs.json`),
    getSurahAyahsAllRecordings: async (n) => {
      checkSurah(n);
      return get(`surahs/${n}/ayahs.json`);
    },
    getSurahCoverage: async (n) => {
      checkSurah(n);
      return get(`surahs/${n}.json`);
    },
    async lookup(q) {
      const L = await get("lookup.json");
      if (q.mp3quranMoshaf != null) return L.mp3quran_moshaf[String(q.mp3quranMoshaf)] ?? null;
      if (q.qfRecitation != null) return L.qf_recitation[String(q.qfRecitation)] ?? null;
      if (q.qulRecitation != null) return L.qul_recitation[String(q.qulRecitation)] ?? null;
      if (q.audioUrl) {
        const u = q.audioUrl.replace(/^http:/, "https:");
        for (const [prefix, id] of Object.entries(L.audio_base)) if (u.startsWith(prefix.replace(/^http:/, "https:"))) return id;
      }
      return null;
    },
    getBundle: (id) => get(`recordings/${enc(id)}/bundle.json`)
  };
  return client;
}
function createOfflineClient(bundle) {
  const id = bundle.recording.id;
  const surah = (r, n) => {
    const t = r === id ? bundle.surahs[String(n)] : void 0;
    if (!t) throw new TimingsError(`Not in this bundle: ${r} surah ${n}`, 404);
    return t;
  };
  return {
    getRecording: async (r) => {
      if (r !== id) throw new TimingsError(`Not in this bundle: ${r}`, 404);
      return bundle.recording;
    },
    getSurahTimings: async (r, n) => surah(r, n),
    getJumpTable: async (r, n) => {
      if (surah(r, n).jump !== "table") return null;
      const j = bundle.jumps?.[String(n)];
      if (!j) throw new TimingsError(`No jump table in this bundle: ${r} surah ${n}`, 404);
      return j;
    },
    getAyahTimings: async (r, n, a) => {
      const t = surah(r, n);
      if (a === void 0) {
        const { url, bytes, sha256, duration_ms } = t.audio;
        return { recording: r, surah: n, version: t.version, audio: { url, bytes, sha256, duration_ms }, preamble: t.preamble, ayahs: t.ayahs.map((v) => [v.ayah, v.start, v.end]), ...t.jump ? { jump: t.jump } : {} };
      }
      const x = t.ayahs.find((v) => v.ayah === a);
      if (!x) throw new TimingsError(`No ayah ${n}:${a} in ${r}`, 404);
      return x;
    }
  };
}

// src/time.ts
var cache = /* @__PURE__ */ new WeakMap();
function words(t, opts = {}) {
  let c = cache.get(t);
  if (!c) {
    const main = [];
    for (const a of t.ayahs) for (const [word, start, end] of a.words) main.push({ ayah: a.ayah, word, start, end, repeat: false });
    const rep = [];
    for (const p of t.repeats || []) for (const [ayah2, word, start, end] of p.words) rep.push({ ayah: ayah2, word, start, end, repeat: true });
    const byStart = (x, y) => x.start - y.start || x.end - y.end;
    c = { words: main.slice().sort(byStart), withRepeats: main.concat(rep).sort(byStart) };
    cache.set(t, c);
  }
  return opts.repeats === false ? c.words : c.withRepeats;
}
function floorIndex(list, ms) {
  let lo = 0, hi = list.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = lo + hi >> 1;
    if (list[mid].start <= ms) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}
function wordAt(t, ms, opts = {}) {
  const list = words(t, opts);
  const i = floorIndex(list, ms);
  if (i < 0) return null;
  const w = list[i];
  if (ms < w.end) return w;
  if (!opts.hold) return null;
  const a = ayahAt(t, ms);
  return a && a.ayah === w.ayah ? w : null;
}
function ayahAt(t, ms) {
  const i = floorIndex(t.ayahs, ms);
  if (i < 0) return null;
  const a = t.ayahs[i];
  return ms < a.end ? a : null;
}
function ayah(t, n) {
  return t.ayahs.find((a) => a.ayah === n);
}
function span(t, q) {
  const a = ayah(t, q.ayah);
  if (!a) return null;
  if (q.word != null) {
    const seg = a.words.find((w) => w[0] === q.word);
    return seg ? [seg[1], seg[2]] : null;
  }
  const b = q.toAyah != null ? ayah(t, q.toAyah) : a;
  return b ? [a.start, b.end] : null;
}
function ayahStarts(t) {
  return t.ayahs.map((a) => Array.isArray(a) ? a[1] : a.start);
}

// src/exports.ts
var CREDIT = "Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0";
var pad = (n, w = 2) => String(n).padStart(w, "0");
function clock(ms, sep) {
  ms = Math.max(0, Math.round(ms));
  const h = Math.floor(ms / 36e5), m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)}${sep}${pad(ms % 1e3, 3)}`;
}
function cues(t, o) {
  const text = o.text || ((a, w) => w ? `${t.surah}:${a}:${w}` : `${t.surah}:${a}`);
  if (o.level === "ayah") return t.ayahs.map((a) => ({ start: a.start, end: a.end, text: text(a.ayah), id: `${t.surah}:${a.ayah}` }));
  const seen = /* @__PURE__ */ new Map();
  return words(t, { repeats: o.repeats !== false }).map((w) => {
    const key = `${t.surah}:${w.ayah}:${w.word}`;
    const k = (seen.get(key) || 0) + 1;
    seen.set(key, k);
    return { start: w.start, end: w.end, text: text(w.ayah, w.word), id: k > 1 ? `${key}#${k}` : key };
  });
}
function toVTT(t, o = {}) {
  const body = cues(t, o).map((c) => `${c.id}
${clock(c.start, ".")} --> ${clock(c.end, ".")}
${c.text}`).join("\n\n");
  return `WEBVTT

NOTE Timings: ${CREDIT}. Recording ${t.recording}, surah ${t.surah}, version ${t.version}. Audio (not included, belongs to its publisher): ${t.audio.url}

${body}
`;
}
function toSRT(t, o = {}) {
  return cues(t, o).map((c, i) => `${i + 1}
${clock(c.start, ",")} --> ${clock(c.end, ",")}
${c.text}`).join("\n\n") + "\n";
}
function toLRC(t, o = {}) {
  const text = o.text || ((a, w) => w ? `${t.surah}:${a}:${w}` : `${t.surah}:${a}`);
  const tag = (ms) => {
    const cs = Math.max(0, Math.round(ms / 10));
    return `${pad(Math.floor(cs / 6e3))}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`;
  };
  const lines = t.ayahs.map((a) => `[${tag(a.start)}]` + a.words.map((w) => `<${tag(w[1])}>${text(a.ayah, w[0])}`).join(" ") + `<${tag(a.end)}>`);
  return [`[ti:Surah ${t.surah}]`, `[re:${CREDIT}]`, `[ve:${t.recording} ${t.version}]`, ...lines].join("\n") + "\n";
}
function toQF(t) {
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
        segments: a.words.map((w) => [w[0], w[1], w[2]])
      }))
    }
  };
}
function toTanzil(t) {
  return t.ayahs.map((a) => a.start).join("\n") + "\n";
}

// src/sync.ts
function syncAudio(audio, timings, onChange, opts = {}) {
  let current = null;
  let raf = 0;
  const raf_ = globalThis.requestAnimationFrame;
  const caf_ = globalThis.cancelAnimationFrame;
  const tick = () => {
    const ms = (audio.position ?? audio.currentTime * 1e3) + (opts.offsetMs || 0);
    const w = wordAt(timings, ms, { hold: opts.hold !== false, repeats: opts.repeats });
    const same = w && current && w.ayah === current.ayah && w.word === current.word && w.start === current.start;
    if (!same && (w || current)) {
      const prev = current;
      current = w;
      onChange(w, prev);
    }
  };
  const loop = () => {
    tick();
    if (!audio.paused && raf_) raf = raf_(loop);
  };
  const onPlay = () => {
    if (raf_) {
      if (caf_) caf_(raf);
      raf = raf_(loop);
    }
  };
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
async function verifyAudio(timings, data) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("Web Crypto not available");
  const buf = await subtle.digest("SHA-256", data);
  const hex = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
  return hex === timings.audio.sha256;
}

// src/text.ts
var MERGES = { "2:181": [3], "8:6": [4], "13:37": [8], "37:130": [3] };
var hasLetter = (s) => /\p{L}/u.test(s);
function splitAyah(surah, ayah2, text) {
  const out = [];
  for (const tok of text.trim().split(/\s+/)) {
    if (!tok) continue;
    if (hasLetter(tok) || !out.length) out.push(tok);
    else out[out.length - 1] += " " + tok;
  }
  let words2 = out;
  if (ayah2 === 1 && surah !== 1 && surah !== 9) words2 = words2.slice(4);
  const m = MERGES[`${surah}:${ayah2}`];
  if (m) {
    words2 = words2.slice();
    for (const p of m.slice().sort((a, b) => b - a)) words2.splice(p - 1, 2, words2[p - 1] + " " + words2[p]);
  }
  return words2;
}
function tanzilWords(file, only) {
  const res = {};
  for (const line of file.split("\n")) {
    const p = line.split("|");
    if (p.length !== 3) continue;
    const s = Number(p[0]), a = Number(p[1]);
    if (!s || !a || only && s !== only) continue;
    (res[s] || (res[s] = {}))[a] = splitAyah(s, a, p[2]);
  }
  return res;
}

// src/jump.ts
function pointIndex(points, ms) {
  let lo = 0, hi = points.length - 1;
  while (lo < hi) {
    const m = lo + hi + 1 >> 1;
    if (points[m][0] <= ms) lo = m;
    else hi = m - 1;
  }
  return lo;
}
function jumpPoint(table, ms) {
  const [at, byte] = table.points[pointIndex(table.points, ms)];
  return { ms: at, byte };
}
var SILENT = 18;
var BREATH = 8;
function pieceEnd(t, i, from, min, max) {
  const p = t.points, end = t.end[0], ms = (k) => k < p.length ? p[k][0] : end;
  let j = i + 1;
  for (let best = 0; j < p.length; j++) {
    const quiet = p[j][2];
    if (ms(j) >= from + min) {
      if (quiet >= SILENT) break;
      if (quiet > 0 && (!best || quiet > p[best][2])) best = j;
    }
    if (ms(j + 1) > from + (best && p[best][2] >= BREATH ? max : 2 * max)) {
      if (best) j = best;
      break;
    }
  }
  return end - ms(j) < 2e3 ? p.length : j;
}

// src/mp3.ts
var KBPS1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
var KBPS2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
function frames(b) {
  const at = [];
  let i = 0, ms = 0;
  while (i + 4 <= b.length) {
    const v = b[i + 1] >> 3 & 3, rate = b[i + 2] >> 4, hz = b[i + 2] >> 2 & 3;
    if (b[i] !== 255 || (b[i + 1] & 230) !== 226 || v === 1 || !rate || rate === 15 || hz === 3) {
      i++;
      continue;
    }
    const sr = [44100, 48e3, 32e3][hz] / (v === 3 ? 1 : v === 2 ? 2 : 4), samples = v === 3 ? 1152 : 576;
    at.push([i, ms]);
    ms += samples * 1e3 / sr;
    i += Math.floor(samples / 8 * (v === 3 ? KBPS1 : KBPS2)[rate] * 1e3 / sr) + (b[i + 2] >> 1 & 1);
  }
  return { at, ms };
}
function withSilence(b, at, a, ms) {
  const base = at[a][0], body = b.slice(base), v1 = (body[1] >> 3 & 3) === 3, mono = body[3] >> 6 === 3;
  const side = v1 ? mono ? 17 : 32 : mono ? 9 : 17;
  const size = (k) => (at[k + 1]?.[0] ?? b.length) - at[k][0];
  const one = at[a + 1][1] - at[a][1], n = Math.ceil(ms / one);
  for (let k = a, have = 0; k < at.length && k < a + 12; k++) {
    const o = at[k][0] - base, crc = body[o + 1] & 1 ? 0 : 2, i = o + 4 + crc;
    const back = v1 ? body[i] << 1 | body[i + 1] >> 7 : body[i];
    if (back > have) {
      body[o + 1] |= 1;
      body.fill(0, o + 4, o + 4 + side);
      have += crc;
    }
    have += size(k) - 4 - crc - side;
    if (have >= 511 + 1441) break;
  }
  const quiet = new Uint8Array(size(a) * n);
  for (let k = 0; k < n; k++) {
    quiet.set(b.subarray(base, base + 4), k * size(a));
    quiet[k * size(a) + 1] |= 1;
  }
  return { parts: [quiet, body], lead: n * one };
}

// src/player.ts
var EVENTS = ["play", "playing", "pause", "waiting", "timeupdate", "seeking", "seeked", "ended", "error", "loadedmetadata", "canplay"];
var FIRST = [6e3, 14e3];
var NEXT = [6e4, 15e4];
var aborted = () => Object.assign(new Error("replaced by a newer jump"), { name: "AbortError" });
var isAbort = (e) => e?.name === "AbortError";
var now = () => performance.now();
function silenceNeeded() {
  const ua = globalThis.navigator?.userAgent || "";
  return /AppleWebKit/.test(ua) && !/Chrome|Chromium|Android/.test(ua) ? 1e3 : 0;
}
function silence() {
  const n = 800, b = new Uint8Array(44 + n), v = new DataView(b.buffer), s = (o, t) => {
    for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i);
  };
  s(0, "RIFF");
  v.setUint32(4, 36 + n, true);
  s(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8e3, true);
  v.setUint32(28, 8e3, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  s(36, "data");
  v.setUint32(40, n, true);
  b.fill(128, 44);
  return new Blob([b], { type: "audio/wav" });
}
function createPlayer() {
  if (typeof Audio === "undefined") throw new TimingsError("createPlayer() needs a browser. Elsewhere, use getJumpTable() and jumpPoint() with your own player.");
  return new TablePlayer();
}
var TablePlayer = class {
  // how long an element takes from play() to its first sound
  constructor() {
    this.elements = [new Audio(), new Audio()];
    this.error = null;
    this.k = 0;
    // the element that sounds now
    this.listeners = /* @__PURE__ */ new Map();
    this.timings = null;
    this.table = null;
    this.rate = 1;
    this.aim = null;
    // the lead before the place jumped to, in ms
    this.lead = silenceNeeded();
    this.unlocked = false;
    this.nothing = "";
    // --- playing through a table ---
    this.gen = 0;
    // every jump makes the work of the one before void
    this.stop = null;
    this.job = null;
    this.on = false;
    // should it be playing?
    this.over = false;
    this.pending = false;
    // on the way to `pos`
    this.pos = 0;
    // ms
    this.cur = null;
    this.following = null;
    // the next piece, ready in the other element
    this.starved = false;
    // a piece ended before the next one had come
    this.early = false;
    // the next piece already runs, in its silence
    this.joining = null;
    this.lag = 0;
    this.elements.forEach((e, i) => {
      e.preload = "auto";
      for (const t of EVENTS) e.addEventListener(t, () => this.heard(t, e, i));
    });
  }
  get el() {
    return this.elements[this.k];
  }
  get other() {
    return this.elements[1 - this.k];
  }
  addEventListener(type, fn) {
    let s = this.listeners.get(type);
    if (!s) this.listeners.set(type, s = /* @__PURE__ */ new Set());
    s.add(fn);
  }
  removeEventListener(type, fn) {
    this.listeners.get(type)?.delete(fn);
  }
  emit(type) {
    for (const fn of [...this.listeners.get(type) || []]) fn();
  }
  // what the elements say, and what of it our listeners should hear
  heard(t, e, i) {
    if (i !== this.k) return;
    if (!this.table) {
      if (!this.timings) return;
      if (t === "error") this.error = this.mediaError(e);
      return this.emit(t);
    }
    if (!this.cur || this.pending || !this.hasPiece(e)) return;
    if (t === "ended") return this.advance();
    if (t === "pause") {
      if (e.ended || !this.on || !e.paused) return;
      this.on = false;
      return this.emit("pause");
    }
    if (t === "error") return this.fail(this.mediaError(e));
    if (t === "timeupdate") this.prepareJoin(e);
    if (t === "timeupdate" || t === "playing" || t === "waiting") this.emit(t);
  }
  mediaError(e) {
    return new TimingsError(`The audio could not be played: ${e.error?.message || "code " + e.error?.code}`, void 0, this.timings?.audio.url);
  }
  // ------------------------------------------------------------------ the public part
  get usesTable() {
    return !!this.table;
  }
  open(t, table = null) {
    if (t.jump === "table" && !table) throw new TimingsError(`Surah ${t.surah} of ${t.recording} needs its jump table: player.open(t, await qt.getJumpTable("${t.recording}", ${t.surah}))`);
    if (table && table.audio.sha256 !== t.audio.sha256) throw new TimingsError("This jump table belongs to another audio file");
    const was = !!this.timings && !this.paused;
    this.drop();
    this.timings = null;
    this.table = null;
    if (was) this.emit("pause");
    this.timings = t;
    this.table = table;
    if (table) {
      for (const e2 of this.elements) if (e2.src && e2.src !== this.nothing) {
        e2.removeAttribute("src");
        e2.load();
      }
      this.pos = 0;
      this.pending = true;
      return this.emit("loadedmetadata");
    }
    const e = this.el;
    e.preload = "metadata";
    e.src = t.audio.url;
    e.defaultPlaybackRate = e.playbackRate = this.rate;
  }
  async jumpTo(place, opts = {}) {
    const t = this.need();
    let ms, to, lead = 0;
    if (typeof place === "number") ms = to = place;
    else {
      const a = t.ayahs.find((x) => x.ayah === place.ayah);
      const w = place.word == null ? void 0 : a?.words.find((x) => x[0] === place.word);
      if (!a || place.word != null && !w) throw new TimingsError(`No ${t.surah}:${place.ayah}${place.word != null ? ":" + place.word : ""} in ${t.recording}`, 404);
      ms = w ? w[1] : a.words.length ? Math.min(a.start, a.words[0][1]) : a.start;
      to = w ? ms : Math.max(a.start, a.words[0]?.[1] ?? 0);
      lead = w ? 50 : 150;
    }
    ms = Math.max(0, ms - (opts.leadMs ?? lead));
    this.aim = to > ms ? [ms, to] : null;
    if (this.table) return this.go(ms);
    const e = this.el, g = ++this.gen, sec = ms / 1e3;
    this.reload();
    e.currentTime = sec;
    if (e.readyState < 1) {
      if (!await this.next(e, "loadedmetadata") || g !== this.gen) return false;
      if (!e.seeking && Math.abs(e.currentTime - sec) > 0.05) e.currentTime = sec;
    }
    return !e.seeking || await this.next(e, "seeked") && g === this.gen;
  }
  /** wait for an event of an element: true; false if its file is taken away meanwhile */
  next(e, type) {
    return new Promise((ok, no) => {
      const done = (ev) => {
        for (const t of [type, "error", "emptied"]) e.removeEventListener(t, done);
        ev.type === "error" ? no(this.mediaError(e)) : ok(ev.type === type);
      };
      for (const t of [type, "error", "emptied"]) e.addEventListener(t, done);
    });
  }
  /** a constant file after an error: ask for it again */
  reload() {
    if (!this.error) return;
    const e = this.el, s = e.currentTime;
    this.error = null;
    e.load();
    e.currentTime = s;
  }
  play() {
    this.need();
    this.unlock();
    const quietly = (e) => {
      if (!isAbort(e)) throw e;
    };
    if (!this.table) {
      this.reload();
      return this.el.play().catch(quietly);
    }
    const was = this.on;
    if (this.over) this.go(0);
    this.on = true;
    if (!was) this.emit("play");
    if (!this.pending && this.cur) return this.start().catch(quietly);
    if (this.job) this.emit("waiting");
    return (this.job || this.go(this.pos)).then(() => {
    });
  }
  pause() {
    if (!this.table) return this.el.pause();
    const was = this.on;
    this.on = false;
    this.unjoin();
    for (const e of this.elements) e.pause();
    if (was) this.emit("pause");
  }
  get currentTime() {
    if (!this.table) return this.el.currentTime;
    if (this.pending || !this.cur) return this.pos / 1e3;
    const p = this.cur;
    return Math.min(p.to, Math.max(p.floor, p.from - p.lead + this.el.currentTime * 1e3)) / 1e3;
  }
  set currentTime(s) {
    this.aim = null;
    if (!this.table) this.el.currentTime = s;
    else this.go(Math.max(0, s) * 1e3);
  }
  get position() {
    const ms = this.currentTime * 1e3, a = this.aim;
    return a && ms > a[0] - 60 && ms < a[1] ? a[1] : ms;
  }
  get duration() {
    return this.table ? this.table.end[0] / 1e3 : this.el.duration;
  }
  get paused() {
    return this.table ? !this.on : this.el.paused;
  }
  get ended() {
    return this.table ? this.over : this.el.ended;
  }
  get seeking() {
    return this.table ? !!this.job : this.el.seeking;
  }
  get playbackRate() {
    return this.rate;
  }
  set playbackRate(r) {
    this.rate = r;
    this.unjoin();
    for (const e of this.elements) e.defaultPlaybackRate = e.playbackRate = r;
  }
  get volume() {
    return this.el.volume;
  }
  set volume(v) {
    for (const e of this.elements) e.volume = v;
  }
  get muted() {
    return this.el.muted;
  }
  set muted(v) {
    for (const e of this.elements) e.muted = v;
  }
  close() {
    this.drop();
    this.timings = this.table = null;
    for (const e of this.elements) {
      e.removeAttribute("src");
      e.load();
    }
  }
  need() {
    if (!this.timings) throw new TimingsError("Open a surah first: player.open(timings, table)");
    return this.timings;
  }
  /** A phone lets an element sound only after play() was called on it inside a tap. The second one has to start by
   * itself later, and the first only when its bytes have come: so call play() on both now, on silence. */
  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    const nothing = this.nothing = URL.createObjectURL(silence());
    this.elements.forEach((e, i) => {
      if (!e.src) {
        e.src = nothing;
        e.play().then(() => {
          if (e.src === nothing) e.pause();
        }).catch(() => {
        });
      } else if (this.table) {
        e.play().catch(() => {
        });
        if (i !== this.k) e.pause();
      }
    });
  }
  hasPiece(e) {
    return e.src.startsWith("blob:") && e.src !== this.nothing;
  }
  // ------------------------------------------------------------------ pieces
  drop() {
    this.gen++;
    this.stop?.abort();
    this.stop = null;
    this.unjoin();
    clearTimeout(this.retryTimer);
    for (const e of this.elements) {
      e.pause();
      if (this.hasPiece(e)) {
        URL.revokeObjectURL(e.src);
        e.removeAttribute("src");
      }
    }
    this.cur = this.following = null;
    this.job = this.aim = null;
    this.error = null;
    this.on = this.over = this.pending = this.early = this.starved = false;
  }
  /** the bytes from point i up to a silence between min and max ms after `from` */
  async fetchPiece(i, from, [min, max], signal) {
    const t = this.table, { url, bytes: size } = t.audio, next = pieceEnd(t, i, from, min, max);
    const [a, first] = t.points[i], [b, last] = next < t.points.length ? t.points[next] : t.end, t0 = now();
    const r = await fetch(url, { headers: { Range: `bytes=${first}-${last - 1}` }, signal }).catch((e) => {
      throw isAbort(e) ? e : new TimingsError("The audio could not be fetched: no connection, or the publisher's server does not let web pages read its files (source.audio_server.cross_origin in the recording)", void 0, url);
    });
    if (r.status !== 206) {
      r.body?.cancel().catch(() => {
      });
      throw new TimingsError(r.status === 200 ? "The publisher's server did not give a part of the file" : `HTTP ${r.status} for ${url}`, r.status, url);
    }
    const total = r.headers.get("Content-Range")?.split("/")[1];
    const bytes = new Uint8Array(await r.arrayBuffer()), f = frames(bytes);
    if (bytes.length !== last - first || total && total !== "*" && +total !== size || f.at.length < 2 || Math.abs(f.ms - (b - a)) > 300) throw new TimingsError("The publisher's file is not the file these timings were made on", 409, url);
    return { bytes, at: f.at, from: a, to: b, next, speed: f.ms / Math.max(1, now() - t0) };
  }
  /** put a piece, from its frame at or before `ms` on, into an element */
  put(e, p, ms, lead) {
    let a = 0, z = p.at.length - 1;
    while (a < z) {
      const m = a + z + 1 >> 1;
      if (p.from + p.at[m][1] <= ms + 0.5) a = m;
      else z = m - 1;
    }
    const old = this.hasPiece(e) ? e.src : "";
    e.preload = "auto";
    const q = lead && a + 1 < p.at.length ? withSilence(p.bytes, p.at, a, lead) : { parts: [p.bytes.subarray(p.at[a][0])], lead: 0 };
    e.src = URL.createObjectURL(new Blob(q.parts, { type: "audio/mpeg" }));
    if (old) URL.revokeObjectURL(old);
    e.defaultPlaybackRate = e.playbackRate = this.rate;
    e.load();
    const from = p.from + p.at[a][1];
    return { piece: p, from, to: p.to, lead: q.lead, floor: q.lead ? from : 0 };
  }
  /** An iPhone may load nothing before play(), not even from memory: the bytes are here, so go on after a moment anyway. */
  ready(e, signal) {
    return new Promise((ok, no) => {
      const types = ["canplay", "loadeddata", "error"];
      const end = (f) => {
        clearTimeout(timer);
        for (const t of types) e.removeEventListener(t, look);
        signal.removeEventListener("abort", look);
        f();
      };
      const look = () => {
        if (signal.aborted) end(() => no(aborted()));
        else if (e.error) end(() => no(this.mediaError(e)));
        else if (e.readyState >= 3) end(ok);
      };
      const timer = setTimeout(() => end(ok), 1200);
      for (const t of types) e.addEventListener(t, look);
      signal.addEventListener("abort", look);
      look();
    });
  }
  go(ms) {
    const t = this.table;
    ms = Math.min(ms, t.end[0] - 100);
    const have = [this.cur?.piece, this.following?.piece].find((p) => p && ms >= p.from && ms < p.to - 50);
    const g = ++this.gen;
    this.stop?.abort();
    const { signal } = this.stop = new AbortController();
    clearTimeout(this.retryTimer);
    this.unjoin();
    this.pending = true;
    for (const e of this.elements) e.pause();
    this.following = null;
    this.error = null;
    this.over = this.early = this.starved = false;
    this.pos = ms;
    if (!have && this.on) this.emit("waiting");
    const job = (async () => {
      const p = have || await this.fetchPiece(pointIndex(t.points, ms), ms, FIRST, signal);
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
      if (isAbort(e)) return true;
      if (e?.name !== "NotAllowedError") this.fail(e);
      throw e;
    });
    this.job = job;
    this.emit("seeking");
    job.catch(() => {
    });
    return job;
  }
  fail(e) {
    this.pos = this.currentTime * 1e3;
    this.stop?.abort();
    this.gen++;
    this.unjoin();
    clearTimeout(this.retryTimer);
    this.pending = true;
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
  start() {
    const e = this.el, t0 = now();
    e.playbackRate = this.rate;
    if (this.early) this.other.play().catch(() => {
    });
    return e.play().then(() => this.measureLag(e, t0)).catch((err) => {
      if (err?.name === "NotAllowedError" && this.on) {
        this.on = false;
        this.emit("pause");
      }
      throw err;
    });
  }
  /** fetch the piece after this one while it plays */
  fetchNext(tries = 0) {
    const c = this.cur, g = this.gen, e = this.other;
    if (!c || !this.stop || c.piece.next >= this.table.points.length) return;
    const max = Math.max(1e4, Math.min(NEXT[1], (c.to - this.currentTime * 1e3) * c.piece.speed * 0.4));
    const good = () => g === this.gen && c === this.cur;
    Promise.all([this.fetchPiece(c.piece.next, c.to, [max * NEXT[0] / NEXT[1], max], this.stop.signal), new Promise((k) => setTimeout(k, 700))]).then(([p]) => {
      if (!good()) return;
      this.following = this.put(e, p, p.from, this.lead && c.to - this.currentTime * 1e3 > 3500 * this.rate ? 2 * this.lead : this.lead);
      if (this.starved) {
        this.starved = false;
        this.advance();
      }
    }).catch((err) => {
      if (!good() || isAbort(err)) return;
      const hopeless = err?.status === 200 || err?.status === 409 || err?.status === 416 || err?.status === 404;
      if (this.starved && (tries > 1 || hopeless)) return this.fail(err);
      this.retryTimer = setTimeout(() => {
        if (good()) this.fetchNext(tries + 1);
      }, this.starved ? 1e3 : 4e3);
    });
  }
  /** An element needs a moment before it sounds (`lag`): start the next piece that much before this one's end, so that
   * no gap is heard. When the timer comes late (a phone in the pocket), "ended" does it. */
  prepareJoin(e) {
    const c = this.cur, f = this.following;
    if (!f || this.joining === c || this.early || e.paused) return;
    const left = (c.to - c.from + c.lead - f.lead) / 1e3 - e.currentTime;
    if (left > (f.lead ? 1.6 : 0.7) * Math.max(1, this.rate)) return;
    this.joining = c;
    this.joinTimer = setTimeout(() => {
      if (this.cur === c && this.on && !this.pending && this.following === f && !e.paused) f.lead ? this.startEarly() : this.advance();
    }, Math.max(0, left * 1e3 / this.rate - this.lag - (f.lead ? 0 : 40)));
  }
  unjoin() {
    clearTimeout(this.joinTimer);
    this.joining = null;
  }
  /** the next piece runs through its silence while this one sounds to its end ("ended" then moves the clock over) */
  startEarly() {
    this.early = true;
    const e = this.other, t0 = now();
    e.playbackRate = this.rate;
    e.play().then(() => this.measureLag(e, t0)).catch(() => {
    });
  }
  /** How long after play() an element sounds. Safari says "playing" long before its clock moves, and may hold a file back
   * a second time: look at the clock itself there, once it has settled. */
  measureLag(e, t0) {
    if (!this.lead) {
      this.lag = Math.min(250, now() - t0);
      return;
    }
    const src = e.src, c0 = e.currentTime, rate = this.rate;
    if (c0 >= 0.1) return;
    let same = true;
    const no = () => {
      same = false;
    };
    for (const t of ["pause", "seeking"]) e.addEventListener(t, no);
    setTimeout(() => {
      for (const t of ["pause", "seeking"]) e.removeEventListener(t, no);
      if (same && e.src === src && !e.paused && this.rate === rate) this.lag = Math.max(0, Math.min(1e3, now() - t0 - (e.currentTime - c0) * 1e3 / rate - 80));
    }, 1800);
  }
  /** a piece has played to its end, at a breath: the next one carries on */
  advance() {
    const c = this.cur;
    if (!c) return;
    if (c.piece.next >= this.table.points.length) {
      this.on = false;
      this.over = true;
      this.emit("pause");
      return this.emit("ended");
    }
    if (!this.following) {
      this.starved = true;
      return this.emit("waiting");
    }
    this.k = 1 - this.k;
    this.cur = this.following;
    this.following = null;
    this.early = false;
    this.unjoin();
    if (this.on) this.start().catch((e) => {
      if (!isAbort(e) && this.on) {
        this.on = false;
        this.emit("pause");
      }
    });
    this.fetchNext();
  }
};
export {
  CREDIT,
  DEFAULT_BASE_URL,
  JSDELIVR_BASE_URL,
  MERGES,
  TimingsError,
  ayah,
  ayahAt,
  ayahStarts,
  createClient,
  createOfflineClient,
  createPlayer,
  jumpPoint,
  span,
  splitAyah,
  syncAudio,
  tanzilWords,
  toLRC,
  toQF,
  toSRT,
  toTanzil,
  toVTT,
  verifyAudio,
  wordAt,
  words
};
