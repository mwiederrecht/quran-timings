import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createClient, createOfflineClient, createPlayer, jumpPoint, wordAt, type JumpTable, type Recording, type SurahTimings } from "../src/index.js";
import { pieceEnd, pointIndex } from "../src/jump.js";
import { frames, withSilence } from "../src/mp3.js";

const V1 = join(__dirname, "..", "..", "v1");
const load = (p: string) => JSON.parse(readFileSync(join(V1, p), "utf8"));
let turn = 0;
/** thousands of files: let the test runner breathe */
const breathe = async () => { if (++turn % 100 === 0) await new Promise((ok) => setTimeout(ok)); };
const audio = { url: "https://example.com/1.mp3", bytes: 10_000, sha256: "a".repeat(64), duration_ms: 60_000 };
const table: JumpTable = { recording: "x-r1", surah: 1, audio, end: [60_000, 10_000], points: [[0, 100, 3], [4_000, 900, 20], [7_000, 1_500, 9], [11_000, 2_000, 4], [15_000, 3_000, 25], [30_000, 5_000, 18], [58_900, 9_900, 30]] };

describe("jump tables", () => {
  it("jumpPoint() gives the last place at or before a time", () => {
    expect(jumpPoint(table, 0)).toEqual({ ms: 0, byte: 100 });
    expect(jumpPoint(table, 3_999)).toEqual({ ms: 0, byte: 100 });
    expect(jumpPoint(table, 4_000)).toEqual({ ms: 4_000, byte: 900 });
    expect(jumpPoint(table, 1e9)).toEqual({ ms: 58_900, byte: 9_900 });
  });
  it("pieces end in a silence, else at the quietest place, and never leave a scrap at the end", () => {
    expect(pieceEnd(table, 0, 0, 6_000, 14_000)).toBe(2);       // no silence before 15 s: the quietest, at 7 s
    expect(pieceEnd(table, 2, 7_000, 6_000, 14_000)).toBe(4);   // 15 s: silent
    expect(pieceEnd(table, 4, 15_000, 20_000, 60_000)).toBe(7); // 58.9 s would leave 1.1 s
  });
});

describe("mp3 pieces", () => {
  // 128 kbit/s, 44.1 kHz, mono frames: 417 bytes, 26.12 ms
  const frame = () => { const b = new Uint8Array(417).fill(7); b.set([0xff, 0xfb, 0x90, 0xc0]); return b; };
  const bytes = new Uint8Array(417 * 40);
  for (let i = 0; i < 40; i++) bytes.set(frame(), i * 417);
  it("frames() finds every frame and the length", () => {
    const f = frames(bytes);
    expect(f.at.length).toBe(40);
    expect(f.at[3]).toEqual([1251, expect.closeTo(78.37, 1)]);
    expect(f.ms).toBeCloseTo((40 * 1152000) / 44100, 3);
  });
  it("frames() steps over bytes that are no frame", () => {
    const b = new Uint8Array(bytes.length + 5); b.set(bytes, 5);
    expect(frames(b).at.length).toBe(40);
  });
  it("withSilence() puts whole silent frames before the sound", () => {
    const f = frames(bytes), q = withSilence(bytes, f.at, 10, 1000), all = new Uint8Array(q.parts[0].length + q.parts[1].length);
    all.set(q.parts[0]); all.set(q.parts[1], q.parts[0].length);
    expect(q.lead).toBeGreaterThanOrEqual(1000);
    expect(frames(all).ms).toBeCloseTo(q.lead + f.ms - f.at[10][1], 3);
  });
});

describe("getJumpTable()", () => {
  const t = (jump?: string) => ({ recording: "x-r1", surah: 1, audio, ayahs: [], repeats: [], preamble: [], flags: [], jump }) as unknown as SurahTimings;
  const answer = (surah: SurahTimings, asked: string[] = []) => (async (u: string) => { asked.push(u); return new Response(JSON.stringify(u.endsWith("jump.json") ? table : surah)); }) as unknown as typeof fetch;
  it("is null, without a second request, when a plain jump is right or nothing is known", async () => {
    for (const j of ["plain", undefined]) {
      const asked: string[] = [];
      expect(await createClient({ fetch: answer(t(j), asked) }).getJumpTable("x-r1", 1)).toBeNull();
      expect(asked.length).toBe(1);
    }
  });
  it("fetches the table where there is one", async () => {
    expect(await createClient({ fetch: answer(t("table")) }).getJumpTable("x-r1", 1)).toEqual(table);
  });
  it("works offline from a bundle", async () => {
    const off = createOfflineClient({ recording: { id: "x-r1" } as Recording, surahs: { 1: t("table") }, jumps: { 1: table } });
    expect(await off.getJumpTable("x-r1", 1)).toEqual(table);
  });
  it("createPlayer() says what to do outside a browser", () => { expect(() => createPlayer()).toThrow(/jumpPoint/); });
});

