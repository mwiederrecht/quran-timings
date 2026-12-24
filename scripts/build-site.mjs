#!/usr/bin/env node
/**
 * Build quran.software into dist/ (no npm dependencies, so the daily sync can run it anywhere).
 *
 *   node scripts/build-site.mjs
 *
 * dist/
 *   index.html, ar/index.html          the quran.software hub (English, Arabic)
 *   timings/                           the Quran Timings Library: overview + live demo
 *   timings/api/, timings/reciters/    API reference (from API.md), catalogue (from v1/)
 *   timings/v1/                        the API: a copy of v1/ plus one bundle.json per recording
 *   timings/text/quran-uthmani.txt     Tanzil Uthmani text, verbatim
 *   _headers, _routes.json, 404.html, robots.txt, sitemap.xml
 * Pages Functions in functions/ serve the generated endpoints (ayahs, vtt, srt, lrc, qf, tanzil).
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
// the API files go to R2 (scripts/r2-sync.mjs), not into the Pages deployment
const DATA = join(ROOT, "dist-data", "v1");
const SITE = "https://quran.software";
const GH = "https://github.com/mwiederrecht/quran-timings";
const NPM = "https://www.npmjs.com/package/quran-timings";
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const json = (p) => JSON.parse(read(p));
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// code blocks and tables can scroll sideways: a Tab stop with a name lets the arrow keys scroll them
const reach = (h) => { let n = 0; return h.replace(/<pre><code>/g, () => `<pre tabindex="0" role="group" aria-label="Code example ${++n}"><code>`).replace(/<div class="tablewrap">/g, '<div class="tablewrap" tabindex="0" role="group" aria-label="Table">').replace(/<th scope="col"><\/th>/g, "<td></td>"); };
const write = (p, s) => { const f = join(DIST, p); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, reach(s)); };
const fmt = (n) => n.toLocaleString("en-US");

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
rmSync(join(ROOT, "dist-data"), { recursive: true, force: true });

// ------------------------------------------------------------------ static files and data
cpSync(join(ROOT, "site", "fonts"), join(DIST, "fonts"), { recursive: true });
cpSync(join(ROOT, "site", "style.css"), join(DIST, "style.css"));
cpSync(join(ROOT, "site", "timings"), join(DIST, "timings"), { recursive: true });
cpSync(join(ROOT, "v1"), DATA, { recursive: true });
const index = json("v1/index.json");
const recs = json("v1/recordings.json").recordings;
const reciters = json("v1/reciters.json").reciters;
const full = {};
for (const r of recs) {
  const rec = json(`v1/recordings/${r.id}.json`);
  full[r.id] = rec;
  const surahs = {}, jumps = {};
  for (const s of rec.surahs) {
    surahs[s.surah] = json(`v1/recordings/${r.id}/surahs/${s.surah}.json`);
    if (s.jump === "table") jumps[s.surah] = json(`v1/recordings/${r.id}/surahs/${s.surah}/jump.json`);
  }
  writeFileSync(join(DATA, "recordings", r.id, "bundle.json"), JSON.stringify({ recording: rec, surahs, ...(Object.keys(jumps).length ? { jumps } : {}) }));
}
const C = index.counts;
// the demo reads parts of the publishers' files (createPlayer)
const audioHosts = [...new Set(Object.values(full).flatMap((r) => r.surahs.map((s) => new URL(s.audio.url).origin)))].join(" ");

// ------------------------------------------------------------------ tiny markdown -> html
function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, (_, c) => `<code>${c}</code>`)
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(|])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
}
function md(src) {
  const out = [];
  const lines = src.replace(/\r/g, "").split("\n");
  let i = 0;
  const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  while (i < lines.length) {
    const l = lines[i];
    if (l.startsWith("```")) {
      const buf = [];
      i++;
      while (i < lines.length && !lines[i].startsWith("```")) buf.push(lines[i++]);
      i++;
      out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
    } else if (/^#{1,3} /.test(l)) {
      const n = l.match(/^#+/)[0].length, t = l.slice(n + 1);
      out.push(`<h${n} id="${slug(t)}">${inline(t)}</h${n}>`);
      i++;
    } else if (l.startsWith("|")) {
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|")) rows.push(lines[i++]);
      const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(rows[0]);
      out.push(`<div class="tablewrap"><table><thead><tr>${head.map((h) => `<th scope="col">${inline(h)}</th>`).join("")}</tr></thead><tbody>` +
        rows.slice(2).map((r) => `<tr>${cells(r).map((c) => `<td>${inline(c)}</td>`).join("")}</tr>`).join("") + "</tbody></table></div>");
    } else if (/^\s*- /.test(l)) {
      const items = [];
      while (i < lines.length && (/^\s*- /.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\s*- /.test(lines[i])) items.push(lines[i].replace(/^\s*- /, "")); else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      out.push(`<ul>${items.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`);
    } else if (/^\d+\. /.test(l)) {
      const items = [];
      while (i < lines.length && (/^\d+\. /.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        if (/^\d+\. /.test(lines[i])) items.push(lines[i].replace(/^\d+\. /, "")); else items[items.length - 1] += " " + lines[i].trim();
        i++;
      }
      out.push(`<ol>${items.map((x) => `<li>${inline(x)}</li>`).join("")}</ol>`);
    } else if (!l.trim()) {
      i++;
    } else {
      const buf = [];
      while (i < lines.length && lines[i].trim() && !/^(#|\||```|\s*- |\d+\. )/.test(lines[i])) buf.push(lines[i++]);
      out.push(`<p>${inline(buf.join(" "))}</p>`);
    }
  }
  return out.join("\n");
}

// ------------------------------------------------------------------ page shell
function page({ path, title, description, body, lang = "en", nav = "", alt = null, head = "" }) {
  const rtl = lang === "ar";
  const navs = lang === "ar"
    ? [["/ar/", "الرئيسية"], ["/timings/", "مكتبة التوقيتات"], ["/", "English"]]
    : [["/", "Home"], ["/timings/", "Timings"], ["/timings/api/", "API"], ["/timings/reciters/", "Reciters"], ["/ar/", "العربية"]];
  return `<!doctype html>
<html lang="${lang}"${rtl ? ' dir="rtl"' : ""}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${SITE}${path}">
${alt ? `<link rel="alternate" hreflang="${alt.lang}" href="${SITE}${alt.path}"><link rel="alternate" hreflang="${lang}" href="${SITE}${path}">` : ""}
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${SITE}${path}">
<meta property="og:type" content="website">
<meta name="theme-color" content="#0f5c4a">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/style.css">
${head}
</head>
<body>
<a class="skip" href="#main">${rtl ? "تخطَّ إلى المحتوى" : "Skip to content"}</a>
<header class="top"><div class="wrap">
<a class="brand" href="${rtl ? "/ar/" : "/"}">quran<span>.software</span></a>
<nav class="main" aria-label="${rtl ? "القائمة" : "Main"}">${navs.map(([h, t]) => `<a href="${h}"${h === nav ? ' aria-current="page"' : ""}${t === "العربية" ? ' lang="ar"' : t === "English" ? ' lang="en"' : ""}>${t}</a>`).join("")}</nav>
</div></header>
<main id="main"><div class="wrap">
${body}
</div></main>
<footer><div class="wrap">
${rtl
    ? `<p>أدوات وبيانات مفتوحة لبرامج القرآن الكريم، من إعداد <a href="https://www.melissawiederrecht.com">ميليسا فيدرخت</a>. الشيفرة برخصة MIT، والبيانات برخصة CC BY 4.0. التلاوات ملك ناشريها ولا نعيد استضافتها.</p>
<p><a href="https://github.com/mwiederrecht">GitHub</a> · <a href="/timings/#licence">الرخصة والمصادر</a> · لا نستخدم ملفات تعريف الارتباط ولا أدوات تتبّع.</p>`
    : `<p>Open tools and data for Quran software, by <a href="https://www.melissawiederrecht.com">Melissa Wiederrecht</a>. Code MIT, data CC BY 4.0. Recordings belong to their publishers and are not part of the data.</p>
<p><a href="https://github.com/mwiederrecht">GitHub</a> · <a href="/timings/#licence">Licence and credits</a> · <a href="/timings/#privacy">Privacy</a>: no cookies, no analytics, no trackers.</p>`}
</div></footer>
</body>
</html>
`;
}

// ------------------------------------------------------------------ hub (en, ar)
const statsLine = `${fmt(C.recordings)} recordings by ${fmt(C.reciters)} reciters, ${fmt(C.words_timed)} timed words`;
write("index.html", page({
  path: "/", nav: "/", alt: { lang: "ar", path: "/ar/" },
  title: "quran.software: open tools and data for Quran apps",
  description: "Free, open-source libraries and datasets for people who build Quran and Islamic-art software: word-by-word recitation timings, a tajweed rules engine, and more.",
  body: `
<h1>Open tools and data for Quran apps</h1>
<p class="lede">Free, open-source libraries and datasets for people who build Quran and Islamic-art software. Each one is documented, tested and published under an open licence, so you can build on it today.</p>
<p class="ar" lang="ar" dir="rtl">أدوات وبيانات مفتوحة المصدر لمن يبني برامج القرآن الكريم والفن الإسلامي. <a href="/ar/">اقرأ بالعربية</a></p>

<h2>Libraries and data</h2>
<div class="cards">
<section class="card" aria-labelledby="c-timings">
<h3 id="c-timings">Quran Timings Library <span class="tag">new</span></h3>
<p>Word-by-word and ayah timings for whole-surah recitations: ${statsLine}. A free static JSON API, an npm client, and subtitles (VTT, SRT, LRC) for video makers. Every timing is tied to the publisher's exact audio file.</p>
<div class="links"><a href="/timings/">Docs and live demo</a><a href="/timings/api/">API</a><a href="https://www.npmjs.com/package/quran-timings">npm</a><a href="${GH}">GitHub</a></div>
</section>
<section class="card" aria-labelledby="c-ghunna">
<h3 id="c-ghunna">ghunna</h3>
<p>The tajweed library. Vocalized Uthmani text in, every tajweed rule out, each derived from the letters and cited to the line in Tuhfat al-Atfal and al-Muqaddimah al-Jazariyyah. Models stopping (waqf). TypeScript, zero dependencies.</p>
<div class="links"><a href="https://ghunna.com">ghunna.com</a><a href="https://www.npmjs.com/package/ghunna">npm</a><a href="https://github.com/mwiederrecht/ghunna">GitHub</a></div>
</section>
</div>

<h2>Built with these</h2>
<div class="cards">
<section class="card" aria-labelledby="c-mushaf">
<h3 id="c-mushaf">Mushaf Tajweed</h3>
<p>A colour-coded tajweed mushaf in the browser, with reciters that highlight word by word. Uses ghunna for the rules and the Timings Library for the highlighting.</p>
<div class="links"><a href="https://mushaftajweed.com">mushaftajweed.com</a></div>
</section>
</div>

<h2>Also by <a href="https://www.melissawiederrecht.com">Melissa Wiederrecht</a></h2>
<div class="cards">
<section class="card" aria-labelledby="c-qurtuba">
<h3 id="c-qurtuba">Qurtuba</h3>
<p>An index of Islamic geometric patterns, each one drawn by code from its construction, with the places where it is found.</p>
<div class="links"><a href="https://qurtuba.art">qurtuba.art</a></div>
</section>
</div>

<h2>Coming next</h2>
<div class="cards">
<section class="card" aria-labelledby="c-patterns">
<h3 id="c-patterns">Qurtuba pattern library <span class="tag plan">planned</span></h3>
<p>The geometry behind qurtuba.art as a code library: construct, tile and export Islamic geometric patterns (SVG) from their rules.</p>
</section>
<section class="card" aria-labelledby="c-census">
<h3 id="c-census">Islamic pattern census <span class="tag plan">planned</span></h3>
<p>Every known historic geometric pattern, with the building it is found in and its sources, as open data.</p>
</section>
</div>

<h2>Use them freely</h2>
<p>Code is MIT. Data is CC BY 4.0: use it in free or paid apps, and credit it. If you use any of these, a link back to quran.software from your site or app is the kindest thanks: it helps the next developer find them. Recordings and Quran text belong to their publishers; we link to them and say whose they are. Questions, bugs and requests: open an issue on GitHub.</p>
`,
}));

write("ar/index.html", page({
  path: "/ar/", lang: "ar", nav: "/ar/", alt: { lang: "en", path: "/" },
  title: "quran.software: أدوات وبيانات مفتوحة لبرامج القرآن الكريم",
  description: "مكتبات وبيانات مجانية مفتوحة المصدر لمن يبني برامج القرآن الكريم والفن الإسلامي: توقيتات التلاوة كلمة بكلمة، ومحرك لأحكام التجويد، وغيرها.",
  body: `
<h1>أدوات وبيانات مفتوحة لبرامج القرآن الكريم</h1>
<p class="lede">مكتبات وبيانات مجانية مفتوحة المصدر لمن يبني برامج القرآن الكريم والفن الإسلامي. كل منها موثَّق ومختبَر ومنشور برخصة مفتوحة.</p>

<h2>المكتبات والبيانات</h2>
<div class="cards">
<section class="card" aria-labelledby="a-timings">
<h3 id="a-timings">مكتبة توقيتات التلاوة <span class="tag">جديد</span></h3>
<p>توقيت كل كلمة وكل آية في تلاوات السور كاملة: ${fmt(C.recordings)} تسجيلًا لـ${fmt(C.reciters)} قارئًا، و${fmt(C.words_timed)} كلمة موقَّتة. واجهة برمجية مجانية بملفات JSON، وحزمة npm، وملفات ترجمة (VTT وSRT وLRC) لصانعي المقاطع. كل توقيت مربوط بملف الصوت الأصلي عند ناشره.</p>
<div class="links"><a href="/timings/" lang="en">Docs</a><a href="/timings/#demo">جرّبها الآن</a><a href="https://www.npmjs.com/package/quran-timings">npm</a><a href="${GH}">GitHub</a></div>
</section>
<section class="card" aria-labelledby="a-ghunna">
<h3 id="a-ghunna">غُنّة (ghunna)</h3>
<p>مكتبة التجويد: تُدخل النص العثماني المشكول فتُخرج كل أحكام التجويد، مستنبطةً من الحروف والحركات، مع الإحالة إلى البيت في تحفة الأطفال والمقدمة الجزرية. وتراعي الوقف والابتداء.</p>
<div class="links"><a href="https://ghunna.com">ghunna.com</a><a href="https://www.npmjs.com/package/ghunna">npm</a><a href="https://github.com/mwiederrecht/ghunna">GitHub</a></div>
</section>
</div>

<h2>مبنيّ بها</h2>
<div class="cards">
<section class="card" aria-labelledby="a-mushaf">
<h3 id="a-mushaf">مصحف التجويد</h3>
<p>مصحف تجويد ملوَّن في المتصفح، مع قرّاء تُضاء كلماتهم كلمةً كلمة أثناء التلاوة.</p>
<div class="links"><a href="https://mushaftajweed.com">mushaftajweed.com</a></div>
</section>
</div>

<h2>أيضًا من <a href="https://www.melissawiederrecht.com" lang="en">Melissa Wiederrecht</a></h2>
<div class="cards">
<section class="card" aria-labelledby="a-qurtuba">
<h3 id="a-qurtuba">قرطبة</h3>
<p>فهرس للزخارف الهندسية الإسلامية، يُرسم كل نمط منها بالشيفرة من طريقة إنشائه، مع الأماكن التي يوجد فيها.</p>
<div class="links"><a href="https://qurtuba.art">qurtuba.art</a></div>
</section>
</div>

<h2>قريبًا</h2>
<div class="cards">
<section class="card"><h3>مكتبة أنماط قرطبة <span class="tag plan">قيد الإعداد</span></h3><p>هندسة قرطبة مكتبةً برمجية: إنشاء الزخارف الهندسية الإسلامية وتكرارها وتصديرها (SVG) من قواعدها.</p></section>
<section class="card"><h3>إحصاء الزخارف الإسلامية <span class="tag plan">قيد الإعداد</span></h3><p>كل زخرفة هندسية تاريخية معروفة، مع المبنى الذي توجد فيه ومصادرها، بيانات مفتوحة.</p></section>
</div>

<h2>استخدمها بحرية</h2>
<p>الشيفرة برخصة MIT، والبيانات برخصة CC BY 4.0: استخدمها في التطبيقات المجانية والمدفوعة مع ذكر المصدر. وإن استخدمت شيئًا منها فنرجو أن تضع رابطًا إلى quran.software في موقعك أو تطبيقك، فبه يجدها غيرك من المطوّرين. التلاوات ونص القرآن ملك ناشريها؛ نربط إليها ونذكر أصحابها.</p>
`,
}));

// ------------------------------------------------------------------ timings overview + demo
const SURAHS = ["Al-Fatihah","Al-Baqarah","Al-Imran","An-Nisa","Al-Ma'idah","Al-An'am","Al-A'raf","Al-Anfal","At-Tawbah","Yunus","Hud","Yusuf","Ar-Ra'd","Ibrahim","Al-Hijr","An-Nahl","Al-Isra","Al-Kahf","Maryam","Ta-Ha","Al-Anbiya","Al-Hajj","Al-Mu'minun","An-Nur","Al-Furqan","Ash-Shu'ara","An-Naml","Al-Qasas","Al-'Ankabut","Ar-Rum","Luqman","As-Sajdah","Al-Ahzab","Saba","Fatir","Ya-Sin","As-Saffat","Sad","Az-Zumar","Ghafir","Fussilat","Ash-Shura","Az-Zukhruf","Ad-Dukhan","Al-Jathiyah","Al-Ahqaf","Muhammad","Al-Fath","Al-Hujurat","Qaf","Adh-Dhariyat","At-Tur","An-Najm","Al-Qamar","Ar-Rahman","Al-Waqi'ah","Al-Hadid","Al-Mujadilah","Al-Hashr","Al-Mumtahanah","As-Saff","Al-Jumu'ah","Al-Munafiqun","At-Taghabun","At-Talaq","At-Tahrim","Al-Mulk","Al-Qalam","Al-Haqqah","Al-Ma'arij","Nuh","Al-Jinn","Al-Muzzammil","Al-Muddaththir","Al-Qiyamah","Al-Insan","Al-Mursalat","An-Naba","An-Nazi'at","'Abasa","At-Takwir","Al-Infitar","Al-Mutaffifin","Al-Inshiqaq","Al-Buruj","At-Tariq","Al-A'la","Al-Ghashiyah","Al-Fajr","Al-Balad","Ash-Shams","Al-Layl","Ad-Duha","Ash-Sharh","At-Tin","Al-'Alaq","Al-Qadr","Al-Bayyinah","Az-Zalzalah","Al-'Adiyat","Al-Qari'ah","At-Takathur","Al-'Asr","Al-Humazah","Al-Fil","Quraysh","Al-Ma'un","Al-Kawthar","Al-Kafirun","An-Nasr","Al-Masad","Al-Ikhlas","Al-Falaq","An-Nas"];
const surahOptions = SURAHS.map((n, i) => `<option value="${i + 1}"${i === 0 ? " selected" : ""}>${i + 1}. ${n}</option>`).join("");
const sources = [...new Set(recs.map((r) => r.source))];

write("timings/index.html", page({
  path: "/timings/", nav: "/timings/",
  title: "Quran Timings Library: word-by-word timings for Quran recitations",
  description: `Free word-by-word and ayah timings for ${C.recordings} whole-surah Quran recordings by ${C.reciters} reciters. Static JSON API, npm client, WebVTT/SRT/LRC subtitles. CC BY 4.0.`,
  head: `<link rel="preload" href="/fonts/amiri-quran.woff2" as="font" type="font/woff2" crossorigin><script type="module" src="/timings/demo.js"></script>`,
  body: `
<h1>Quran Timings Library</h1>
<p class="lede">When does each word start? Word-by-word and ayah timings for whole-surah Quran recitations, free to use in any app, site, video or study.</p>
<p class="ar" lang="ar" dir="rtl">مكتبة توقيتات التلاوة: متى تبدأ كل كلمة؟ توقيت كل كلمة وكل آية في تلاوات السور كاملة، مجانًا لأي تطبيق أو موقع أو مقطع أو بحث.</p>
<ul class="stats">
<li><b>${fmt(C.recordings)}</b><span>recordings</span></li>
<li><b>${fmt(C.reciters)}</b><span>reciters</span></li>
<li><b>${fmt(C.surah_files)}</b><span>surah files</span></li>
<li><b>${fmt(C.words_timed)}</b><span>timed words</span></li>
<li><b>${fmt(Math.round(C.audio_hours))}</b><span>hours of recitation</span></li>
</ul>
<p class="row"><a class="btn" href="#start">Start in 2 minutes</a><a class="btn ghost" href="/timings/api/">API reference</a><a class="btn ghost" href="/timings/reciters/">Reciters</a></p>
<p class="small muted">Updated ${esc(index.updated)}. New reciters are added as they pass the quality checks.</p>

<h2 id="demo">Live demo</h2>
<div class="demo">
<div class="controls">
<div><label for="d-rec">Recording</label><select id="d-rec"><option>Loading…</option></select></div>
<div><label for="d-surah">Surah</label><select id="d-surah">${surahOptions}</select></div>
</div>
<audio id="d-audio" controls preload="none"></audio>
<div id="d-bar" class="bar" hidden><button id="d-play" type="button">Play</button><input id="d-pos" type="range" min="0" step="1" value="0" aria-label="Position in the surah"><span id="d-clock" aria-hidden="true"></span></div>
<div id="d-text" class="text quran" lang="ar" dir="rtl" role="group" aria-label="نص السورة" aria-describedby="d-keys"></div>
<p id="d-now" class="now"></p>
<p id="d-say" class="vh" role="status"></p>
<p id="d-dl" class="small"></p>
<p class="small muted">The audio streams from the publisher (${sources.map(esc).join(", ")}) only when you press play. Quran text: <a href="https://tanzil.net">Tanzil</a> Uthmani. Click any word to jump to it. <span id="d-keys">With the keyboard: Tab to the text, the arrow keys move from word to word, Enter plays from there.</span></p>
</div>

<h2 id="start">Start in 2 minutes</h2>
<h3>Any language: fetch one file</h3>
<pre><code>GET https://quran.software/timings/v1/recordings/badr-turki-r1/surahs/1.json</code></pre>
<p>You get the publisher's audio URL (with size and SHA-256) and, for each ayah, <code>[word, start_ms, end_ms]</code> for every word. Only need where each ayah starts? Use <code>…/surahs/1/ayahs.json</code> (<code>[[ayah, start, end], ...]</code>) or <a href="/timings/v1/recordings/badr-turki-r1/ayahs.json"><code>recordings/{id}/ayahs.json</code></a> for the whole recording. Play that exact audio URL and highlight word <code>w</code> of ayah <code>a</code> while <code>start &lt;= t &lt; end</code>. The full list of recordings is <a href="/timings/v1/recordings.json"><code>recordings.json</code></a>.</p>
<h3>JavaScript / TypeScript</h3>
<pre><code>npm install quran-timings</code></pre>
<p class="small muted">On npm: <a href="https://www.npmjs.com/package/quran-timings">quran-timings</a>. Source in <a href="${GH}/tree/main/client">client/</a>.</p>
<pre><code>import { createClient, syncAudio } from "quran-timings";

const qt = createClient();
const t = await qt.getSurahTimings("badr-turki-r1", 1);

const audio = new Audio(t.audio.url);      // the exact file the timings fit
syncAudio(audio, t, (word, prev) =&gt; {
  prev &amp;&amp; document.getElementById(\`w-\${prev.ayah}-\${prev.word}\`)?.classList.remove("on");
  word &amp;&amp; document.getElementById(\`w-\${word.ayah}-\${word.word}\`)?.classList.add("on");
});
audio.play();</code></pre>
<h3>Start on the exact ayah</h3>
<p>Some publishers' files change bitrate on the way, and a browser told to start in the middle of one lands seconds away while its clock says it is right. Each surah here says whether its file is one of them (<code>jump</code>), and those come with a table of exact places to start. The package's player uses it for you:</p>
<pre><code>import { createPlayer } from "quran-timings";

const player = createPlayer();             // used like an &lt;audio&gt; element
player.open(t, await qt.getJumpTable("badr-turki-r1", 1));
syncAudio(player, t, (word, prev) =&gt; { /* as above */ });
button.onclick = () =&gt; { player.jumpTo({ ayah: 5 }); player.play(); };</code></pre>
<p>Not in JavaScript? <a href="/timings/api/#starting-in-the-middle-of-a-file">Four steps in the API reference</a>.</p>
<p>Also in the package: <code>wordAt(t, ms)</code>, <code>ayahAt(t, ms)</code>, <code>span(t, {ayah})</code> for repeat-this-ayah loops, <code>toVTT</code> / <code>toSRT</code> / <code>toLRC</code>, <code>verifyAudio()</code>, <code>lookup()</code> by mp3quran.net moshaf id or audio URL, and offline bundles. Typed, ESM and CommonJS, no dependencies. Works in browsers, Node 18+, Deno, Bun and React Native.</p>
<h3>Swift, Kotlin, Dart, Python</h3>
<p>There is nothing to install: it is plain JSON over HTTPS with open CORS. Fetch the surah file, decode <code>ayahs[].words</code> as arrays of three integers, and binary-search the start times against your player's position. To ship it inside an app, download <code>recordings/{id}/bundle.json</code> (one recording, every surah) or a zip from the <a href="${GH}/releases/latest">releases page</a>.</p>
<h3>Video, reels and subtitles</h3>
<p>Every surah has ready-made subtitle files with the Arabic words, at <code>export/{id}/{n}/…</code>: <code>words.vtt</code> (one cue per word, for karaoke-style captions), <code>ayahs.srt</code> (one per ayah), <code>lyrics.lrc</code> (word-tagged lyrics). Pick a recording and surah in the demo above and use the download links, or see the <a href="/timings/api/">API</a>. Use the publisher's own audio file: another copy may be cut differently.</p>
<h3>Already using quran.com's timings?</h3>
<p><code>export/{id}/{n}/qf.json</code> returns the same <code>audio_file.verse_timings[].segments</code> shape as the Quran Foundation API, and the word numbering is the same, so your player code reads it unchanged.</p>

