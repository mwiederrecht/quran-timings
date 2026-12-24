#!/usr/bin/env node
/**
 * sync.mjs: copy gate-passed timings from the private alignment repo into this
 * public library, in the library's own v1 format.
 *
 *   node sync/sync.mjs [--source <path to quran-recitation-timings checkout>] [--dry-run]
 *
 * Reads only what is COMMITTED in the source (git archive HEAD), never its working tree,
 * so a half-written file from the running alignment queue can never leak in. Writes v1/
 * and CHANGELOG.md here. Prints a one-line JSON summary on the last line.
 *
 * Versions (semver, per recording): a new recording starts at 1.0.0; new or re-aligned
 * surahs bump the minor version; metadata-only changes bump the patch; the major
 * version changes only with the API schema (v1 -> v2).
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const SOURCE = resolve(opt("--source", process.env.QT_SOURCE || "C:/Development/tajweed-reciter-timings"));
const DRY = args.includes("--dry-run");
const CFG = JSON.parse(readFileSync(join(ROOT, "sync", "config.json"), "utf8"));
const V1 = join(ROOT, "v1");
const SITE = "https://quran.software/timings";
const TODAY = new Date().toISOString().slice(0, 10);
const CREDIT = "Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0";

const readJSON = (p, d) => (existsSync(p) ? JSON.parse(readFileSync(p, "utf8")) : d);
const writeJSON = (p, obj) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(obj) + "\n"); };
const writePretty = (p, obj) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, JSON.stringify(obj, null, 1) + "\n"); };
const sha = (s) => createHash("sha256").update(s).digest("hex");
const bump = (v, part) => {
  const [a, b, c] = v.split(".").map(Number);
  return part === "minor" ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
};

// ------------------------------------------------------------- 1. snapshot the source at HEAD
const srcCommit = execFileSync("git", ["-C", SOURCE, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const snap = mkdtempSync(join(tmpdir(), "qt-sync-"));
const tarPath = join(snap, "src.tar");
// letters/ (beta) only when some are committed: git archive fails on a pathspec that matches nothing
const hasLetterFiles = execFileSync("git", ["-C", SOURCE, "ls-tree", "-r", "--name-only", "HEAD", "data/timings"],
  { encoding: "utf8", maxBuffer: 1 << 28 }).split("\n").some((f) => /\/letters\/\d{3}\.json$/.test(f));
execFileSync("git", ["-C", SOURCE, "archive", "--format=tar", "-o", tarPath, "HEAD", "--",
  ":(glob)data/timings/*/recording.json", ":(glob)data/timings/*/qf/*.json",
  ":(glob)data/timings/*/audio_manifest.json", ":(glob)data/timings/*/checks.json",
  ":(glob)data/timings/*/run_log.jsonl", ...(hasLetterFiles ? [":(glob)data/timings/*/letters/*.json"] : [])],
  { stdio: "inherit" });
execFileSync("tar", ["-xf", "src.tar"], { cwd: snap });
const TIM = join(snap, "data", "timings");

// ------------------------------------------------------------- 2. helpers
const RIWAYAH = { "Rewayat Hafs A'n Assem": { id: "hafs", name_en: "Hafs 'an 'Asim", name_ar: "حفص عن عاصم" } };
const STYLE = { Murattal: "murattal", Mujawwad: "mujawwad", Muallim: "muallim",
  "Almusshaf Al Mojawwad": "mujawwad", "Almusshaf Al Mo'lim": "muallim" };

function gate(dir) {
  const c = readJSON(join(dir, "checks.json"));
  if (!c) return { passed: false, reasons: ["no checks.json"] };
  const S = Object.values(c.surahs);
  const log = existsSync(join(dir, "run_log.jsonl")) ? readFileSync(join(dir, "run_log.jsonl"), "utf8").split("\n") : [];
  // the run log can hold a surah more than once (re-runs): count each surah's audio once
  const secs = {};
  for (const l of log) { if (!l.includes("audio_s")) continue; try { const o = JSON.parse(l); secs[o.chapter] = o.audio_s; } catch {} }
  const hours = Object.values(secs).reduce((a, b) => a + b, 0) / 3600;
  const n = Math.max(S.length, 1);
  const unexpl = S.reduce((a, o) => a + (o.unexplained_speech?.length || 0), 0);
  const structural = S.filter((o) => (o.squeezed?.length) || (o.long_word_gaps?.length) || o.leading_letters >= 15 || o.trailing_letters >= 15).length;
  const poor = S.filter((o) => (o.flag || []).some((w) => w.startsWith("poor overall fit"))).length;
  const pause = c.summary.boundaries_with_pause_ge10db || 0;
  const G = CFG.gate, why = [];
  const m = { audio_hours: +hours.toFixed(2), unexplained_per_hour: hours ? +(unexpl / hours).toFixed(1) : 0,
    structural_surah_share: +(structural / n).toFixed(3), poor_fit_surah_share: +(poor / n).toFixed(3), pause_share: pause };
  if (m.unexplained_per_hour > G.unexplained_per_hour_max) why.push("too much unexplained speech");
  if (m.structural_surah_share > G.structural_surah_share_max) why.push("too many surahs with missing audio or long gaps");
  if (m.poor_fit_surah_share > G.poor_fit_surah_share_max) why.push("too many surahs fit poorly");
  if (pause < G.pause_share_min) why.push("too few verse ends fall in a pause");
  return { passed: !why.length, reasons: why, measured: m, summary: c.summary, surahs: c.surahs };
}

function reciterId(slug) {
  if (CFG.reciter_ids[slug]) return CFG.reciter_ids[slug];
  return slug.replace(/^(qf|qul|qa)\d+-/, "").replace(/-r\d+$/, "").replace(/-(murattal|mujawwad|muallim)$/, "").replace(/-al-/g, "-");
}

function sourceOf(meta) {
  const host = new URL(meta.server.replace("{n}.mp3", "").replace("{nnn}.mp3", "")).hostname;
  if (host.endsWith("mp3quran.net")) {
    return { name: "mp3quran.net", site: "https://mp3quran.net" };
  }
  if (host.endsWith("quranicaudio.com")) return { name: "quranicaudio.com", site: "https://quranicaudio.com" };
  if (host.endsWith("islamhouse.com")) return { name: "islamhouse.com", site: "https://islamhouse.com" };
  // our own unchanged copy, for a recording we time from our own files
  if (host === "audio.mushaftajweed.com") return { name: "mushaftajweed.com", site: "https://mushaftajweed.com", own: true };
  return { name: host, site: `https://${host}` };
}

/**
 * When the reciter goes back over the boundary of two ayahs, the aligner keeps the ayahs apart and squeezes the first reading of
 * the next ayah's opening words into 20 ms slivers at its start. A highlight would blink on word 1, stay on word 2 and jump
 * back to 1, though he repeats nothing there. Those slivers go; the ayah starts on its real reading (mushaftajweed.com
 * has done the same since 19 Dec 2026).
 */
