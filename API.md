# API

Base URL: **`https://quran.software/timings/v1/`**

The API is a set of static JSON files, plus a few small functions that cut and convert
them. There is no key, no sign-up, no rate limit and no cookies. Every response carries
`Access-Control-Allow-Origin: *`, so you can call it from a browser, a mobile app or a server.
Data changes at most a few times a day; every response, static or generated, may be cached for an hour (`Cache-Control: public, max-age=3600`).

The same `v1/` files sit in the public GitHub repository, so any mirror of the repository
serves the same API. jsDelivr is one:
`https://cdn.jsdelivr.net/gh/mwiederrecht/quran-timings@main/v1/`. The static files are on the
mirror; the generated endpoints (marked *generated* below) are on quran.software only.

## Endpoints

| What you want | GET | |
|---|---|---|
| Counts, last update, list of recordings with versions | `index.json` | |
| Every recording: reciter, style, source, coverage, quality | `recordings.json` | |
| Reciters (people), each with their recordings | `reciters.json` | |
| One recording: metadata, quality, changelog, every surah's audio file and hash | `recordings/{id}.json` | |
| **One surah: audio file + ayah and word timings** | `recordings/{id}/surahs/{n}.json` | |
| **Ayah starts and ends only** for one surah (small): `[[ayah, start, end], ...]` + the audio file | `recordings/{id}/surahs/{n}/ayahs.json` | |
| Exact places to start in one surah's audio file, where a player cannot jump by itself ([why](#starting-in-the-middle-of-a-file)) | `recordings/{id}/surahs/{n}/jump.json` | only if `jump` is `"table"` |
| Every ayah of a whole recording in one file (~150 kB, ~40 kB gzipped) | `recordings/{id}/ayahs.json` | |
| One surah's ayah timings in every recording that has it | `surahs/{n}/ayahs.json` | |
| One ayah with its words | `ayah/{id}/{n}/{a}.json` | generated |
| WebVTT subtitles, one cue per word / per ayah | `export/{id}/{n}/words.vtt`, `export/{id}/{n}/ayahs.vtt` | generated |
| SubRip subtitles | `export/{id}/{n}/words.srt`, `export/{id}/{n}/ayahs.srt` | generated |
| LRC lyrics, word-tagged, one line per ayah | `export/{id}/{n}/lyrics.lrc` | generated |
| The same surah in Quran Foundation's `chapter_recitations` shape | `export/{id}/{n}/qf.json` | generated |
| Tanzil timing file (one ayah start per line) | `export/{id}/{n}/tanzil.txt` | generated |
| A whole recording in one file, for offline use | `recordings/{id}/bundle.json` | quran.software only |
| Which recordings cover surah n | `surahs/{n}.json` | |
| Find a recording from an mp3quran.net moshaf id or an audio URL | `lookup.json` | |

`{id}` is a recording id from `recordings.json`, such as `badr-turki-r1`. `{n}` is the surah
number (1-114) and `{a}` the ayah number, without leading zeros.

Subtitles show the Arabic words by default, from the Tanzil Uthmani text. Add `?text=keys` for
verse keys instead (`112:1:3`). The VTT and LRC files carry the credit lines in a comment; SRT has
no comment syntax, so put the credit (below) in your video's description.

