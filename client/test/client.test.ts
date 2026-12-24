import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  ayahStarts, createClient, createOfflineClient, wordAt, ayahAt, words, span, toVTT, toSRT, toLRC, toQF, toTanzil,
  tanzilWords, syncAudio, verifyAudio, type SurahTimings, type MediaLike,
} from "../src/index.js";

const V1 = join(__dirname, "..", "..", "v1");
const TEXT = join(__dirname, "..", "..", "site", "timings", "text", "quran-uthmani.txt");
const load = (p: string) => JSON.parse(readFileSync(join(V1, p), "utf8"));
const rec = (load("recordings.json").recordings as { id: string }[]).find((r) => r.id === "badr-turki-r1")!.id;
const s112: SurahTimings = load(`recordings/${rec}/surahs/112.json`);

describe("time lookups", () => {
  it("finds the word and ayah at a time", () => {
    const [p, st, en] = s112.ayahs[0].words[1];
    const w = wordAt(s112, (st + en) / 2)!;
    expect(w).toMatchObject({ ayah: 1, word: p });
    expect(ayahAt(s112, (st + en) / 2)!.ayah).toBe(1);
  });
  it("returns null before the first ayah (basmala) and after the end", () => {
    expect(ayahAt(s112, 0)).toBeNull();
    expect(wordAt(s112, s112.audio.duration_ms + 1000)).toBeNull();
  });
  it("words() is sorted and covers every word", () => {
    const ws = words(s112, { repeats: false });
    for (let i = 1; i < ws.length; i++) expect(ws[i].start).toBeGreaterThanOrEqual(ws[i - 1].start);
    expect(ws.length).toBe(s112.ayahs.reduce((a, v) => a + v.words.length, 0));
  });
  it("span() gives seek ranges for an ayah, a word and a range", () => {
    expect(span(s112, { ayah: 2 })).toEqual([s112.ayahs[1].start, s112.ayahs[1].end]);
    expect(span(s112, { ayah: 1, toAyah: 4 })).toEqual([s112.ayahs[0].start, s112.ayahs[3].end]);
    expect(span(s112, { ayah: 1, word: 1 })).toEqual([s112.ayahs[0].words[0][1], s112.ayahs[0].words[0][2]]);
    expect(span(s112, { ayah: 9 })).toBeNull();
  });
});