let dropped = 0; // ayahs so corrected
function dropSlivers(words, from) {
  let s = [...words].sort((p, q) => p[1] - q[1]);
  const n = s.length;
  for (let m = 1; s[0]?.[2] - s[0]?.[1] <= 40 && 2 * m <= s.length;) {
    if (s.slice(0, m).every((w, i) => w[0] === s[m + i][0])) { s = s.slice(m); m = 1; } else m++;
  }
  if (s.length === n) return words;
  dropped++;
  return [[s[0][0], Math.min(s[0][1], from), s[0][2]], ...s.slice(1)];
}

// source QF shape -> v1 surah
function convertSurah(qf, man, id, n, flags) {
  const a = qf.audio_file;
  const ayahs = a.verse_timings.map((v) => {
    let words = v.segments.map((s) => [s[0], s[1], s[2]]);
    if (v.verse_key === "2:181") {
      // The source word list counts this ayah's number (١٨١) as a 14th word, and the aligner timed it.
      // Drop it and let word 13 run to the end of that time.
      const ph = words.filter((w) => w[0] === 14);
      words = words.filter((w) => w[0] !== 14);
      const last = words.filter((w) => w[0] === 13).pop();
      if (ph.length && last) last[2] = Math.max(last[2], ...ph.map((w) => w[2]));
    }
    return { ayah: Number(v.verse_key.split(":")[1]), start: v.timestamp_from, end: v.timestamp_to, words: dropSlivers(words, v.timestamp_from) };
  });
  const repeats = (a.repeat_passes || []).map((p) => ({
    start: p.timestamp_from, end: p.timestamp_to,
    words: p.segments.map((s) => [Number(String(s[0]).split(":")[1]), s[1], s[2], s[3]]),
  }));
  const out = {
    recording: id,
    surah: n,
    audio: {
      url: man?.source_url || a.source_url,
      bytes: man?.bytes ?? a.file_size,
      sha256: man?.sha256 || a.sha256,
      duration_ms: man?.duration_ms ?? a.duration,
      format: "mp3",
    },
    preamble: (a.preamble || []).map((p) => ({ type: p.label, start: p.timestamp_from, end: p.timestamp_to })),
    ayahs,
    repeats,
    flags,
    machine_aligned: true,
  };
  return out;
}

