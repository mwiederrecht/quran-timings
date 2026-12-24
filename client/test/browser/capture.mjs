// Real browser, real files from the publisher: start at given places the plain way (new Audio(url), currentTime = s) and with
// createPlayer(), and record what comes out next to the player's clock. Nothing is heard: the sound goes through a gain of 0.
//   node capture.mjs <v1 folder> <jobs.json> <out folder> [--browser chrome|webkit|firefox]
// jobs: [{id, n, ms, how: "plain" | "player", secs}]; one JSON per job. Needs playwright-core (PLAYWRIGHT_CORE = its path).
import { createServer } from "node:http";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const pw = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
const [, , V1, jobsF, OUT] = process.argv, k = process.argv.indexOf("--browser"), which = k > 0 ? process.argv[k + 1] : "chrome";
const DIST = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "dist", "index.js");
mkdirSync(OUT, { recursive: true });
const srv = createServer((q, r) => {
  const u = q.url.split("?")[0];
  if (u === "/lib.js") { r.setHeader("content-type", "text/javascript"); return r.end(readFileSync(DIST)); }
  if (u.startsWith("/v1/")) { const f = join(V1, u.slice(4)); if (!existsSync(f)) { r.writeHead(404); return r.end(); } r.setHeader("content-type", "application/json"); return r.end(readFileSync(f)); }
  r.setHeader("content-type", "text/html"); r.end("<!doctype html><title>jumps</title><button>play</button>");
});
await new Promise((ok) => srv.listen(0, "127.0.0.1", ok));
const br = which === "chrome" ? await pw.chromium.launch({ channel: "chrome", headless: true, args: ["--autoplay-policy=no-user-gesture-required", "--mute-audio", "--disable-renderer-backgrounding"] })
  : which === "webkit" ? await pw.webkit.launch({ headless: true })
  : await pw.firefox.launch({ headless: true, firefoxUserPrefs: { "media.volume_scale": "0.0", "media.autoplay.default": 0, "media.autoplay.blocking_policy": 0 } });
const jobs = JSON.parse(readFileSync(jobsF, "utf8"));
for (const [i, j] of jobs.entries()) {
  const g = await br.newPage(), errs = [];
  g.on("pageerror", (e) => errs.push(e.message));
  await g.goto(`http://127.0.0.1:${srv.address().port}/`);
  await g.click("button");
  const o = await g.evaluate(async (j) => {
    const L = await import("/lib.js"), qt = L.createClient({ baseUrl: "/v1/" });
    const lim = (p, s, w) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(Error("timeout: " + w)), s * 1000))]);
    try {
      const t = await qt.getSurahTimings(j.id, j.n), c = new AudioContext(), x = [], marks = [], words = [], events = [];
      const code = `registerProcessor("rec", class extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
        process(i) { const d = i[0][0], e = i[0][1]; for (let k = 0; k < 128; k++) this.b[this.n++] = d ? (e ? (d[k] + e[k]) / 2 : d[k]) : 0; if (this.n >= 1024) { this.port.postMessage(this.b.slice()); this.n = 0; } return true; } })`;
      await c.audioWorklet.addModule(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
      const node = new AudioWorkletNode(c, "rec"), zero = c.createGain(); zero.gain.value = 0; node.connect(zero); zero.connect(c.destination);
      const wire = (e) => { e.crossOrigin = "anonymous"; c.createMediaElementSource(e).connect(node); };
      await c.resume();
      let a, go; const t0 = performance.now();
      if (j.how === "plain") {
        a = new Audio(); wire(a); a.src = t.audio.url;
        go = async () => { await new Promise((ok, no) => { a.onloadedmetadata = ok; a.onerror = () => no(Error("load")); }); const s = new Promise((ok) => { a.onseeked = ok; }); a.currentTime = j.ms / 1000; await s; await a.play(); };
      } else {
        a = L.createPlayer(); a.elements.forEach(wire); a.open(t, await qt.getJumpTable(j.id, j.n));
        go = async () => { const there = a.jumpTo(j.ms); const p = a.play(); await there; await p; };
      }
      for (const e of ["error", "waiting", "ended", "pause"]) a.addEventListener(e, () => events.push([e, a.currentTime]));
      const stop = L.syncAudio(a, t, (w) => words.push([a.currentTime, w ? `${w.ayah}:${w.word}` : null]));
      node.port.onmessage = (e) => { marks.push([x.length + 1024, a.currentTime, a.paused || a.seeking ? 0 : 1]); for (const v of e.data) x.push(Math.round(v * 32000)); };
      await lim(go(), 60, "start"); const startMs = performance.now() - t0, end = performance.now() + (j.secs + 20) * 1000;
      while (a.currentTime < j.ms / 1000 + j.secs && !a.ended && performance.now() < end) await new Promise((ok) => setTimeout(ok, 50));
      stop(); a.pause();
      return { sr: c.sampleRate, startMs: Math.round(startMs), table: !!a.usesTable, ended: a.ended, words, events, marks, x };
    } catch (e) { return { err: String(e?.message || e) }; }
  }, j);
  writeFileSync(join(OUT, `${j.id}_${j.n}_${j.ms}_${j.how}_${which}.json`), JSON.stringify({ ...j, browser: which, errs, ...o }));
  console.log(`${i + 1}/${jobs.length} ${j.id}/${j.n} ${j.ms} ${j.how} ${o.err || o.startMs + " ms to start"} ${errs.join(" | ")}`);
  await g.close();
}
await br.close(); srv.close();
