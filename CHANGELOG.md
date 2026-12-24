# Changelog

## 2026-12-24 (npm quran-timings 0.3.0, API v1)

- New: every surah says whether a player can start its audio file in the middle by itself (`jump`: `"plain"` or `"table"`), and
  `recordings/{id}/surahs/{n}/jump.json` gives exact places to start for the files where it cannot.
- Corrected: where the reciter goes back over the boundary of two ayahs, some ayahs began with 20 ms slivers of their first words, so a
  highlight stepped back although he repeated nothing there. Ayah starts and ends are unchanged.
- New in `recordings/{id}.json`: `source.audio_server`, what the publisher's server allows.
- npm 0.3.0: `createPlayer()` starts and jumps exactly in every file; `getJumpTable()`, `jumpPoint()`. Everything from 0.2.0 works as before.

## 2026-12-24 (source ecda0e7)

- muhammad-abd-al-kareem 1.0.0: First published: 113 surahs.
- muhammad-minshawi-r2 1.0.1: Metadata updated.

## 2026-12-24 (source 64642e4)

- muhammad-minshawi-r2 1.0.0: First published: 114 surahs.

## 2026-12-24 (source 81be288)

- abdulbari-thubaiti-r1 1.0.0: First published: 114 surahs.
- muhammad-jibreel-r1 1.0.0: First published: 114 surahs.
- salah-budair-r1 1.0.0: First published: 114 surahs.

## 2026-12-23 (source 5740144)

- muhammad-ayyub-r1 1.0.0: First published: 114 surahs.

## 2026-12-23 (source 0d9130e)

- khalid-jalil-r1 1.0.0: First published: 114 surahs.
- mustafa-ismail-r1 1.0.0: First published: 114 surahs.

## 2026-12-23 (source 36a10d1)

- abdullah-juhani-r1 1.0.0: First published: 114 surahs.
- fares-abbad-r1 1.0.0: First published: 114 surahs.

## 2026-12-22 (source 362b4f1)

- nasser-qatami-r1 1.0.0: First published: 114 surahs.

## 2026-12-22 (source 352278c)

- abdullah-abdal-r1 1.0.0: First published: 114 surahs.

## 2026-12-21 (source 22a6e02)

- badr-turki-r1 1.1.0: letter timings (beta) added for 7 surahs.

## 2026-12-21 (source 05176ee)

- fahad-kandari-r1 1.1.0: 8 surahs re-aligned (2, 6, 12, 14, 17, 18, 19, 22).

## 2026-12-21 (source f3a839a)

- abdulaziz-turki-r1 1.0.0: First published: 114 surahs.
- abdulbari-muhammad-r1 1.0.0: First published: 114 surahs.
- abdulhadi-kanakeri-r1 1.0.0: First published: 114 surahs.
- abdullah-ghailan-r1 1.0.0: First published: 114 surahs.
- abdulmohsen-harthi-r1 1.0.0: First published: 114 surahs.
- abdulrahman-oosi-r1 1.0.0: First published: 114 surahs.
- abdulrasheed-sufi-r3 1.0.0: First published: 114 surahs.
- adel-rayyan-r1 1.0.0: First published: 114 surahs.
- badr-turki-r1 1.0.0: First published: 114 surahs.
- fahad-kandari-r1 1.0.0: First published: 77 surahs.
- hazza-balushi-r1 1.0.0: First published: 91 surahs.
- idrees-abkar-r1 1.0.0: First published: 114 surahs.
- islam-sobhi-r1 1.0.0: First published: 109 surahs.
- jamal-abdullah-r1 1.0.0: First published: 114 surahs.
- khalid-abdulkafi-r1 1.0.0: First published: 114 surahs.
- muhammad-luhaidan-r1 1.0.0: First published: 114 surahs.
- mukhtar-haj-r1 1.0.0: First published: 114 surahs.
- saber-abdulhakam-r1 1.0.0: First published: 114 surahs.
- saber-abdulhakam-r2 1.0.0: First published: 114 surahs.
- saleh-sahood-r1 1.0.0: First published: 114 surahs.
- sayed-ramadan-r1 1.0.0: First published: 114 surahs.
- shirzad-taher-r1 1.0.0: First published: 114 surahs.
- zain-ahmad-r1 1.0.0: First published: 114 surahs.