/**
 * Letter timings (beta) for one surah, fitted to the published words: the ayahs and word segments
 * must match one for one (same positions in the same order), or the surah gets no letters.
 * First letter starts at the word's start, last ends at its end, each letter ends where the next starts.
 */
function convertLetters(L, s) {
  if (!L || !Array.isArray(L.ayahs)) return null;
  const byAyah = new Map(L.ayahs.map((a) => [a.ayah, a]));
  const ayahs = [];
  for (const a of s.ayahs) {
    let la = byAyah.get(a.ayah);
    // 2:181: the published words drop the source's phantom 14th word (the ayah number); drop its letters too
    if (s.surah === 2 && a.ayah === 181 && la) la = { ...la, words: la.words.filter((w) => w.position !== 14) };
    if (!la || la.words.length !== a.words.length) return null;
    const words = [];
    for (let i = 0; i < a.words.length; i++) {
      const [pos, ws, we] = a.words[i];
      const lw = la.words[i];
      if (lw.position !== pos || !lw.letters.length) return null;
      const st = [];
      for (const [idx, t0] of lw.letters) {
        const t = st.length ? Math.min(Math.max(t0, st[st.length - 1][1] + 1), we - 1) : ws;
        if (st.length && t <= st[st.length - 1][1]) continue;
        st.push([idx, t]);
      }
      const letters = st.map(([idx, t], k) => [idx, t, k + 1 < st.length ? st[k + 1][1] : we]);
      const w = { position: pos, letters };
      if (lw.approx?.length) w.approx = lw.approx.filter((x) => st.some(([idx]) => idx === x));
      if (w.approx && !w.approx.length) delete w.approx;
      words.push(w);
    }
    ayahs.push({ ayah: a.ayah, words });
  }
  return { letters_version: L.version || "beta", ayahs };
}

/** What sync/jumps.py found out about this very audio file: {jump: "plain" | "table", end, points} or null (not checked). */
function jumpOf(J, s) {
  const j = J[s.surah];
  return j && j.sha256 === s.audio.sha256 ? j : null;
}

// ------------------------------------------------------------- 3. walk the source
const prevIndex = readJSON(join(V1, "index.json"), { recordings: [] });
const changes = [];
const recordings = [];
const skipped = {};
const slugs = readdirSync(TIM).filter((s) => existsSync(join(TIM, s, "qf")));

