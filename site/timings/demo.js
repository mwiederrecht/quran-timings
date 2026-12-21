// Live demo: pick a recording and a surah, press play, words light up.
// Plain JS, no dependencies; the same lookups the npm package does.
const API = "/timings/v1/";
const $ = (s) => document.querySelector(s);
const recSel = $("#d-rec"), surSel = $("#d-surah"), audio = $("#d-audio"), box = $("#d-text"), now = $("#d-now"), dl = $("#d-dl");
let T = null, list = [], spans = new Map(), cur = null, textP = null, raf = 0;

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
    if (el) { el.classList.add("on"); if (!audio.paused) el.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
    now.textContent = `${T.surah}:${k}  ·  ${(x.s / 1000).toFixed(2)} s → ${(x.e / 1000).toFixed(2)} s`;
  }
}
const tick = () => { if (T) show(at(audio.currentTime * 1000)); if (!audio.paused) raf = requestAnimationFrame(tick); };

async function load() {
  const id = recSel.value, n = +surSel.value;
  box.setAttribute("aria-busy", "true");
  box.textContent = "Loading…";
  try {
    const [t, text] = await Promise.all([getJSON(`recordings/${id}/surahs/${n}.json`), loadText()]);
    T = t; list = flatten(t); spans = new Map(); cur = null;
    audio.preload = "none";
    audio.src = t.audio.url; // the publisher's own file; nothing is fetched until you press play
    const frag = document.createDocumentFragment();
    for (const a of t.ayahs) {
      const words = text[n][a.ayah] || [];
      words.forEach((wt, i) => {
        const s = document.createElement("span");
        s.className = "w"; s.textContent = wt; s.dataset.k = `${a.ayah}:${i + 1}`;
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
    history.replaceState(null, "", `?r=${id}&s=${n}#demo`);
  } catch (e) {
    box.textContent = "This surah is not in this recording. Pick another.";
    T = null;
  }
  box.removeAttribute("aria-busy");
}

box.addEventListener("click", (e) => {
  const k = e.target.dataset?.k;
  if (!k || !T) return;
  const [a, w] = k.split(":").map(Number);
  const seg = T.ayahs.find((v) => v.ayah === a)?.words.find((x) => x[0] === w);
  if (seg) { audio.currentTime = seg[1] / 1000; audio.play(); }
});
audio.addEventListener("play", () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); });
audio.addEventListener("seeked", tick);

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