<h2 id="quality">How the timings are made</h2>
<p><strong>These are our own timings, machine-aligned, not hand-marked.</strong> Each recording is aligned automatically by our own aligner, which uses the open wav2vec2 Arabic speech model <code>jonatasgrosman/wav2vec2-large-xlsr-53-arabic</code> (Apache-2.0). It finds the isti'adha and basmala, follows the reciter when he goes back over words, and puts ayah boundaries in the pauses.</p>
<p>Every recording passes an automatic quality gate before it is published (unexplained speech, missing audio, poor fit, ayah ends in pauses); recordings that fail are not published. Surahs the checks want a person to listen to carry <code>flags</code>. No recording has yet been checked by a person listening end to end. If you hear a word lit at the wrong time, please <a href="${GH}/issues">open an issue</a> with the recording, surah and ayah.</p>

<h2 id="licence">Licence, credits and how to cite</h2>
<p><strong>Timings: <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</strong> Use them in free or paid apps, change them, redistribute them; credit "Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0" (in your app's credits, or a video's description). If you have a website, we'd be grateful for a link to <a href="https://quran.software">quran.software</a>: it's how other developers find these tools. Code (npm client, scripts): MIT.</p>
<p><strong>Audio is not ours and is not included.</strong> Each recording belongs to its reciter and publisher. Every surah file gives the address of the exact audio it was timed on: the publisher's own file, or, for a recording marked mushaftajweed.com, our own unchanged copy (${sources.map(esc).join(", ")}). When you play or download audio, the publisher's terms apply. Reciters' names are shown to say whose recitation it is, not to suggest that they endorse this library.</p>
<p><strong>Quran text</strong> in the demo and subtitles: <a href="https://tanzil.net">Tanzil Project</a> Uthmani text, CC BY 3.0, used verbatim (<a href="/timings/text/quran-uthmani.txt">file with its notice</a>). Word numbering: Quran Foundation (quran.com) word positions. Fonts: Amiri Quran and Cairo (SIL Open Font License), served from this site.</p>
<p>Cite as:</p>
<pre><code>Wiederrecht, M. (2026). Quran Timings Library: word-level timings for
whole-surah Quran recitations (v1) [Data set]. https://quran.software/timings</code></pre>
<p>Thanks to the publishers whose recordings make this possible: <a href="https://mp3quran.net">mp3quran.net</a> and the reciters.</p>