describe("every published jump table", () => {
  const all = (load("recordings.json").recordings as { id: string }[]).flatMap(({ id }) => (load(`recordings/${id}.json`) as Recording).surahs.map((s) => ({ id, s })));
  it("is there where the surah says so, fits the audio file, and has a place just before every ayah", async () => {
    for (const { id, s } of all) {
      await breathe();
      const f = `recordings/${id}/surahs/${s.surah}/jump.json`;
      expect(existsSync(join(V1, f)), f).toBe(s.jump === "table");
      if (s.jump !== "table") continue;
      const j: JumpTable = load(f), t: SurahTimings = load(`recordings/${id}/surahs/${s.surah}.json`);
      expect(t.jump).toBe("table");
      expect(j.audio.sha256).toBe(t.audio.sha256);
      expect(j.end[1]).toBeLessThanOrEqual(t.audio.bytes);
      expect(Math.abs(j.end[0] - t.audio.duration_ms), f).toBeLessThan(200);
      for (let i = 1; i < j.points.length; i++) { expect(j.points[i][0]).toBeGreaterThan(j.points[i - 1][0]); expect(j.points[i][1]).toBeGreaterThan(j.points[i - 1][1]); }
      expect(Math.max(...j.points.map((p, i) => (j.points[i + 1]?.[0] ?? j.end[0]) - p[0])), f).toBeLessThan(8200);
      for (const a of t.ayahs) { const d = a.start - jumpPoint(j, a.start - 150).ms; expect(d >= 0 && d < 260 || a.start < 260, `${f} ayah ${a.ayah}: ${d}`).toBe(true); }
    }
  }, 120_000);
  it("cuts into pieces a browser can play, from every place, on a fast and on a slow line", async () => {
    for (const { id, s } of all) {
      await breathe();
      if (s.jump !== "table") continue;
      const j: JumpTable = load(`recordings/${id}/surahs/${s.surah}/jump.json`), n = j.points.length, ms = (k: number) => (k < n ? j.points[k][0] : j.end[0]);
      for (const next of [[60_000, 150_000], [4_000, 10_000]]) for (let from = 0; from < n; from++) {
        let i = pointIndex(j.points, Math.min(ms(from), j.end[0] - 100)), len = [6_000, 14_000];
        for (let at = ms(i); i < n; at = ms(i)) {
          const k = pieceEnd(j, i, at, len[0], len[1]);
          if (!(k > i && (ms(k) - at >= 2000 || k === n) && ms(k) - at <= 2 * len[1] + 8_200)) throw new Error(`${id}/${s.surah}: piece ${at}-${ms(k)}`);
          i = k; len = next;
        }
      }
    }
  }, 120_000);
});

describe("the highlight follows the reciter", () => {
  const files = (load("recordings.json").recordings as { id: string }[]).flatMap(({ id }) => readdirSync(join(V1, "recordings", id, "surahs")).filter((f) => f.endsWith(".json")).map((f) => `recordings/${id}/surahs/${f}`));
  it("back over an ayah boundary, on every word he repeats there", async () => {
    let seen = 0;
    for (const f of files) {
      await breathe();
      const t: SurahTimings = load(f);
      for (const p of t.repeats) for (const [ayah, word, start, end] of p.words) { expect(wordAt(t, (start + end) / 2, { hold: true }), f).toMatchObject({ ayah, word, repeat: true }); seen++; }
    }
    expect(seen).toBeGreaterThan(1000);
  }, 120_000);
  it("has no false step back in the first words of an ayah", async () => {
    for (const f of files) {
      await breathe();
      for (const a of (load(f) as SurahTimings).ayahs) {
        const [p, q, r] = a.words;
        if (r && p[2] - p[1] <= 40 && r[0] === p[0] && q[0] !== p[0]) throw new Error(`${f} ayah ${a.ayah}: ${JSON.stringify(a.words.slice(0, 4))}`);
      }
    }
  }, 120_000);
});
