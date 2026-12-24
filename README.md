# Quran Timings Library

**When does each word start?** Word-by-word and ayah timings for whole-surah Quran
recitations, free to use in any app, site, video or study.

Docs and live demo: **[quran.software/timings](https://quran.software/timings/)** ·
API: `https://quran.software/timings/v1/` · npm: [`quran-timings`](https://www.npmjs.com/package/quran-timings) ·
Licence: timings CC BY 4.0, code MIT

- **Over 20 recordings by over 20 reciters** (Hafs 'an 'Asim, murattal), more added as they pass the quality checks.
  See [`v1/recordings.json`](v1/recordings.json) for the current list.
- **Every word, every ayah**, as `[word, start_ms, end_ms]`, plus the isti'adha and basmala, and the places
  where the reciter goes back over words.
- **Tied to the exact audio file**: each surah names the audio file with its size and SHA-256.
  The audio is not in this repository; you play it from the address given.
- **Jumps that land on the ayah**: some publishers' files make a browser start seconds away from where you asked.
  Each surah says whether its file is one of them, and those come with a table of exact places to start.
- **A free static API**, no key, open CORS; **WebVTT / SRT / LRC subtitles** with the Arabic words;
  the **Quran Foundation `chapter_recitations` shape** for code that already reads quran.com timings.
- **Word numbering = quran.com's** (QF word positions), so it joins onto word-by-word translations and morphology.

## Use it in 2 minutes

Any language: fetch one file.

```
GET https://quran.software/timings/v1/recordings/badr-turki-r1/surahs/1.json
```

```json
{
  "recording": "badr-turki-r1",
  "surah": 1,
  "audio": { "url": "https://cdn.mp3quran.net/audio/badr-turki/r1/001.mp3", "bytes": …, "sha256": "…", "duration_ms": … },
  "preamble": [],                       // isti'adha / basmala before ayah 1, when present
  "ayahs": [{ "ayah": 1, "start": …, "end": …, "words": [[1, …, …], [2, …, …], [3, …, …], [4, …, …]] }, …],
  "repeats": [],
  "flags": []
}
```

Play `audio.url` (that exact file) and light word `w` of ayah `a` while `start <= currentTime_ms < end`.
All times are integer milliseconds from the start of the file.

JavaScript / TypeScript:

```sh
npm install quran-timings
```

On npm: [quran-timings](https://www.npmjs.com/package/quran-timings). Source in [`client/`](client/).

```ts
import { createClient, syncAudio, wordAt, toVTT } from "quran-timings";

const qt = createClient();                                  // https://quran.software/timings/v1/
const recordings = await qt.getRecordings();                // who is in the library
const t = await qt.getSurahTimings("badr-turki-r1", 36);    // Ya-Sin

const audio = new Audio(t.audio.url);
const stop = syncAudio(audio, t, (word, prev) => {
  // word = { ayah, word, start, end, repeat } or null between ayahs
  if (prev) document.getElementById(`w-${prev.ayah}-${prev.word}`)?.classList.remove("on");
  if (word) document.getElementById(`w-${word.ayah}-${word.word}`)?.classList.add("on");
});
audio.play();

wordAt(t, 61_500);                    // the word at 1:01.5
toVTT(t, { level: "ayah" });          // WebVTT, one cue per ayah
```

Starting in the middle (an ayah list, "repeat this ayah", tap a word)? Use the package's player instead of `new Audio()`:

```ts
import { createPlayer } from "quran-timings";

const player = createPlayer();                              // plays like an <audio> element
player.open(t, await qt.getJumpTable("badr-turki-r1", 36)); // the table is null when the file does not need one
syncAudio(player, t, (word, prev) => { /* as above */ });
button.onclick = () => { player.jumpTo({ ayah: 58 }); player.play(); };
```

The client is typed, ESM + CommonJS, zero dependencies, and works in browsers, Node 18+, Deno, Bun and
React Native. Full reference: [client/README.md](client/README.md).

Swift, Kotlin, Dart, Python: there is nothing to install. Decode `ayahs[].words` as arrays of three
integers and binary-search the start times against your player's position. To start in the middle of a surah, look at its
`jump` first: [API.md](API.md#starting-in-the-middle-of-a-file) explains it in four steps. For offline apps, ship
`recordings/{id}/bundle.json` (all surahs of one recording) or a zip from the
[releases page](https://github.com/mwiederrecht/quran-timings/releases/latest).

Video and reels: every surah has subtitle files with the Arabic words,
`export/{id}/{n}/words.vtt` (karaoke, one cue per word), `export/{id}/{n}/ayahs.srt`, `export/{id}/{n}/lyrics.lrc`.

## API

| GET (relative to `https://quran.software/timings/v1/`) | |
|---|---|
| `index.json` | counts, last update, versions |
| `recordings.json`, `reciters.json` | the catalogue |
| `recordings/{id}.json` | one recording: source, licence, quality, changelog, every audio file + hash |
| `recordings/{id}/surahs/{n}.json` | **one surah: audio file + ayah and word timings** |
| `recordings/{id}/surahs/{n}/ayahs.json` | **ayah starts and ends only**, `[[ayah, start, end], ...]` + audio file |
| `recordings/{id}/surahs/{n}/jump.json` | exact places to start in the audio file, for surahs whose `jump` is `"table"` |
| `recordings/{id}/ayahs.json` | every ayah of a whole recording, one small file |
| `surahs/{n}/ayahs.json` | one surah's ayah timings in every recording |
| `ayah/{id}/{n}/{a}.json` | one ayah with its words |
| `export/{id}/{n}/words.vtt`, `ayahs.vtt`, `words.srt`, `ayahs.srt`, `lyrics.lrc` | subtitles (`?text=keys` for verse keys) |
| `export/{id}/{n}/qf.json`, `tanzil.txt` | Quran Foundation shape, Tanzil timing file |
| `recordings/{id}/bundle.json` | the whole recording, for offline use |
| `surahs/{n}.json` | which recordings cover surah n |
| `lookup.json` | from an mp3quran.net moshaf id or an audio URL to our id |

Data format, word numbering, versioning and the reasons for each choice: **[API.md](API.md)**.
The static files are also in this repository under [`v1/`](v1/), so
`https://cdn.jsdelivr.net/gh/mwiederrecht/quran-timings@main/v1/` works as a mirror.

## How the timings are made

**Our own timings, machine-aligned, not hand-marked.** Each recording is aligned automatically by our
own aligner, which uses the open wav2vec2 Arabic speech model `jonatasgrosman/wav2vec2-large-xlsr-53-arabic`
(Apache-2.0). It finds the isti'adha and
basmala, follows the reciter back over repeated words (inside an ayah, positions in `words` go back,
e.g. 5, 6, 7, 5, 6, 7, 8), and places ayah boundaries in the pauses.

Before a recording is published it must pass an automatic quality gate: under 30 stretches of
unexplained speech per hour, under 10% of surahs with missing audio or long gaps, under 10% fitting poorly,
and at least 80% of ayah ends in a pause. Each recording's measured values are in its metadata.
Surahs the checks want a person to listen to have `flags`. **No recording has been checked end to end by
a person listening.** If a word lights at the wrong time, please
[open an issue](https://github.com/mwiederrecht/quran-timings/issues) with recording, surah and ayah.

## Licence and credits

- **Timings** (everything under `v1/`): [CC BY 4.0](LICENSE-DATA.txt). Credit, in your app's credits
  or a video's description: "Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0".
  If your app or project has a website, please also link to [quran.software](https://quran.software): it is how
  other developers find these tools.
- **Code** (client, scripts, functions): [MIT](LICENSE).
- **Audio is not included and is not ours.** Each recording belongs to its reciter and publisher. This library
  links to the exact file each surah was timed on: the publisher's own file at
  [mp3quran.net](https://mp3quran.net), or, where `source.name` is `mushaftajweed.com`, our own unchanged copy. Reciters'
  names say whose recitation it is; they do not imply endorsement.
- **Quran text** (demo and subtitles only): [Tanzil Project](https://tanzil.net) Uthmani text, CC BY 3.0,
  verbatim, in [`site/timings/text/quran-uthmani.txt`](site/timings/text/quran-uthmani.txt) with its notice.
- Word numbering follows the Quran Foundation (quran.com) word list; no Quran Foundation content is included.

Cite as: Wiederrecht, M. (2026). *Quran Timings Library: word-level timings for whole-surah Quran
recitations* (v1) [Data set]. https://quran.software/timings · see [CITATION.cff](CITATION.cff).

## Repository

- `v1/`: the published data (the API's static files). Generated; do not edit by hand.
- `sync/sync.mjs`: copies newly published, gate-passed recordings from the alignment repository
  into `v1/`, bumps versions and writes [CHANGELOG.md](CHANGELOG.md). `sync/config.json` lists exclusions.
- `sync/jumps.py`: finds the audio files a player cannot jump in by itself and measures the exact places for them
  (`sync/jumps/{id}.json`), which `sync.mjs` puts into `v1/`.
- `scripts/build-site.mjs`: builds quran.software (hub, docs, demo, catalogue, API files) into `dist/`.
- `scripts/release.mjs`: zips per recording (JSON + CSV) for GitHub releases.
- `sync/publish.py`: the scheduled job (every 6 hours): sync, commit, push, build and deploy, release zips.
- `scripts/mac-deploy.sh`: builds the site, uploads the API files to R2 (`scripts/r2-sync.mjs`) and deploys the site to Cloudflare Pages.
- `functions/`: Cloudflare Pages Functions: the API files from R2 (`timings/v1/[[path]].ts`) and the generated endpoints (ayahs, subtitles, QF shape).
- `client/`: the npm package `quran-timings`. `npm run build:site` there also copies it to the site's demo.
  `client/test/browser/` plays real files in a real browser, silently, and measures where the sound starts.

Part of [quran.software](https://quran.software): open tools and data for Quran apps.
Also: [ghunna](https://ghunna.com), the tajweed library.
