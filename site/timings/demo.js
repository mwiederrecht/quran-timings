// Live demo: pick a recording and a surah, press play, words light up.
// Plain JS. For files a browser cannot jump in by itself it uses the npm package's player (quran-timings.js here is a copy
// of client/dist/index.js: `npm run build:site` in client/), with the small bar #d-bar in place of the browser's own controls.
import { createPlayer } from "./quran-timings.js";
const API = "/timings/v1/";
const $ = (s) => document.querySelector(s);
const recSel = $("#d-rec"), surSel = $("#d-surah"), native = $("#d-audio"), bar = $("#d-bar"), btn = $("#d-play"), pos = $("#d-pos"), clock = $("#d-clock"), box = $("#d-text"), now = $("#d-now"), say = $("#d-say"), dl = $("#d-dl");
let audio = native, player = null, T = null, list = [], spans = new Map(), cur = null, textP = null, raf = 0, loads = 0;

const getJSON = (p) => fetch(API + p).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
const loadText = () => (textP ||= fetch("/timings/text/quran-uthmani.txt").then((r) => r.text()).then(parseTanzil));
const MERGES = { "2:181": [3], "8:6": [4], "13:37": [8], "37:130": [3] };
function parseTanzil(file) {
  const res = {};
  for (const line of file.split("\n")) {
    const p = line.split("|");
    if (p.length !== 3) continue;
    const s = +p[0], a = +p[1];
    const out = [];
    for (const tok of p[2].trim().split(/\s+/)) { if (/\p{L}/u.test(tok) || !out.length) out.push(tok); else out[out.length - 1] += " " + tok; }
    let w = a === 1 && s !== 1 && s !== 9 ? out.slice(4) : out;
    for (const m of (MERGES[`${s}:${a}`] || [])) w.splice(m - 1, 2, w[m - 1] + " " + w[m]);
    (res[s] ||= {})[a] = w;
  }
  return res;
}

