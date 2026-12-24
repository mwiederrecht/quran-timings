#!/usr/bin/env node
/**
 * Make the bulk downloads for a GitHub release, in release/:
 *   <id>.zip                    one recording: recording.json, surahs/N.json, jumps/N.json (where needed), words.csv, ayahs.csv
 *   quran-timings-all.zip       every recording, the catalogue files, LICENSE and README
 * Uses the system `tar` (bsdtar, built into Windows 10+ and macOS) to write zips.
 *
 *   node scripts/release.mjs
 */
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TAR = process.platform === "win32" ? "C:\\Windows\\System32\\tar.exe" : "bsdtar";
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "release");
const STAGE = join(OUT, "stage");
const json = (p) => JSON.parse(readFileSync(join(ROOT, p), "utf8"));
rmSync(OUT, { recursive: true, force: true });
mkdirSync(STAGE, { recursive: true });

const credit = "Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0. Audio not included; see audio_url.";
const recs = json("v1/recordings.json").recordings;
for (const r of recs) {
  const d = join(STAGE, "quran-timings", "recordings", r.id);
  mkdirSync(join(d, "surahs"), { recursive: true });
  const rec = json(`v1/recordings/${r.id}.json`);
  writeFileSync(join(d, "recording.json"), JSON.stringify(rec, null, 1));
  const words = ["surah,ayah,word,start_ms,end_ms,repeat,audio_url"];
  const ayahs = ["surah,ayah,start_ms,end_ms,audio_url,audio_sha256"];
  for (const s of rec.surahs) {
    const t = json(`v1/recordings/${r.id}/surahs/${s.surah}.json`);
    writeFileSync(join(d, "surahs", `${s.surah}.json`), JSON.stringify(t));
    if (s.jump === "table") { mkdirSync(join(d, "jumps"), { recursive: true }); cpSync(join(ROOT, `v1/recordings/${r.id}/surahs/${s.surah}/jump.json`), join(d, "jumps", `${s.surah}.json`)); }
    for (const a of t.ayahs) {
      ayahs.push([t.surah, a.ayah, a.start, a.end, t.audio.url, t.audio.sha256].join(","));
      for (const [w, st, en] of a.words) words.push([t.surah, a.ayah, w, st, en, 0, t.audio.url].join(","));
    }
    for (const p of t.repeats) for (const [a, w, st, en] of p.words) words.push([t.surah, a, w, st, en, 1, t.audio.url].join(","));
  }
  writeFileSync(join(d, "words.csv"), words.join("\n") + "\n");
  writeFileSync(join(d, "ayahs.csv"), ayahs.join("\n") + "\n");
  writeFileSync(join(d, "README.txt"), `${rec.reciter.name_en} (${rec.reciter.name_ar}), recording ${r.id}, version ${rec.version}.\n${credit}\nFormat: https://quran.software/timings/api/\n`);
  execFileSync(TAR, ["-a", "-c", "-f", join(OUT, `${r.id}.zip`), "-C", join(STAGE, "quran-timings", "recordings"), r.id]);
}
for (const f of ["index.json", "recordings.json", "reciters.json", "lookup.json"]) cpSync(join(ROOT, "v1", f), join(STAGE, "quran-timings", f));
for (const f of ["README.md", "API.md", "LICENSE", "LICENSE-DATA.txt", "CHANGELOG.md", "CITATION.cff"]) cpSync(join(ROOT, f), join(STAGE, "quran-timings", f));
execFileSync(TAR, ["-a", "-c", "-f", join(OUT, "quran-timings-all.zip"), "-C", STAGE, "quran-timings"]);
rmSync(STAGE, { recursive: true, force: true });
console.log(`release/: ${recs.length} recording zips + quran-timings-all.zip`);
