// createPlayer() used the way apps use it, with the publisher's real files, in a real browser, muted.
//   node behave.mjs <v1 folder> [--browser chrome|webkit|firefox]      Needs playwright-core (PLAYWRIGHT_CORE = its path).
import { createServer } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
const V1 = process.argv[2], k = process.argv.indexOf("--browser"), which = k > 0 ? process.argv[k + 1] : "chrome";
const DIST = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "dist", "index.js");
const srv = createServer((q, r) => {
  const u = q.url.split("?")[0], f = join(V1, u.slice(4));
  if (u === "/lib.js") { r.setHeader("content-type", "text/javascript"); return r.end(readFileSync(DIST)); }
  if (u.startsWith("/v1/")) { if (!existsSync(f)) { r.writeHead(404); return r.end(); } r.setHeader("content-type", "application/json"); return r.end(readFileSync(f)); }
  r.setHeader("content-type", "text/html"); r.end("<!doctype html><title>player</title><button>play</button>");
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
// no autoplay flag here: the first play() comes from a click, as on a real page
const br = which === "chrome" ? await pw.chromium.launch({ channel: "chrome", headless: true, args: ["--mute-audio"] })
  : which === "webkit" ? await pw.webkit.launch() : await pw.firefox.launch({ firefoxUserPrefs: { "media.volume_scale": "0.0" } });
const g = await br.newPage(), errs = [];
g.on("pageerror", (e) => errs.push(e.message));
await g.goto(`http://127.0.0.1:${srv.address().port}/`);
await g.evaluate(async () => {
  const L = await import("/lib.js"), qt = L.createClient({ baseUrl: "/v1/" });
  const T = "hazza-balushi-r1", P = "badr-turki-r1";
  const [t29, j29, t44, j44, b36] = await Promise.all([qt.getSurahTimings(T, 29), qt.getJumpTable(T, 29), qt.getSurahTimings(T, 44), qt.getJumpTable(T, 44), qt.getSurahTimings(P, 36)]);
  const out = (window.out = []), log = (window.log = []);
  const p = L.createPlayer(); p.muted = true;
  for (const e of ["play", "pause", "seeked", "ended", "error", "waiting"]) p.addEventListener(e, () => log.push(e));
  const wait = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
  const check = (name, ok, more = "") => out.push(`${ok ? "ok  " : "FAIL"} ${name} ${more}`);
  const near = (x, y, d = 0.3) => Math.abs(x - y) <= d;
  const until = async (f, s) => { const end = performance.now() + s * 1000; while (!f() && performance.now() < end) await wait(0.05); return f(); };
  const start = (t, a) => (t.ayahs.find((x) => x.ayah === a).start - 150) / 1000;
  try { p.open(t29); check("open() without the table is refused", false); } catch (e) { check("open() without the table is refused", /getJumpTable/.test(e.message)); }
  p.open(t29, j29); check("nothing is on its way after open()", !p.seeking);
  document.querySelector("button").onclick = async () => {
    try {
      const words = []; let stop = L.syncAudio(p, t29, (w) => words.push(w && `${w.ayah}:${w.word}`));
      const j = p.jumpTo({ ayah: 40 }), pl = p.play();
      check("the clock is at the ayah at once", near(p.currentTime, start(t29, 40), 0.01) && !p.paused && p.seeking);
      check("jumpTo() then play() in a click", (await j) === true); await pl; await wait(3); // (Safari: a second of silence first)
      check("plays from there", p.currentTime > start(t29, 40) + 0.3 && p.currentTime < start(t29, 40) + 3.5 && !p.elements.every((e) => e.paused), p.currentTime.toFixed(2)); check("lights that ayah", words.some((w) => w?.startsWith("40:")), String(words.slice(0, 3)));
      const a = p.jumpTo({ ayah: 10 }), b = p.jumpTo({ ayah: 60 }), r = await Promise.all([a, b]);
      check("a newer jump replaces the older one", r[0] === false && r[1] === true && !p.paused, JSON.stringify(r)); await wait(3); check("and plays on there", p.currentTime > start(t29, 60) + 0.1 && p.currentTime < start(t29, 60) + 3.5);
      p.pause(); const at = p.currentTime; await wait(0.6); check("pause() holds the place", p.paused && near(p.currentTime, at, 0.05) && p.elements.every((e) => e.paused));
      await p.play(); await wait(0.8); check("play() goes on from there", p.currentTime > at + 0.2 && p.currentTime < at + 1.6);
      p.pause(); await p.jumpTo({ ayah: 10 }); check("position is in the ayah jumped to", L.ayahAt(t29, p.position)?.ayah === 10 && L.wordAt(t29, p.position)?.ayah === 10);
      let late = 0; const r0 = L.syncAudio(p, t29, (w) => { if (w && w.ayah > 10) { late = p.currentTime * 1000 - t29.ayahs[10].start; p.jumpTo({ ayah: 10 }); p.play(); } });
      p.currentTime = t29.ayahs[9].end / 1000 - 1; await p.play(); await until(() => late, 8); await wait(2.5); r0();
      check("repeats an ayah", late > 0 && late < 120 && L.ayahAt(t29, p.position)?.ayah === 10 && !p.paused, `went back ${Math.round(late)} ms after its end`); p.pause();
      await p.jumpTo({ ayah: 5, word: 2 }); check("a jump while paused stays paused, at the word", p.paused && near(p.currentTime, (t29.ayahs[4].words.find((w) => w[0] === 2)[1] - 50) / 1000, 0.05));
      p.currentTime = 700; await until(() => !p.seeking, 15); check("currentTime = s jumps", near(p.currentTime, 700, 0.05));
      p.playbackRate = 2; await p.play(); const k0 = p.elements.findIndex((e) => !e.paused), c0 = p.currentTime, t0 = performance.now();
      check("goes over a join at double speed", await until(() => p.elements.findIndex((e) => !e.paused) === 1 - k0 && p.currentTime > c0 + 16, 30), `${(p.currentTime - c0).toFixed(1)} s of sound in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
      p.playbackRate = 1;
      stop(); log.length = 0; p.open(b36); check("a file that needs no table; the old one paused", !p.usesTable && p.paused && log.includes("pause"));
      { const x = p.jumpTo({ ayah: 58 }), y = p.play(); p.pause(); await x; await y; check("plain: a pause during a jump is no error", p.paused && L.ayahAt(b36, p.position)?.ayah === 58); }
      const q = p.jumpTo({ ayah: 58 }); const q2 = p.play(); await q; await q2; await wait(1); check("plain: jumps and plays", near(p.currentTime, start(b36, 58) + 1, 1), p.currentTime.toFixed(2));
      check("plain: a jump beyond, then back", (await p.jumpTo({ ayah: 80 })) && (await p.jumpTo({ ayah: 20 })) && p.currentTime < start(b36, 20) + 1);
      p.pause(); p.open(t44, j44); check("back to a file with a table", p.usesTable && p.paused && p.currentTime === 0 && p.elements.every((e) => e.paused));
      await p.jumpTo(j44.end[0] - 3000); log.length = 0; await p.play(); check("plays to the end of the surah", await until(() => p.ended, 12), log.join(",")); check("ended once, clock at the end", log.filter((x) => x === "ended").length === 1 && near(p.currentTime, p.duration, 0.1) && p.paused);
      await p.play(); await wait(1); check("play() after the end starts again", p.currentTime < 4 && !p.paused && !p.ended, p.currentTime.toFixed(2));
      try { await p.jumpTo({ ayah: 999 }); check("no such ayah", false); } catch (e) { check("no such ayah", e.status === 404); }
      const bad = { ...j44, audio: { ...j44.audio, bytes: 123 } }; p.open(t44, bad); log.length = 0;
      const e = await p.jumpTo({ ayah: 30 }).then(() => null, (x) => x); check("another file than the timings': an error, no sound", !!e && !!p.error && log.includes("error") && p.elements.every((x) => x.paused), e?.message);
      p.close(); check("close()", p.elements.every((x) => !x.src && x.paused));
    } catch (e) { out.push("FAIL threw " + (e.stack || e)); }
    window.done = true;
  };
});
await g.click("button");
await g.waitForFunction(() => window.done, null, { timeout: 180000 }).catch(() => {});
const [out, finished] = await g.evaluate(() => [window.out, !!window.done]);
console.log(which + "\n" + out.join("\n") + (errs.length ? "\nPAGE ERRORS " + errs.join(" | ") : ""));
await br.close(); srv.close();
process.exit(errs.length || out.some((x) => x.startsWith("FAIL")) || !finished ? 1 : 0);