for (const slug of slugs.sort()) {
  const dir = join(TIM, slug);
  if (CFG.exclude[slug]) { skipped[slug] = "excluded: " + CFG.exclude[slug]; continue; }
  const meta = readJSON(join(dir, "recording.json")) || CFG.legacy[slug];
  if (!meta) { skipped[slug] = "no recording.json (still running?)"; continue; }
  if (!meta.gate?.passed) { skipped[slug] = "source gate not passed"; continue; }
  const host = new URL(meta.server.replace(/\{n+\}\.mp3$/, "")).hostname;
  if (CFG.exclude_hosts.hosts.some((h) => host === h || host.endsWith("." + h))) { skipped[slug] = `audio host ${host} held back (see config exclude_hosts)`; continue; }
  const g = gate(dir);
  if (!g.passed) { skipped[slug] = "gate recomputed here failed: " + g.reasons.join("; "); continue; }
  const riw = RIWAYAH[meta.riwayah];
  if (!riw) { skipped[slug] = "unknown riwayah " + meta.riwayah; continue; }

  const id = CFG.ids?.[slug] || slug;
  const man = readJSON(join(dir, "audio_manifest.json"), { files: {} });
  const prev = readJSON(join(V1, "recordings", `${id}.json`));
  const prevHashes = Object.fromEntries((prev?.surahs || []).map((s) => [s.surah, s]));
  const files = readdirSync(join(dir, "qf")).filter((f) => /^\d{3}\.json$/.test(f)).sort();
  const jumps = readJSON(join(ROOT, "sync", "jumps", `${id}.json`), {});
  const surahs = [];
  let changed = [], added = [], slivers = [];
  let words = 0;
  for (const f of files) {
    const n = Number(f.slice(0, 3));
    const qf = readJSON(join(dir, "qf", f));
    const c = g.surahs[String(n)] || {};
    const flags = [...new Set((c.flag || []).concat(qf.audio_file.flag ? [qf.audio_file.flag] : []))];
    const before = dropped;
    const s = convertSurah(qf, man.files[f.replace(".json", ".mp3")], id, n, flags);
    const body = JSON.stringify({ ...s, version: undefined });
    const hash = sha(body).slice(0, 16);
    const p = prevHashes[n];
    if (!p) added.push(n); else if (p.hash !== hash) (dropped > before ? slivers : changed).push(n);
    const nWords = s.ayahs.reduce((a, v) => a + new Set(v.words.map((w) => w[0])).size, 0);
    words += nWords;
    const letters = convertLetters(readJSON(join(dir, "letters", f)), s);
    // (not part of the hash: it says nothing about the timings)
    surahs.push({ s, hash, n, nWords, fit: c.fit_median ?? null, letters, jump: jumpOf(jumps, s) });
  }
  if (!surahs.length) { skipped[slug] = "no surahs"; continue; }

  const rid = reciterId(id);
  const nameEn = CFG.names_en[rid] || meta.name_en.replace(/\s*\(.*\)\s*$/, "");
  const style = STYLE[meta.style] || meta.style.toLowerCase();
  const src = sourceOf(meta);
  const qfId = meta.qf_match ? Number(meta.qf_match.split(":")[0]) : null;
  // what the publisher's server allows, once every file has been asked
  const asked = surahs.every((x) => x.jump) && { byte_ranges: surahs.every((x) => x.jump.byte_ranges !== false), cross_origin: surahs.every((x) => x.jump.cross_origin !== false) };
  const qulId = meta.qul_match ? Number(meta.qul_match.split(":")[0]) : null;
  const record = {
    id,
    reciter: { id: rid, name_en: nameEn, name_ar: meta.name_ar.replace(/\s*\(.*\)\s*$/, "") },
    riwayah: riw,
    style,
    source: {
      name: src.name,
      site: src.site,
      audio_base: meta.server,
      mp3quran: meta.mp3quran_reciter_id ? { reciter_id: Number(meta.mp3quran_reciter_id), moshaf_id: meta.moshaf_id ? Number(meta.moshaf_id) : null } : null,
      qf_recitation_id: qfId,
      qul_recitation_id: qulId,
      name_as_published: meta.name_en.replace(/\s*\(.*\)\s*$/, ""),
      ...(asked ? { audio_server: asked } : {}),
    },
    licence: {
      timings: "CC-BY-4.0",
      credit: CREDIT,
      audio: src.own ? "Not included. The recording belongs to its reciter and publisher; the address is our own unchanged copy of the files at audio.mushaftajweed.com." : `Not included. The recording belongs to its publisher; play or download it from ${src.name} under that site's own terms.`,
    },
    coverage: { surahs: surahs.map((x) => x.n), count: surahs.length, complete: surahs.length === 114, ...(CFG.notes?.[slug] ? { note: CFG.notes[slug] } : {}) },
    stats: { words_timed: words, audio_hours: g.measured.audio_hours },
    quality: {
      machine_aligned: true,
      human_checked: false,
      gate: { passed: true, thresholds: CFG.gate, measured: g.measured },
      fit_median: g.summary.reciter_fit_median ?? null,
      surahs_flagged: surahs.filter((x) => x.s.flags.length).length,
      boundaries_in_pause: g.measured.pause_share,
      repeats_found: g.summary.repeats_fixed_total ?? null,
    },
    method: {
      aligner: `our own forced aligner (${g.summary.aligner || "quran-align-anything 0.3.0"})`,
      model: "jonatasgrosman/wav2vec2-large-xlsr-53-arabic (Apache-2.0)",
      word_numbering: "Quran Foundation word positions (quran.com API v4, words=true, end-of-ayah marker excluded); 1-based within each ayah",
      source_commit: srcCommit,
    },
    version: prev?.version || "1.0.0",
    updated: prev?.updated || TODAY,
    changelog: prev?.changelog || [],
    surahs: surahs.map((x) => ({
      surah: x.n,
      url: `recordings/${id}/surahs/${x.n}.json`,
      audio: x.s.audio,
      ayahs: x.s.ayahs.length,
      words: x.nWords,
      fit_median: x.fit,
      flags: x.s.flags,
      ...(x.jump?.jump ? { jump: x.jump.jump } : {}),
      ...(x.letters ? { has_letters: true } : {}),
      hash: x.hash,
      version: prevHashes[x.n] && prevHashes[x.n].hash === x.hash && (!x.letters || prevHashes[x.n].has_letters)
        ? prevHashes[x.n].version : null,
    })),
  };
  const lettersNew = surahs.filter((x) => x.letters && !prevHashes[x.n]?.has_letters && prevHashes[x.n]).map((x) => x.n);
  if (surahs.some((x) => x.letters)) record.has_letters = true;

  // versioning
  let note = null;
  if (!prev) {
    record.version = "1.0.0";
    note = `First published: ${surahs.length} surahs.`;
  } else if (added.length || changed.length || slivers.length || lettersNew.length) {
    record.version = bump(prev.version, "minor");
    note = [added.length && `${added.length} surahs added (${added.join(", ")})`,
            changed.length && `${changed.length} surahs re-aligned (${changed.join(", ")})`,
            slivers.length && `${slivers.length} surahs corrected: no false step back in the first words of an ayah after a repeat (${slivers.join(", ")})`,
            lettersNew.length && `letter timings (beta) added for ${lettersNew.length} surahs`].filter(Boolean).join("; ") + ".";
  } else {
    const strip = (r) => JSON.stringify({ ...r, version: 0, updated: 0, changelog: 0, method: { ...r.method, source_commit: 0 } });
    if (strip({ ...record, surahs: record.surahs.map((s) => ({ ...s, version: s.version || prevHashes[s.surah]?.version })) }) !== strip(prev)) {
      record.version = bump(prev.version, "patch");
      const j = record.surahs.filter((s) => s.jump && s.jump !== prevHashes[s.surah]?.jump), t = j.filter((s) => s.jump === "table").length;
      note = j.length ? `jumps checked in ${j.length} surahs${t ? `, ${t} with a jump table` : ""}; timings unchanged.` : "Metadata updated.";
    }
  }
  if (note) {
    record.updated = TODAY;
    record.changelog = [{ version: record.version, date: TODAY, changes: note, source_commit: srcCommit.slice(0, 7) }, ...record.changelog];
    changes.push(`${id} ${record.version}: ${note}`);
  }
  for (const s of record.surahs) if (!s.version) s.version = record.version;
  recordings.push({ record, surahs });
}