describe("every published surah is well formed", () => {
  const ids = (load("recordings.json").recordings as { id: string }[]).map((r) => r.id);
  it("times are ordered, inside the audio, ayahs complete", async () => {
    let files = 0;
    for (const id of ids) {
      await new Promise((ok) => setTimeout(ok));   // thousands of files: let the test runner breathe
      for (const f of readdirSync(join(V1, "recordings", id, "surahs")).filter((f) => f.endsWith(".json"))) {
        const t: SurahTimings = load(`recordings/${id}/surahs/${f}`);
        files++;
        expect(t.audio.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(t.audio.url).toMatch(/^https:\/\//);
        let prevEnd = -1;
        t.ayahs.forEach((a, i) => {
          expect(a.ayah).toBe(i + 1);
          expect(a.end).toBeGreaterThan(a.start);
          expect(a.start).toBeGreaterThanOrEqual(prevEnd);
          prevEnd = a.end;
          for (const [, s, e] of a.words) { expect(e).toBeGreaterThanOrEqual(s); expect(s).toBeGreaterThanOrEqual(0); }
        });
        expect(prevEnd).toBeLessThanOrEqual(t.audio.duration_ms + 50);
      }
    }
    expect(files).toBeGreaterThan(1000);
  }, 180_000);
});

describe("Tanzil word split matches the timings' word numbering", () => {
  const text = tanzilWords(readFileSync(TEXT, "utf8"));
  it("has 6,236 ayahs", () => {
    expect(Object.values(text).reduce((a, s) => a + Object.keys(s).length, 0)).toBe(6236);
  });
  it("every word position in a full recording exists in the text, and every text word is timed", () => {
    const bad: string[] = [];
    for (let n = 1; n <= 114; n++) {
      const t: SurahTimings = load(`recordings/${rec}/surahs/${n}.json`);
      for (const a of t.ayahs) {
        const pos = new Set(a.words.map((w) => w[0]));
        const want = text[n][a.ayah].length;
        if (Math.max(...pos) > want || pos.size < want) bad.push(`${n}:${a.ayah} timed ${pos.size} text ${want}`);
      }
    }
    expect(bad).toEqual([]);
  }, 60_000);
});

describe("exports", () => {
  it("VTT", () => {
    const v = toVTT(s112);
    expect(v.startsWith("WEBVTT")).toBe(true);
    expect(v).toMatch(/112:1:1\n\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}\n112:1:1/);
    const a = toVTT(s112, { level: "ayah", text: (ay) => `ayah ${ay}` });
    expect(a.match(/-->/g)!.length).toBe(4);
    expect(a).toContain("ayah 4");
  });
  it("SRT uses commas and numbers cues", () => {
    const s = toSRT(s112, { level: "ayah" });
    expect(s.startsWith("1\n")).toBe(true);
    expect(s).toMatch(/\d\d:\d\d:\d\d,\d{3} --> /);
  });
  it("LRC has one line per ayah with word tags", () => {
    const l = toLRC(s112).trim().split("\n");
    expect(l.filter((x) => /^\[\d\d:\d\d\.\d\d\]/.test(x)).length).toBe(4);
    expect(l[3]).toMatch(/<\d\d:\d\d\.\d\d>/);
  });
  it("cue ids are unique even when the reciter repeats words", () => {
    const t: SurahTimings = load(`recordings/${rec}/surahs/36.json`);
    const ids = toVTT(t).split("\n\n").slice(2).map((c) => c.split("\n")[0]);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("QF shape and Tanzil", () => {
    const q = toQF(s112);
    expect(q.audio_file.verse_timings[0].verse_key).toBe("112:1");
    expect(toTanzil(s112).trim().split("\n").length).toBe(4);
  });
});

describe("client", () => {
  const fakeFetch = (async (url: string) => {
    const path = String(url).replace("https://example.test/v1/", "");
    try { const body = readFileSync(join(V1, path), "utf8"); return new Response(body, { status: 200 }); }
    catch { return new Response("not found", { status: 404 }); }
  }) as unknown as typeof fetch;
  const c = createClient({ baseUrl: "https://example.test/v1", fetch: fakeFetch });

  it("reads index, recordings, reciters, a recording, a surah, an ayah, coverage", async () => {
    expect((await c.getIndex()).counts.recordings).toBeGreaterThan(0);
    expect((await c.getRecordings()).some((r) => r.id === rec)).toBe(true);
    expect((await c.getReciters()).length).toBeGreaterThan(0);
    expect((await c.getRecording(rec)).coverage.count).toBe(114);
    expect((await c.getSurahTimings(rec, 112)).ayahs.length).toBe(4);
    expect((await c.getAyahTimings(rec, 112, 3)).ayah).toBe(3);
    expect((await c.getSurahCoverage(112)).recordings.some((r) => r.recording === rec)).toBe(true);
  });
  it("ayah-level files: one surah, a whole recording, all recordings for a surah", async () => {
    const a = await c.getAyahTimings(rec, 112);
    expect(a.ayahs).toEqual(s112.ayahs.map((x) => [x.ayah, x.start, x.end]));
    expect(a.audio.sha256).toBe(s112.audio.sha256);
    expect(ayahStarts(a)).toEqual(ayahStarts(s112));
    expect(ayahStarts(s112)[0]).toBe(s112.ayahs[0].start);
    const all = await c.getRecordingAyahs(rec);
    expect(all.surahs.length).toBe(114);
    expect(all.surahs.reduce((n, s) => n + s.ayahs.length, 0)).toBe(6236);
    const cov = await c.getSurahAyahsAllRecordings(112);
    expect(cov.recordings.some((r) => r.recording === rec)).toBe(true);
  });
  it("lookup by mp3quran moshaf and by audio URL", async () => {
    const r = await c.getRecording(rec);
    expect(await c.lookup({ mp3quranMoshaf: r.source.mp3quran!.moshaf_id! })).toBe(rec);
    expect(await c.lookup({ audioUrl: r.surahs[0].audio.url })).toBe(rec);
    expect(await c.lookup({ audioUrl: "https://nowhere.example/001.mp3" })).toBeNull();
  });
  it("404s and bad input throw TimingsError", async () => {
    await expect(c.getSurahTimings("no-such-recording", 1)).rejects.toThrow(/Not in the library/);
    await expect(c.getSurahTimings(rec, 115)).rejects.toThrow(/1-114/);
  });
  it("offline client answers from a bundle", async () => {
    const recording = await c.getRecording(rec);
    const o = createOfflineClient({ recording, surahs: { "112": s112 } });
    expect((await o.getAyahTimings(rec, 112, 2)).ayah).toBe(2);
    await expect(o.getSurahTimings(rec, 1)).rejects.toThrow();
  });
});

describe("syncAudio and verifyAudio", () => {
  it("reports word changes as the audio clock moves", () => {
    const handlers: Record<string, () => void> = {};
    const audio: MediaLike = { currentTime: 0, paused: true, addEventListener: (t, f) => (handlers[t] = f), removeEventListener: (t) => delete handlers[t] };
    const seen: string[] = [];
    const stop = syncAudio(audio, s112, (w) => seen.push(w ? `${w.ayah}:${w.word}` : "-"));
    for (const [p, st] of s112.ayahs[0].words) { audio.currentTime = (st + 5) / 1000; handlers.timeupdate(); }
    expect(seen.slice(0, 4)).toEqual(["1:1", "1:2", "1:3", "1:4"]);
    stop();
    expect(handlers.timeupdate).toBeUndefined();
  });
  it("verifyAudio compares SHA-256", async () => {
    expect(await verifyAudio(s112, new Uint8Array([1, 2, 3]))).toBe(false);
  });
});
