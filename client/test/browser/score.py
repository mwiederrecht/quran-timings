"""What was really heard: python score.py <v1 folder> <captures folder> <folder for the publisher's files> [--json out]
Every capture (capture.mjs) is found again in the whole file, decoded from its start as when the timings were made.
start = where in the file the sound began, minus the place asked for; clock = the sound against the player's clock, which lights
the words (the largest over the whole capture); hole = the longest dead silence."""
import argparse, glob, json, os, subprocess
import numpy as np
from scipy.signal import fftconvolve, resample_poly
SR = 8000
def decode(f): return np.frombuffer(subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True, check=True).stdout, "<i2").astype("float32")
def locate(A, x, t):
    best = (0.0, None)
    for w in (4, 40, None):
        lo = 0 if w is None else max(0, int((t - w) * SR)); a = A[lo:] if w is None else A[lo:int((t + w) * SR) + len(x)]
        if len(a) <= len(x): continue
        c = fftconvolve(a, x[::-1], "valid"); e = np.concatenate([[0.0], np.cumsum(a.astype("float64") ** 2)]); s = c / np.sqrt((e[len(x):] - e[:-len(x)]).clip(1)) / max(float(np.linalg.norm(x)), 1); k = int(s.argmax())
        if s[k] > best[0]: best = (float(s[k]), (lo + k) / SR)
        if best[0] > .9: break
    return best
p = argparse.ArgumentParser(); p.add_argument("v1"); p.add_argument("caps"); p.add_argument("audio"); p.add_argument("--json"); a = p.parse_args(); os.makedirs(a.audio, exist_ok=True); W = {}; R = []
for f in sorted(glob.glob(a.caps + "/*.json")):
    c = json.load(open(f)); key = (c["id"], c["n"]); r = {k: c.get(k) for k in ("id", "n", "ms", "how", "browser", "secs", "err", "startMs", "table", "ended", "events")}; R.append(r)
    if c.get("err"): print("ERR", key, c["ms"], c["how"], c["err"]); continue
    t = json.load(open(f"{a.v1}/recordings/{key[0]}/surahs/{key[1]}.json", encoding="utf-8")); mp3 = f"{a.audio}/{key[0]}_{key[1]}.mp3"
    if not os.path.exists(mp3): subprocess.run(["curl", "-sSf", "--retry", "3", "-o", mp3, t["audio"]["url"]], check=True)
    if key not in W: W.clear(); W[key] = np.concatenate([decode(mp3), np.zeros(SR, "float32")])
    A = W[key]; x = np.array(c["x"], "float32"); g = np.gcd(int(c["sr"]), SR); on = np.flatnonzero(np.abs(x) > 2)
    if len(on) < c["sr"] * .5: r["err"] = "silent"; print("SILENT", key, c["ms"], c["how"]); continue
    i0, i1 = int(on[0]), int(on[-1]); y = resample_poly(x, SR // g, int(c["sr"]) // g).astype("float32"); s0 = int(i0 / c["sr"] * SR); L = int(2.5 * SR)
    q, at = locate(A, y[s0:min(s0 + L, int(i1 / c["sr"] * SR))], c["ms"] / 1000); r["start"] = round(at - c["ms"] / 1000, 3); r["like"] = round(q, 2)
    # along the whole capture: 1.5 s of sound that ended at each mark, against the clock then
    offs = []; w = int(1.5 * SR); M = [m for m in c["marks"] if m[2] and m[0] <= i1]
    for m in M[::max(1, len(M) // 40)]:
        e = int(m[0] / c["sr"] * SR)
        if e - w < s0: continue
        z = y[e - w:e]
        if np.sqrt((z ** 2).mean()) < 60: continue
        q2, at2 = locate(A, z, m[1] - 1.5)
        if q2 > .8: offs.append(at2 + 1.5 - m[1])
    r["clock"] = round(max(offs, key=abs), 3) if offs else None; r["clock_median"] = round(float(np.median(offs)), 3) if offs else None
    b = np.abs(x[i0:i1 + 1]) > 0; e = np.flatnonzero(np.diff(np.concatenate([[1], b.astype(int), [1]]))); r["hole_ms"] = round(max((int(v - u) for u, v in zip(e[::2], e[1::2])), default=0) / c["sr"] * 1000)
    print(f"{c['browser']} {key[0]}/{key[1]} at {c['ms'] / 1000:.2f} s, {c['how']:6}: starts {r['start']:+.3f} s (like {r['like']}), clock {r['clock']} median {r['clock_median']}, hole {r['hole_ms']} ms, {c['startMs']} ms to start, {len(offs)} windows {c['events']} {c['errs'] or ''}", flush=True)
if a.json: json.dump(R, open(a.json, "w"), indent=0)