// removed recordings (kept out of the API, recorded in the changelog)
const removed = prevIndex.recordings.map((r) => r.id).filter((id) => !recordings.some((x) => x.record.id === id));
for (const id of removed) changes.push(`${id}: withdrawn from the library (${skipped[id] || "no longer in the source"}).`);

// ------------------------------------------------------------- 4. write v1/
if (!DRY) {
  rmSync(join(V1, "recordings"), { recursive: true, force: true });
  rmSync(join(V1, "surahs"), { recursive: true, force: true });
  const audioOf = (t) => ({ url: t.audio.url, bytes: t.audio.bytes, sha256: t.audio.sha256, duration_ms: t.audio.duration_ms });
  const jumpField = (x) => (x.jump?.jump ? { jump: x.jump.jump } : {});
  for (const { record, surahs } of recordings) {
    writePretty(join(V1, "recordings", `${record.id}.json`), record);
    for (const x of surahs) {
      const v = record.surahs.find((s) => s.surah === x.n).version;
      writeJSON(join(V1, "recordings", record.id, "surahs", `${x.n}.json`), { ...x.s, ...jumpField(x), version: v });
      if (x.jump?.jump === "table") {
        writeJSON(join(V1, "recordings", record.id, "surahs", String(x.n), "jump.json"),
          { recording: record.id, surah: x.n, audio: audioOf(x.s), format: "points: [ms, byte, quiet]; end: [ms, byte]; see API.md", end: x.jump.end, points: x.jump.points });
      }
      if (x.letters) {
        writeJSON(join(V1, "recordings", record.id, "surahs", String(x.n), "letters.json"),
          { recording: record.id, surah: x.n, version: v, letters_version: x.letters.letters_version, beta: true,
            audio: { url: x.s.audio.url, bytes: x.s.audio.bytes, sha256: x.s.audio.sha256, duration_ms: x.s.audio.duration_ms },
            format: "letters: [index, start_ms, end_ms]; index = 0-based base letter (Unicode Lo) in the word's Uthmani spelling; see API.md",
            ayahs: x.letters.ayahs });
      }
    }
  }
  // ayah-level files: small, for players that only need ayah starts and ends
  const ayahRows = (t) => t.ayahs.map((a) => [a.ayah, a.start, a.end]);
  const bySurah = {};
  for (const { record, surahs } of recordings) {
    const all = [];
    for (const x of surahs) {
      const v = record.surahs.find((s) => s.surah === x.n).version;
      const row = { surah: x.n, version: v, audio: audioOf(x.s), preamble: x.s.preamble, ayahs: ayahRows(x.s), ...jumpField(x) };
      writeJSON(join(V1, "recordings", record.id, "surahs", String(x.n), "ayahs.json"), { recording: record.id, ...row });
      all.push(row);
      (bySurah[x.n] ||= []).push({ recording: record.id, reciter: record.reciter, style: record.style, version: v, audio: audioOf(x.s), preamble: x.s.preamble, ayahs: ayahRows(x.s), ...jumpField(x) });
    }
    writeJSON(join(V1, "recordings", record.id, "ayahs.json"), { recording: record.id, reciter: record.reciter, version: record.version, format: "ayahs: [ayah, start_ms, end_ms]", surahs: all });
  }
  for (let n = 1; n <= 114; n++) writeJSON(join(V1, "surahs", String(n), "ayahs.json"), { surah: n, format: "ayahs: [ayah, start_ms, end_ms]", recordings: bySurah[n] || [] });

  const summary = (r) => ({
    id: r.id, reciter: r.reciter, riwayah: r.riwayah.id, style: r.style, source: r.source.name,
    surahs: r.coverage.count, complete: r.coverage.complete, ...(r.coverage.note ? { note: r.coverage.note } : {}), words_timed: r.stats.words_timed,
    surahs_flagged: r.quality.surahs_flagged, version: r.version, updated: r.updated,
    url: `recordings/${r.id}.json`,
  });
  const recs = recordings.map((x) => x.record);
  writePretty(join(V1, "recordings.json"), { count: recs.length, recordings: recs.map(summary) });

  const byReciter = {};
  for (const r of recs) (byReciter[r.reciter.id] ||= { ...r.reciter, recordings: [] }).recordings.push(r.id);
  writePretty(join(V1, "reciters.json"), { count: Object.keys(byReciter).length, reciters: Object.values(byReciter).sort((a, b) => a.name_en.localeCompare(b.name_en)) });

  for (let n = 1; n <= 114; n++) {
    const who = recs.filter((r) => r.coverage.surahs.includes(n)).map((r) => {
      const s = r.surahs.find((s) => s.surah === n);
      return { recording: r.id, reciter: r.reciter, style: r.style, url: s.url, audio: s.audio.url, duration_ms: s.audio.duration_ms, flags: s.flags.length };
    });
    writePretty(join(V1, "surahs", `${n}.json`), { surah: n, count: who.length, recordings: who });
  }

  const lookup = { mp3quran_moshaf: {}, qf_recitation: {}, qul_recitation: {}, audio_base: {} };
  for (const r of recs) {
    if (r.source.mp3quran?.moshaf_id) lookup.mp3quran_moshaf[r.source.mp3quran.moshaf_id] = r.id;
    if (r.source.qf_recitation_id) lookup.qf_recitation[r.source.qf_recitation_id] = r.id;
    if (r.source.qul_recitation_id) lookup.qul_recitation[r.source.qul_recitation_id] = r.id;
    lookup.audio_base[r.source.audio_base] = r.id;
  }
  writePretty(join(V1, "lookup.json"), lookup);

  const totalWords = recs.reduce((a, r) => a + r.stats.words_timed, 0);
  const index = {
    name: "Quran Timings Library",
    api: "v1",
    docs: SITE,
    base_url: SITE + "/v1/",
    note: "Every url in this API is relative to base_url (or to any mirror of it, e.g. https://cdn.jsdelivr.net/gh/mwiederrecht/quran-timings@main/v1/).",
    licence: "Timings CC BY 4.0. Audio not included; it belongs to its publishers.",
    credit: CREDIT,
    updated: changes.length ? TODAY : prevIndex.updated || TODAY,
    source_commit: srcCommit,
    counts: {
      recordings: recs.length,
      reciters: Object.keys(byReciter).length,
      surah_files: recs.reduce((a, r) => a + r.coverage.count, 0),
      words_timed: totalWords,
      audio_hours: +recs.reduce((a, r) => a + r.stats.audio_hours, 0).toFixed(1),
    },
    endpoints: {
      recordings: "recordings.json",
      reciters: "reciters.json",
      recording: "recordings/{id}.json",
      surah: "recordings/{id}/surahs/{n}.json",
      ayah: "ayah/{id}/{n}/{a}.json",
      surah_ayahs: "recordings/{id}/surahs/{n}/ayahs.json",
      recording_ayahs: "recordings/{id}/ayahs.json",
      surah_ayahs_all_recordings: "surahs/{n}/ayahs.json",
      ...(recs.some((r) => r.has_letters) ? { letters: "recordings/{id}/surahs/{n}/letters.json (beta)" } : {}),
      ...(recordings.some((x) => x.surahs.some((s) => s.jump?.jump === "table")) ? { jump_table: "recordings/{id}/surahs/{n}/jump.json (surahs whose jump is \"table\")" } : {}),
      exports: "export/{id}/{n}/{words.vtt|ayahs.vtt|words.srt|ayahs.srt|lyrics.lrc|qf.json|tanzil.txt}",
      bundle: "recordings/{id}/bundle.json",
      who_covers_surah: "surahs/{n}.json",
      lookup: "lookup.json",
    },
    recordings: recs.map((r) => ({ id: r.id, version: r.version, updated: r.updated })),
  };
  writePretty(join(V1, "index.json"), index);

  if (changes.length) {
    const cl = join(ROOT, "CHANGELOG.md");
    const old = existsSync(cl) ? readFileSync(cl, "utf8").replace(/^# Changelog\s*/, "") : "";
    writeFileSync(cl, `# Changelog\n\n## ${TODAY} (source ${srcCommit.slice(0, 7)})\n\n${changes.map((c) => "- " + c).join("\n")}\n\n${old}`.trimEnd() + "\n");
  }
}
rmSync(snap, { recursive: true, force: true });
for (const [k, v] of Object.entries(skipped)) console.error(`skip ${k}: ${v}`);
if (DRY) for (const c of changes) console.error(`change ${c}`);
console.log(JSON.stringify({ recordings: recordings.length, changes: changes.length, removed, source: srcCommit.slice(0, 7) }));
