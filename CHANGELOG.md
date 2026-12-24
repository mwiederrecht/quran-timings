# Changelog

## 2026-12-24 (source ecda0e7)

- abdulaziz-turki-r1 1.0.1: jumps checked in 114 surahs, 1 with a jump table; timings unchanged.
- abdulbari-muhammad-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- abdulbari-thubaiti-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- abdulhadi-kanakeri-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- abdullah-abdal-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- abdullah-ghailan-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- abdullah-juhani-r1 1.0.1: jumps checked in 114 surahs, 114 with a jump table; timings unchanged.
- abdulmohsen-harthi-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- abdulrahman-oosi-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- abdulrasheed-sufi-r3 1.0.1: jumps checked in 114 surahs, 1 with a jump table; timings unchanged.
- adel-rayyan-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- badr-turki-r1 1.1.1: jumps checked in 114 surahs; timings unchanged.
- fahad-kandari-r1 1.2.0: 8 surahs corrected: no false step back in the first words of an ayah after a repeat (23, 51, 52, 54, 55, 56, 59, 63).
- fares-abbad-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- hazza-balushi-r1 1.1.0: 10 surahs corrected: no false step back in the first words of an ayah after a repeat (6, 19, 37, 39, 49, 50, 53, 55, 57, 81).
- idrees-abkar-r1 1.1.0: 33 surahs corrected: no false step back in the first words of an ayah after a repeat (2, 4, 5, 7, 8, 9, 13, 14, 15, 17, 18, 21, 23, 24, 25, 26, 27, 28, 29, 34, 39, 40, 41, 42, 43, 44, 46, 50, 51, 52, 55, 73, 75).
- islam-sobhi-r1 1.1.0: 21 surahs corrected: no false step back in the first words of an ayah after a repeat (2, 3, 4, 5, 6, 9, 11, 13, 17, 20, 22, 24, 25, 31, 33, 34, 36, 41, 43, 54, 80).
- jamal-abdullah-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- khalid-abdulkafi-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- khalid-jalil-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- muhammad-abd-al-kareem 1.0.1: jumps checked in 113 surahs; timings unchanged.
- muhammad-luhaidan-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- muhammad-ayyub-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- muhammad-jibreel-r1 1.0.1: jumps checked in 114 surahs, 2 with a jump table; timings unchanged.
- muhammad-minshawi-r2 1.0.2: jumps checked in 114 surahs, 5 with a jump table; timings unchanged.
- mukhtar-haj-r1 1.0.1: jumps checked in 114 surahs, 4 with a jump table; timings unchanged.
- mustafa-ismail-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- nasser-qatami-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- saber-abdulhakam-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- saber-abdulhakam-r2 1.0.1: jumps checked in 114 surahs, 1 with a jump table; timings unchanged.
- salah-budair-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- saleh-sahood-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- sayed-ramadan-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- shirzad-taher-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.
- zain-ahmad-r1 1.0.1: jumps checked in 114 surahs; timings unchanged.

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