<h2 id="privacy">Privacy</h2>
<p>This site sets no cookies and runs no analytics, trackers or third-party scripts; fonts are served from this site. The API keeps no logs of its own beyond Cloudflare's standard request handling. The demo's audio comes from the publisher's server, which sees your request only when you press play.</p>
`,
}));

// ------------------------------------------------------------------ API page
write("timings/api/index.html", page({
  path: "/timings/api/", nav: "/timings/api/",
  title: "API: Quran Timings Library",
  description: "Endpoints, data format and word numbering of the Quran Timings Library API: static JSON, no key, open CORS, WebVTT/SRT/LRC exports.",
  body: md(read("API.md")).replace(/<h1[^>]*>API<\/h1>/, "<h1>API reference</h1>"),
}));

// ------------------------------------------------------------------ catalogue
const rows = recs.slice().sort((a, b) => a.reciter.name_en.localeCompare(b.reciter.name_en)).map((r) => {
  const R = full[r.id];
  const q = R.quality;
  return `<tr id="${esc(r.id)}">
<td><strong>${esc(r.reciter.name_en)}</strong><br><span class="ar" lang="ar">${esc(r.reciter.name_ar)}</span></td>
<td><code>${esc(r.id)}</code><br><span class="small muted">${esc(R.riwayah.name_en)}, ${esc(r.style)}</span></td>
<td><a href="${esc(R.source.site)}">${esc(R.source.name)}</a>${R.source.mp3quran ? `<br><span class="small muted">moshaf ${R.source.mp3quran.moshaf_id ?? "?"}</span>` : ""}</td>
<td>${r.surahs}${r.complete ? "" : ' <span class="small muted">(partial)</span>'}${R.coverage.note ? `<br><span class="small">${esc(R.coverage.note)}</span>` : ""}</td>
<td>${r.surahs_flagged}<br><span class="small muted">${Math.round(q.boundaries_in_pause * 100)}% ayah ends in a pause</span></td>
<td>${esc(r.version)}<br><span class="small muted">${esc(r.updated)}</span></td>
<td><a href="/timings/v1/recordings/${esc(r.id)}.json">metadata</a><br><a href="/timings/v1/recordings/${esc(r.id)}/bundle.json">all surahs</a><br><a href="/timings/?r=${esc(r.id)}&amp;s=1#demo">listen</a></td>
</tr>`;
}).join("\n");
write("timings/reciters/index.html", page({
  path: "/timings/reciters/", nav: "/timings/reciters/",
  title: "Reciters and recordings: Quran Timings Library",
  description: `The ${C.recordings} recordings in the Quran Timings Library, with source, coverage, quality checks and download links.`,
  body: `