function flatten(t) {
  const L = [];
  for (const a of t.ayahs) for (const [w, s, e] of a.words) L.push({ a: a.ayah, w, s, e });
  for (const p of t.repeats || []) for (const [a, w, s, e] of p.words) L.push({ a, w, s, e });
  return L.sort((x, y) => x.s - y.s);
}
function at(ms) {
  let lo = 0, hi = list.length - 1, i = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (list[m].s <= ms) { i = m; lo = m + 1; } else hi = m - 1; }
  if (i < 0) return null;
  const x = list[i];
  if (ms < x.e) return x;
  const ay = T.ayahs.find((v) => v.ayah === x.a);
  return ay && ms < ay.end ? x : null; // hold through the pause inside the ayah
}
function show(x) {
  const k = x ? `${x.a}:${x.w}` : null;
  if (k === cur) return;
  if (cur) spans.get(cur)?.classList.remove("on");
  cur = k;
  if (k) {
    const el = spans.get(k);
    if (el) { el.classList.add("on"); if (!audio.paused) el.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
    now.textContent = `${T.surah}:${k}  ·  ${(x.s / 1000).toFixed(2)} s → ${(x.e / 1000).toFixed(2)} s`;
  }
}
let dragging = false;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const showBar = () => {
  btn.textContent = player.paused ? "Play" : "Pause";
  if (!dragging) pos.value = player.currentTime;
  pos.setAttribute("aria-valuetext", mmss(player.currentTime));
  clock.textContent = `${mmss(player.currentTime)} / ${mmss(player.duration)}`;
};
function usePlayer(t, table) {
  if (player) player.pause();
  native.pause();
  native.hidden = !!table; bar.hidden = !table;
  if (!table) { audio = native; native.preload = "none"; native.src = t.audio.url; return; } // nothing is fetched until you press play
  if (!player) {
    player = createPlayer();
    listen(player);
    for (const e of ["play", "pause", "timeupdate", "seeked", "ended", "loadedmetadata"]) player.addEventListener(e, showBar);
    player.addEventListener("error", () => { say.textContent = now.textContent = "The audio could not be loaded. Press play to try again."; });
  }
  native.removeAttribute("src");
  audio = player;
  player.open(t, table);
  pos.max = Math.floor(player.duration);
  showBar();
}
const tick = () => { if (T) show(at(audio.currentTime * 1000)); if (!audio.paused) raf = requestAnimationFrame(tick); };

async function load() {
  const id = recSel.value, n = +surSel.value;
  box.setAttribute("aria-busy", "true");
  box.textContent = "Loading…";
  try {
    const [t, text] = await Promise.all([getJSON(`recordings/${id}/surahs/${n}.json`), loadText()]);
    const table = t.jump === "table" ? await getJSON(`recordings/${id}/surahs/${n}/jump.json`) : null;
    T = t; list = flatten(t); spans = new Map(); cur = null;
    usePlayer(t, table); // the publisher's own file
    const frag = document.createDocumentFragment();
    for (const a of t.ayahs) {
      const words = text[n][a.ayah] || [];
      words.forEach((wt, i) => {
        const s = document.createElement("span");
        s.className = "w"; s.textContent = wt; s.dataset.k = `${a.ayah}:${i + 1}`;
        s.setAttribute("role", "button"); s.tabIndex = spans.size ? -1 : 0; // one Tab stop for the text; the arrow keys go from word to word
        spans.set(s.dataset.k, s);
        frag.append(s, " ");
      });
      const m = document.createElement("span"); m.className = "aya"; m.textContent = `﴿${a.ayah.toLocaleString("ar-EG")}﴾`;
      frag.append(m, " ");
    }
    box.replaceChildren(frag);
    const ex = `${API}export/${id}/${n}`;
    dl.innerHTML = `Download this surah: <a href="${API}recordings/${id}/surahs/${n}.json">JSON</a> · <a href="${ex}/words.vtt">words.vtt</a> · <a href="${ex}/ayahs.vtt">ayahs.vtt</a> · <a href="${ex}/words.srt">words.srt</a> · <a href="${ex}/lyrics.lrc">lyrics.lrc</a> · <a href="${ex}/qf.json">QF shape</a>` +
      (t.flags.length ? `<br><span class="muted">Automatic checks flagged this surah: ${t.flags.join("; ")}.</span>` : "");
    now.textContent = "Press play, or click a word.";
    if (loads++) say.textContent = `${surSel.selectedOptions[0].text}, ${recSel.selectedOptions[0].text}: ready.`;
    history.replaceState(null, "", `?r=${id}&s=${n}#demo`);
  } catch (e) {
    box.textContent = ""; const no = document.createElement("span"); no.lang = "en"; no.dir = "ltr"; no.textContent = say.textContent = "This surah is not in this recording. Pick another."; box.append(no);
    T = null;
  }
  box.removeAttribute("aria-busy");
}

const playWord = (e) => {
  const k = e.target.dataset?.k;
  if (!k || !T) return;
  const [a, w] = k.split(":").map(Number);
  const seg = T.ayahs.find((v) => v.ayah === a)?.words.find((x) => x[0] === w);
  if (seg) { audio.currentTime = seg[1] / 1000; audio.play().catch(() => {}); }
};
box.addEventListener("click", playWord);
box.addEventListener("focusin", (e) => { // the word that has the focus is the Tab stop
  if (!e.target.dataset?.k) return;
  for (const o of box.querySelectorAll("[tabindex=\"0\"]")) o.tabIndex = -1;
  e.target.tabIndex = 0;
});
box.addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey || !e.target.dataset?.k) return;
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); playWord(e); return; }
  const all = [...spans.values()], i = all.indexOf(e.target);
  // the text runs from right to left: the left arrow is the next word
  const to = { ArrowLeft: i + 1, ArrowDown: i + 1, ArrowRight: i - 1, ArrowUp: i - 1, Home: 0, End: all.length - 1 }[e.key];
  if (to === undefined) return;
  e.preventDefault();
  const next = all[to];
  if (next) next.focus();
});
function listen(a) {
  a.addEventListener("play", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); });
  a.addEventListener("seeked", tick);
}
listen(native);
btn.addEventListener("click", () => { if (player.paused) player.play().catch(() => {}); else player.pause(); });
pos.addEventListener("input", () => { dragging = true; });
pos.addEventListener("change", () => { dragging = false; player.currentTime = +pos.value; });

async function init() {
  const recs = (await getJSON("recordings.json")).recordings.sort((a, b) => a.reciter.name_en.localeCompare(b.reciter.name_en));
  const q = new URLSearchParams(location.search);
  for (const r of recs) recSel.add(new Option(`${r.reciter.name_en} · ${r.reciter.name_ar} (${r.style}, ${r.source})`, r.id));
  recSel.value = recs.some((r) => r.id === q.get("r")) ? q.get("r") : (recs.find((r) => r.id === "badr-turki-r1") || recs[0]).id;
  const s = +(q.get("s") || 1);
  surSel.value = String(s >= 1 && s <= 114 ? s : 1);
  recSel.addEventListener("change", load);
  surSel.addEventListener("change", load);
  load();
}
// start after the page has painted, so the demo never slows the first view
if ("requestIdleCallback" in window) requestIdleCallback(init, { timeout: 1500 }); else setTimeout(init, 300);
