# quran-timings

Word-by-word and ayah timings for whole-surah Quran recitations: a tiny typed client for the
[Quran Timings Library](https://quran.software/timings/) API.

```sh
npm install quran-timings
```

(Being published to npm; until then build it from this folder: `npm install && npm run build`.)

```ts
import { createClient, syncAudio } from "quran-timings";

const qt = createClient();
const t = await qt.getSurahTimings("badr-turki-r1", 1);   // Al-Fatihah

const audio = new Audio(t.audio.url);                      // the exact file the timings fit
syncAudio(audio, t, (word, prev) => {
  // word: { ayah, word, start, end, repeat } | null
  console.log(word && `${t.surah}:${word.ayah}:${word.word}`);
});
audio.play();
```

Zero dependencies. ESM + CommonJS + TypeScript types. Browsers, Node 18+, Deno, Bun, React Native
(anything with `fetch`). The package holds no data: it fetches from
`https://quran.software/timings/v1/` (or any mirror you give it).

## Fetching

```ts
const qt = createClient({ baseUrl?, fetch?, cache? });

await qt.getIndex();                          // counts, last update
await qt.getRecordings();                     // [{ id, reciter: {name_en, name_ar}, style, surahs, ... }]
await qt.getReciters();                       // people, each with recording ids
await qt.getRecording("badr-turki-r1");       // source, licence, quality, changelog, audio files + hashes
await qt.getSurahTimings("badr-turki-r1", 2); // one surah
await qt.getAyahTimings("badr-turki-r1", 2, 255);   // one ayah with its words
await qt.getAyahTimings("badr-turki-r1", 36);       // ayah starts/ends only: { audio, ayahs: [[ayah, start, end], ...] }
await qt.getRecordingAyahs("badr-turki-r1");        // every ayah of the recording, one small file
await qt.getSurahAyahsAllRecordings(36);            // Ya-Sin's ayah timings in every recording
await qt.getSurahCoverage(18);                // which recordings have Al-Kahf
await qt.lookup({ mp3quranMoshaf: 254 });     // -> "badr-turki-r1" (or { audioUrl })
```

Errors are `TimingsError` (with `.status` 404 when something is not in the library).
Use `baseUrl: JSDELIVR_BASE_URL` for the jsDelivr mirror of the static files.

## Offline

```ts
const bundle = await qt.getBundle("badr-turki-r1");   // every surah, ~2 MB (~400 kB gzipped); store it
const offline = createOfflineClient(bundle);
await offline.getSurahTimings("badr-turki-r1", 112);
```

## Time lookups (pure functions, no network)

| | |
|---|---|
| `wordAt(t, ms, { hold?, repeats? })` | the word being recited at `ms`, or `null`. `hold: true` keeps it through the pause after it |
| `ayahAt(t, ms)` | the ayah at `ms`, or `null` (during the isti'adha/basmala) |
| `words(t, { repeats? })` | every word on the timeline, sorted; includes the reciter's repeats unless `repeats: false` |
| `span(t, { ayah, word?, toAyah? })` | `[start, end]` to seek to: an ayah, a word, or a range (hifz loops) |
| `ayah(t, n)` | one ayah's timing |
| `ayahStarts(t)` | ayah start times in ms, `[0]` is ayah 1 (from word timings or an ayahs.json) |

`ms` is milliseconds from the start of `t.audio.url`.

## Highlighting an `<audio>` element

`syncAudio(audio, t, onChange, { offsetMs?, hold?, repeats? })` calls `onChange(word, previous)` each
time the current word changes; smooth (requestAnimationFrame while playing), and it follows seeks.
Returns `stop()`. Works with any object that has `currentTime`, `paused` and `addEventListener`.

## Exports

```ts
toVTT(t, { level: "word" | "ayah", text? })   // WebVTT
toSRT(t, { level, text? })                    // SubRip
toLRC(t, { text? })                           // word-tagged lyrics, one line per ayah
toQF(t)                                       // Quran Foundation chapter_recitations shape
toTanzil(t)                                   // one ayah start (ms) per line
```

The package ships no Quran text, so cue text defaults to verse keys (`112:1:3`). For Arabic words,
load the verbatim Tanzil Uthmani file and pass it through `tanzilWords()`:

```ts
const file = await (await fetch("https://quran.software/timings/text/quran-uthmani.txt")).text();
const text = tanzilWords(file, 112)[112];                  // text[ayah][position - 1]
toVTT(t, { text: (a, w) => (w ? text[a][w - 1] : text[a].join(" ")) });
```

`tanzilWords()` numbers words the way the timings do (quran.com word positions) and handles the
four ayahs where the two texts split differently. Tanzil text: CC BY 3.0, credit tanzil.net.

## Checking the audio file

The timings fit one exact file. `verifyAudio(t, arrayBuffer)` checks a file's SHA-256 against
`t.audio.sha256`.

## Licence

Code MIT. The timings the client fetches are CC BY 4.0: credit them as in the exported `CREDIT`
constant, "Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0".
Audio belongs to its publishers and is not included.