<h1>Reciters and recordings</h1>
<p class="lede">${fmt(C.recordings)} recordings by ${fmt(C.reciters)} reciters, all Hafs 'an 'Asim. Updated ${esc(index.updated)}.</p>
<p>"Flagged" counts the surahs the automatic checks want a person to listen to (most often a few seconds of speech that is not in the text, such as a reciter's comment, or a stretch the aligner fitted loosely). Every recording here passed the quality gate. Bulk downloads (JSON and CSV per recording) are on the <a href="${GH}/releases/latest">releases page</a>.</p>
<div class="tablewrap"><table>
<thead><tr><th scope="col">Reciter</th><th scope="col">Recording</th><th scope="col">Audio from</th><th scope="col">Surahs</th><th scope="col">Flagged</th><th scope="col">Version</th><th scope="col">Data</th></tr></thead>
<tbody>
${rows}
</tbody></table></div>
<p class="small muted">Names in English follow common spellings; the publisher's own spelling is in each recording's metadata (<code>source.name_as_published</code>).</p>
`,
}));

// ------------------------------------------------------------------ 404, favicon, robots, sitemap, headers, routes
write("404.html", page({ path: "/404", title: "Not found: quran.software", description: "Page not found.", body: `<h1>Not found</h1><p>That page or file is not here. Try the <a href="/timings/">Timings Library</a> or the <a href="/">home page</a>.</p>` }));
write("favicon.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#0f5c4a"/><path d="M16 6l2.6 6.3L25 13l-4.9 4.3L21.6 24 16 20.6 10.4 24l1.5-6.7L7 13l6.4-.7z" fill="#fff"/></svg>`);
write("robots.txt", `User-agent: *\nAllow: /\nDisallow: /timings/v1/\nSitemap: ${SITE}/sitemap.xml\n`);
write("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${["/", "/ar/", "/timings/", "/timings/api/", "/timings/reciters/"].map((p) => `<url><loc>${SITE}${p}</loc><lastmod>${index.updated}</lastmod></url>`).join("\n")}\n</urlset>\n`);
write("_headers", `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; media-src https: blob:; connect-src 'self' ${audioHosts}; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
  Strict-Transport-Security: max-age=31536000; includeSubDomains

/timings/text/*
  Access-Control-Allow-Origin: *
  Cache-Control: public, max-age=86400

/fonts/*
  Cache-Control: public, max-age=31536000, immutable
`);
write("_routes.json", JSON.stringify({ version: 1, include: ["/timings/v1/*"], exclude: [] }, null, 1));

const count = (d) => readdirSync(d, { withFileTypes: true }).reduce((a, e) => a + (e.isDirectory() ? count(join(d, e.name)) : 1), 0);
const n = count(DIST);
console.log(`dist: ${n} files${n > 19000 ? "  WARNING: Cloudflare Pages allows 20,000 files per deploy" : ""}`);
if (n > 20000) process.exit(1);