Bulk downloads (a zip per recording with JSON and CSV, and one zip with everything) are on the
[GitHub releases page](https://github.com/mwiederrecht/quran-timings/releases/latest).

## One surah

`GET recordings/badr-turki-r1/surahs/112.json`

```json
{
  "recording": "badr-turki-r1",
  "surah": 112,
  "version": "1.0.0",
  "audio": {
    "url": "https://cdn.mp3quran.net/audio/badr-turki/r1/112.mp3",
    "bytes": 431228,
    "sha256": "0019cf764ac2146326795a340da2b2a73e5dd47774e3cf2cc7420df2fcd13d88",
    "duration_ms": 16823,
    "format": "mp3"
  },
  "preamble": [{ "type": "basmala", "start": 618, "end": 4445 }],
  "ayahs": [
    { "ayah": 1, "start": 4445, "end": 6845,
      "words": [[1, 4451, 4791], [2, 4791, 5071], [3, 5071, 5831], [4, 5831, 6845]] },
    …
  ],
  "repeats": [],
  "flags": [],
  "machine_aligned": true,
  "jump": "plain"
}
```

(Ayahs 2-4 left out here.)

- **All times are whole milliseconds from the start of `audio.url`.**
- **The timings fit only that exact file.** `bytes` and `sha256` identify it. Another encode
  of the same recitation (a different bitrate, a trimmed copy, a different site's file)
  will be off by a few hundred ms or more. Play `audio.url` itself, or check your copy's
  SHA-256 (`verifyAudio()` in the npm package does this).
- `words` is `[position, start, end]`, in time order. When the reciter goes back inside an ayah
  and reads some words again, the positions go back too (for example 5, 6, 7, 5, 6, 7, 8), so a
  repeated word has more than one segment. A karaoke highlighter just follows the segments in order;
  the word-level subtitles show the repeated words again, as he says them.
- `preamble`: the isti'adha and basmala before ayah 1. For every surah except Al-Fatihah the
  basmala is here, not in ayah 1; in Al-Fatihah the basmala is ayah 1. Empty when the file starts
  straight at ayah 1 (some publishers cut the basmala off) or the aligner did not find one.
- `repeats`: the less common case where the reciter goes back across an ayah boundary (ends
  ayah 5, then starts again from the middle of ayah 4). Each pass is
  `{start, end, words: [[ayah, position, start, end], ...]}`, and each ayah in `ayahs` keeps one
  span, its furthest-forward reading. Usually empty. A highlighter that follows the reciter back
  should merge these words in by time (the npm package's `words()` and `wordAt()` do).
- `flags`: why the automatic checks say a person should listen to this surah (for example
  "3 stretch(es) of speech not in the text"). Empty when nothing was flagged. Flagged surahs
  are still usable; the flag says where to look.
- `jump`: `"plain"` if any player can start this audio file in the middle by itself, `"table"` if it
  needs help to land in the right place. See the next section. Missing: not checked yet.

## Starting in the middle of a file

If you only ever play a surah from its beginning, skip this section.

To start at 13:05, a player has to know which byte of the mp3 that is. If the file has one constant
bitrate, that is simple arithmetic and every player gets it right. But some publishers' files change
bitrate on the way, or were joined from parts. There a browser may guess, and the sound can start
seconds away from the ayah **while the player's clock says it is in the right place**, so the wrong words
light up. The timings are right; the jump is wrong.

So every surah says which kind its file is, in `jump` (in the surah file, in `ayahs.json`, and in the
`surahs` list of `recordings/{id}.json`):

- **`"plain"`**: set your player's position to the time you want. Nothing else to do.
- **`"table"`**: fetch `recordings/{id}/surahs/{n}/jump.json` and start from one of its places.

`GET recordings/hazza-balushi-r1/surahs/29/jump.json`

```json
{
  "recording": "hazza-balushi-r1",
  "surah": 29,
  "audio": { "url": "https://cdn.mp3quran.net/audio/hazza-balushi/r1/029.mp3", "bytes": 30585892, "sha256": "…", "duration_ms": 1275246 },
  "format": "points: [ms, byte, quiet]; end: [ms, byte]; see API.md",
  "end": [1275246, 30585764],
  "points": [[0, 25696, 40], [6348, 177814, 17], [6374, 178440, 17], …]
}
```

- `points` is `[ms, byte, quiet]`, in time order: **the audio from `byte` on starts at `ms`**. Each `byte`
  (counted from 0, in `audio.url`) is the first byte of an mp3 frame, so the rest of the file from there is itself a
  playable mp3. There is a place 150 to 200 ms before every ayah (so that its first letter is not cut), and never
  more than 8 seconds between two places.
- `quiet` is how many decibels the sound at that place lies under the reciter's usual loudness; 18 or more is
  silence. You need it only if you play a file in pieces: end a piece at a quiet place and the join is not heard.
- `end` is where the audio ends: `[ms, byte]`, the byte after the last one.

**In JavaScript in a browser**, the npm package does all of this: `createPlayer()`, see
[its README](https://github.com/mwiederrecht/quran-timings/tree/main/client#starting-in-the-middle).

**In any other language**, to start at time `T` (ms):

1. Find the last point with `ms <= T`. For an ayah, take `T = start - 150`: the point just before it is there.
2. Ask `audio.url` for the bytes from there on: header `Range: bytes={byte}-`. The answer must be
   `206 Partial Content`; check that the total in `Content-Range` equals `audio.bytes`.
3. Give those bytes to your player as an mp3 of its own (as a stream, or a temporary file).
4. Your place in the surah is now `point.ms + the player's position`. Use that to look up the word.
   To stop at a certain time, end the range at the byte of a later point: `bytes={byte}-{later byte - 1}`.
   To jump again, start again at 1; do not let the player seek inside what you gave it.

```python
import bisect, requests

def open_at(jump, t_ms):
    """(ms where the sound starts, an mp3 stream from there on)"""
    p = jump["points"][max(0, bisect.bisect_right([x[0] for x in jump["points"]], t_ms) - 1)]
    r = requests.get(jump["audio"]["url"], headers={"Range": f"bytes={p[1]}-"}, stream=True)
    if r.status_code != 206 or r.headers["Content-Range"].split("/")[1] != str(jump["audio"]["bytes"]):
        raise RuntimeError("not the file these timings were made on")
    return p[0], r.raw
```

If your app has the whole file on the device, the same bytes work: start reading at `byte`. If you decode the whole file
to PCM anyway (ffmpeg, a video editor), you do not need the table: count samples from the start of the file.

**What the publisher's server allows** is in `source.audio_server` of `recordings/{id}.json`:
`byte_ranges` (it gives parts of a file) and `cross_origin` (a web page may read the bytes, not only play them).
The table is of use only where `byte_ranges` is true, and in a web page only where both are. Read them rather than assume:
publishers' servers differ. Missing: not every file of the recording has been checked yet.

## Ayah starts only

Many players only need to know where each ayah starts: to jump to an ayah, show an ayah list,
repeat an ayah, or highlight the whole ayah. The ayah files carry just that, plus the audio file
they fit:

`GET recordings/badr-turki-r1/surahs/112/ayahs.json`

```json
{
  "recording": "badr-turki-r1",
  "surah": 112,
  "version": "1.0.0",
  "audio": { "url": "https://cdn.mp3quran.net/audio/badr-turki/r1/112.mp3", "bytes": 431228,
             "sha256": "0019cf764ac2146326795a340da2b2a73e5dd47774e3cf2cc7420df2fcd13d88", "duration_ms": 16823 },
  "preamble": [{ "type": "basmala", "start": 618, "end": 4445 }],
  "ayahs": [[1, 4445, 6845], [2, 6845, 8645], [3, 8645, 11445], [4, 11445, 16405]]
}
```

`recordings/{id}/ayahs.json` is the same for all surahs of a recording at once
(`{recording, reciter, version, surahs: [{surah, version, audio, preamble, ayahs}]}`), small enough to
ship inside an app. `surahs/{n}/ayahs.json` gives one surah in every recording
(`{surah, recordings: [{recording, reciter, style, version, audio, preamble, ayahs}]}`), for a
reciter picker that switches recordings and keeps the place.

## Letters (beta)

Letter-by-letter timings come as an optional extra, so nothing above changes. They are **beta**:
machine-made inside the published word timings, checked automatically, not checked by ear.

- A separate file per surah, `recordings/{id}/surahs/{n}/letters.json`, so word-level files stay small.
- `has_letters: true` on recordings and surahs in `recordings/{id}.json` that have them;
  `letters` in `index.json`'s endpoints.

```json
{
  "recording": "badr-turki-r1", "surah": 112, "version": "1.1.0", "letters_version": "0.1-beta", "beta": true,
  "audio": { "url": "…/112.mp3", "bytes": 431228, "sha256": "…", "duration_ms": 16823 },
  "ayahs": [
    { "ayah": 1, "words": [
        { "position": 1, "letters": [[0, 4451, 4611], [1, 4611, 4791]] },
        { "position": 2, "letters": [[0, 4791, 4931], [1, 4931, 5071]], "approx": [1] },
        …
    ] },
    …
  ]
}
```

**The letter convention.**

- A *letter* is a base Arabic letter (Unicode general category `Lo`) in the word's Uthmani
  spelling, Tanzil's or Quran Foundation's (they agree letter for letter in every word; only the
  marks differ). `index` is the 0-based count of such letters in the word. Everything else
  (harakat, shadda, sukun, maddah, the dagger alif U+0670, the small waw and ya U+06E5/U+06E6,
  pause marks, tatweel) belongs to the letter before it. So a long vowel written as a dagger alif
  is timed with its letter, and a pause mark never shifts the numbering.
- `letters` is `[index, start, end]`, whole milliseconds in `audio.url`, in reading order. The first
  letter starts at the word's start and the last ends at the word's end (the same times as in the
  surah file); each letter ends where the next begins.
- A letter that is not pronounced in continuous reading has **no entry**, so indexes can skip: an
  assimilated letter (no vowel or sukun of its own and the next letter doubled: the sun lām, idghām,
  the first lām of Allāh), a letter marked silent (U+06DF, U+06E0), a hamzat al-waṣl that was not voiced.
- A doubled letter (shadda) is one entry and includes its hold: for a doubled nūn or mīm the nasal
  murmur (ghunnah) before the release is part of the letter.
- `approx` (only when not empty) lists letters whose **start** is an estimate: long-vowel letters
  (ā, ū, ī written as alif, wāw, yā), which the model hears somewhere inside the long vowel, so
  they start 100 ms after the letter before is released; and doubled letters other than a nūn or mīm
  with a clear nasal murmur, which may start late by up to the length of their hold.
- `words` follows the surah file's `words`, segment for segment, so a word the reciter repeats
  inside an ayah has letters for each reading. Preamble words (isti'adha, basmala) and the passes in
  `repeats` have no letters yet.
- Checked automatically against a second, independent acoustic model; not yet checked by ear.

To find the letter in your text: split the word into base letters (category `Lo`) and take the
one at `index`; highlight it with its marks.

## Word numbering

`position` is the word's 1-based position in its ayah in the **Quran Foundation (quran.com
API v4) word list**, the Uthmani text of the King Fahd Complex (QPC) Hafs mushaf, without the
end-of-ayah number. This is the numbering quran.com, QUL and most word-by-word apps use, so
`(surah, ayah, position)` joins straight onto their word-by-word translations,
transliterations and morphology.

The library ships no Quran text. To show words, use any text with that word split. The
Tanzil Uthmani text (`https://quran.software/timings/text/quran-uthmani.txt`, verbatim, CC BY
3.0, tanzil.net) splits the same way in 6,232 of 6,236 ayahs; `tanzilWords()` in the npm
package handles the other four (2:181, 8:6, 13:37, 37:130, where one QF word is two Tanzil
tokens) and removes the basmala Tanzil prints at the start of ayah 1.

**Without the npm package** (Swift, Kotlin, Dart, Python), the rule to number Tanzil's words is:

1. Read lines `surah|ayah|text` (skip the `#` notice at the end).
2. Split `text` on spaces. A token with no letter in it (a pause mark such as `ۖ` or `ۚ`) belongs
   to the word before it: append it to that word.
3. For ayah 1 of every surah except 1 and 9, drop the first four words (Tanzil's basmala).
4. In 2:181, 8:6, 13:37 and 37:130, join word *p* and word *p+1* (with a space), where *p* is 3, 4,
   8 and 3 respectively. Now word *k* (1-based) is position *k* in the timings.

```dart
List<String> words(int surah, int ayah, String text) {
  final out = <String>[];
  for (final t in text.trim().split(RegExp(r'\s+'))) {
    if (out.isEmpty || RegExp(r'\p{L}', unicode: true).hasMatch(t)) out.add(t); else out[out.length - 1] += ' $t';
  }
  var w = (ayah == 1 && surah != 1 && surah != 9) ? out.sublist(4) : out;
  const merge = {'2:181': 3, '8:6': 4, '13:37': 8, '37:130': 3};
  final p = merge['$surah:$ayah'];
  if (p != null) w.replaceRange(p - 1, p + 1, ['${w[p - 1]} ${w[p]}']);
  return w;
}
```

In 2:181 the Quran Foundation word list also counts the ayah number (١٨١) as a 14th word. The
library drops it, so 2:181 has 13 timed words.

## Credit

CC BY 4.0 asks you to credit the timings wherever you use them (an app's credits or about
screen, a video's description, a paper):

```
Quran Timings Library, Melissa Wiederrecht (https://quran.software/timings), CC BY 4.0
```

The same line is in `index.json` and each recording's `licence.credit`. The audio is not covered
by this licence: it belongs to its reciter and publisher, whose terms apply. `audio.url` is the publisher's own file or,
where `source.name` is `mushaftajweed.com`, our own unchanged copy.

## A recording

`GET recordings/{id}.json` gives everything about one recording:

- `reciter`: `{id, name_en, name_ar}`. A reciter can have more than one recording.
- `riwayah`: `{id, name_en, name_ar}`, `id` is `hafs` for every recording so far. `style`:
  `murattal`, `mujawwad` or `muallim`.
- `stats`: `words_timed` and `audio_hours`.
- `source`: who publishes the audio, the folder the files come from, and cross-references:
  `mp3quran.reciter_id` / `moshaf_id`, `qf_recitation_id`, `qul_recitation_id`.
- `licence`: the timings' licence and credit line, and a note that the audio is not ours.
  `source.audio_server`: `{byte_ranges, cross_origin}`, what the audio's server allows
  ([why it matters](#starting-in-the-middle-of-a-file)).
- `coverage`: which surahs this recording has, and a `note` when something is missing for a reason worth saying.
- `quality`: the automatic quality gate's thresholds and this recording's measured values,
  the median fit, how many surahs are flagged, and the share of ayah ends that fall in a pause.
- `method`: aligner, acoustic model, word numbering, the commit of the alignment run.
- `version` (semver) and `changelog`. A new recording starts at 1.0.0; new or re-aligned surahs
  raise the minor version; metadata changes raise the patch; the major version follows the
  API (v1). Each surah file carries the version in which it last changed.
- `surahs[]`: per surah, the audio file (url, bytes, sha256, duration), ayah and word counts,
  median fit, flags, `jump`, a content hash, and its version.

## Finding a recording you already play

`lookup.json` maps ids you may already have to our recording ids:

```json
{
  "mp3quran_moshaf": { "254": "badr-turki-r1" },
  "qf_recitation": {},
  "qul_recitation": {},
  "audio_base": { "https://cdn.mp3quran.net/audio/badr-turki/r1/": "badr-turki-r1" }
}
```

If you play mp3quran.net audio, the moshaf id from their API (`/api/v3/reciters`,
`moshaf[].id`) finds the recording; use the moshaf id, not the reciter id, because one reciter
can have recordings in different riwayat. Otherwise match the start of your audio URL against
`audio_base`. Then compare the file hash: a match on the folder is not proof that the files
are the same. `qf_recitation` is empty for now: recordings timed on
quran.com's audio are not in the library yet.

## Errors and versions

A missing recording, surah or ayah is a 404 with a small JSON body (`{"error": ...}`). Fields are only ever added within `v1`; a field
that changes meaning or goes away means `v2`, and `v1` stays up. Recordings are only withdrawn
when a problem is found, and the changelog says why.

## Why it is built this way

- **Plain files first.** Apps need the same few thousand files over and over. Plain JSON files
  (kept in Cloudflare R2 and served from Cloudflare's edge cache) are fast everywhere, cheap to
  run, and can be mirrored by anyone (jsDelivr, a copy of the repository, your own bucket).
- **One file per recording per surah.** That is the unit a player loads: one audio file, one
  timing file. Surahs are small (Al-Baqarah is about 150 kB, 40 kB gzipped). Ayah endpoints
  exist for hifz tools that want one ayah, but they are cut from the surah file.
- **Tied to an exact audio file.** Most timing errors in apps come from timings made on one
  encode and played on another. Each surah names its file, its size and its SHA-256.
- **Words as `[position, start, end]`.** The same triple Quran Foundation uses, so existing
  code reads it, and compact (a whole recording is about 2 MB).
- **Generated endpoints apart.** Subtitles, other formats and single ayahs are cut from the surah file on request, under their own prefixes (`export/`, `ayah/`); everything else is a file served as it is.
- **Exports for people who do not write code.** Video and reel makers need `.srt`/`.vtt` in a
  subtitle editor, not JSON.
- **Ids you already have.** Apps already store mp3quran.net, quran.com and QUL ids; `lookup.json`
  saves them a mapping step.
