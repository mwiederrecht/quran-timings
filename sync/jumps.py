"""Which audio files can a player jump in by itself, and an exact time-to-byte table for the others.

A browser told to start at 13:05 in an mp3 has to work out which byte that is. In a file of one constant bitrate this is
simple arithmetic. In a file whose bitrate changes, or that was joined from parts, it guesses, and can land seconds away.

    python sync/jumps.py                      every surah in v1/ that has no entry yet (or whose audio file is a new one)
    python sync/jumps.py --only hazza-balushi-r1/29,fahad-kandari-r1
    python sync/jumps.py --redo ...           make those entries again

Reads v1/ (run sync.mjs first), writes sync/jumps/{recording}.json; the next sync.mjs puts the result into v1/.
A constant file is recognised from a few small range requests. Any other file is downloaded once, checked against the
timings' SHA-256, measured, and deleted: no audio is kept. Every table is proved before it is written: pieces cut at its
places are decoded on their own and must be the same sound, at the same moment, as in the whole file.
Needs numpy, scipy, ffmpeg and ffprobe.
"""
import argparse, concurrent.futures as cf, hashlib, http.client, json, os, subprocess, sys, tempfile, threading, time, urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "sync" / "jumps"
NOWIN = 0x08000000 if os.name == "nt" else 0
BR = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320]
BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]
SR = 8000          # loudness and comparisons are done at 8 kHz mono
LEAD = 150         # ms: an ayah's own place in the table lies at least this much before its first word
LIMIT = 0.06       # s: a place whose sound is further than this from its time spoils the table


# ---------------------------------------------------------------- reading mp3 frames
def header(b, i):
    """(kbit/s, sample rate, samples, bytes) of the layer III frame at i, or None"""
    if i + 4 > len(b) or b[i] != 255 or (b[i + 1] & 0xE0) != 0xE0:
        return None
    v, layer, bi, si = (b[i + 1] >> 3) & 3, (b[i + 1] >> 1) & 3, b[i + 2] >> 4, (b[i + 2] >> 2) & 3
    if layer != 1 or v == 1 or bi in (0, 15) or si == 3:
        return None
    sr = [44100, 48000, 32000][si] // (1 if v == 3 else 2 if v == 2 else 4)
    br, n = (BR if v == 3 else BR2)[bi], 1152 if v == 3 else 576
    return br, sr, n, (n // 8) * br * 1000 // sr + ((b[i + 2] >> 1) & 1)


def some_frames(b):
    """[(offset, kbit/s, sample rate, samples)] from the first place where three frames follow each other"""
    i, out = 0, []
    while i < len(b) - 4:
        h = header(b, i)
        if h and not out:
            h2 = header(b, i + h[3])
            h3 = h2 and header(b, i + h[3] + h2[3])
            if not h3 or h2[1] != h[1] or h3[1] != h[1]:
                h = None
        if not h:
            if out:
                break
            i += 1
            continue
        out.append((i, *h[:3]))
        i += h[3]
    return out


_local = threading.local()


def get(url, a, z):
    """bytes a..z, the whole file's size, and whether a web page may read them; one kept-open connection per thread"""
    u, err = urllib.parse.urlsplit(url), None
    for k in range(5):
        try:
            if getattr(_local, "host", None) != u.netloc:
                _local.conn, _local.host = http.client.HTTPSConnection(u.netloc, timeout=30), u.netloc
            _local.conn.request("GET", u.path, headers={"Range": f"bytes={a}-{z}", "Origin": "https://example.com", "User-Agent": "Mozilla/5.0"})
            r = _local.conn.getresponse()
            cr = r.getheader("Content-Range")
            if r.status == 200:                                                  # the whole file: do not read it
                _local.conn.close()
                _local.host = None
                return None
            if r.status != 206 or not cr:
                raise RuntimeError(f"HTTP {r.status}")
            return r.read(), int(cr.split("/")[1]), r.getheader("Access-Control-Allow-Origin") in ("*", "https://example.com")
        except Exception as e:
            err, _local.host = e, None
            try:
                _local.conn.close()
            except Exception:
                pass
            time.sleep(1 + 2 * k)
    raise err


def is_constant(url, size):
    """(True, "", may a web page read it) if the file is of one constant bitrate from end to end: every frame seen at 8 places has the same bitrate and
    sample rate and lies exactly where equal frames would put it, and the file's own frame count agrees. Else (False, why, ...).
    None if the server does not give parts of a file."""
    got = get(url, 0, 12000)
    if not got:
        return None
    b, total, cors = got
    if total != size:
        raise RuntimeError(f"the publisher's file has another size now ({total}, was {size})")
    start = 0
    if b[:3] == b"ID3":
        start = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127))
        b = get(url, start, start + 12000)[0]
    f = some_frames(b)
    if not f:
        return False, "no frames at the start", cors
    first, head = start + f[0][0], b[f[0][0]:f[0][0] + 200]
    k, count = max(head.find(b"Xing"), head.find(b"Info")), None
    if k >= 0:
        if head[k:k + 4] == b"Xing":
            return False, "marked as variable bitrate", cors
        if head[k + 7] & 1:
            count = int.from_bytes(head[k + 8:k + 12], "big")
        f = f[1:]
        first = start + f[0][0]
    _, br, sr, n = f[0]
    length = n / 8 * br * 1000 / sr
    for q in (0, .1, .25, .4, .55, .7, .85, 1):
        if q:
            a = max(first, int(total * q) - (9000 if q == 1 else 0))
            f = some_frames(get(url, a, min(total - 1, a + 5000))[0])
            if not f:
                return False, f"no frames at {q}", cors
            e = (a + f[0][0] - first) / length
            if abs(e - round(e)) * length > 2.5:
                return False, f"joined from parts, before {q}", cors
        if {x[1] for x in f} != {br} or {x[2] for x in f} != {sr}:
            return False, "the bitrate changes", cors
    if count and abs((total - first) / length - count) > 30:
        return False, "its own frame count does not agree", cors
    return True, "", cors


# ---------------------------------------------------------------- measuring a whole file
def run(args, **kw):
    r = subprocess.run(args, capture_output=True, timeout=1800, creationflags=NOWIN, **kw)
    if r.returncode:
        raise RuntimeError(f"{args[0]}: {r.stderr[-200:]!r}")
    return r.stdout


def decode(path=None, data=None):
    import numpy as np
    return np.frombuffer(run(["ffmpeg", "-v", "error", "-i", str(path) if path else "pipe:0", "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                             **({"input": data} if data is not None else {})), "<i2").astype("float32")


def frame_table(path):
    """byte and time (s) of every frame a decoder plays, the byte where the audio ends, its length (s)"""
    import numpy as np
    b, i = Path(path).read_bytes(), 0
    while b[i:i + 3] == b"ID3":
        i += 10 + ((b[i + 6] & 127) << 21 | (b[i + 7] & 127) << 14 | (b[i + 8] & 127) << 7 | (b[i + 9] & 127))
    pos, length, kind, synced, end, n = [], [], None, False, i, len(b)
    while i < n - 4:
        h = header(b, i)
        if h and not synced:
            nx = i + h[3]
            h2 = header(b, nx)
            if nx < n - 4 and not (h2 and h2[1] == h[1]):
                h = None
        if not h:
            if b[i:i + 3] == b"TAG" and n - i <= 128:
                break
            i, synced = i + 1, False
            continue
        synced = True
        if not pos and (b"Xing" in b[i:i + 200] or b"Info" in b[i:i + 200]):
            i += h[3]
            continue
        k = (h[1], b[i + 3] >> 6 == 3)
        if kind not in (None, k):
            raise RuntimeError("the sample rate, or mono/stereo, changes inside the file")
        kind = k
        pos.append(i)
        length.append(h[2] / h[1])
        i += h[3]
        end = min(i, n)
    pos, length = np.array(pos), np.array(length)
    # where parts were joined a decoder drops the broken frames, and time does not run for them
    played = run(["ffprobe", "-v", "quiet", "-select_streams", "a:0", "-show_entries", "frame=pkt_pos", "-of", "csv=p=0", str(path)], text=True)
    played = np.array([int(x.split(",")[0]) for x in played.split() if x.split(",")[0].isdigit()])
    lost = ~np.isin(pos, played)
    if 0 < lost.sum() < len(pos) * .01:
        length[lost] = 0
    t = np.concatenate([[0.0], np.cumsum(length)])
    return pos, t[:-1], end, float(t[-1])


def make_points(pos, t, sound, starts):
    """[[ms, byte, quiet]]: a place for every ayah, and the quietest moment of every 4 s, where two pieces can be joined unheard.
    quiet = how many dB the sound there lies under the reciter's usual loudness"""
    import numpy as np
    m = len(sound) // 160                                                       # loudness of every 20 ms
    env = np.sqrt((sound[:m * 160].reshape(m, 160) ** 2).mean(1))
    loud = float(np.percentile(env, 70))
    w = np.sqrt(np.convolve(env.astype("float64") ** 2, np.ones(5) / 5, "same"))
    quiet = lambda k: int(max(0, min(40, round(20 * np.log10(loud / max(float(w[min(k, m - 1)]), 1))))))
    frame = lambda ms: max(0, int(np.searchsorted(t, ms / 1000 + 1e-6, "right")) - 1)
    at = {0}
    at.update(frame(max(0, s - LEAD)) for s in starts)
    at.update(frame((i + int(w[i:i + 200].argmin())) * 20 + 10) for i in range(0, m, 200))
    return [[round(float(t[k]) * 1000), int(pos[k]), quiet(int(t[k] * 50))] for k in sorted(at)]


def where(whole, x, at):
    """the second at which x sounds in the whole file, near `at`, and how alike they are (1 = the same)"""
    import numpy as np
    from scipy.signal import fftconvolve
    lo = max(0, int((at - 3) * SR))
    a = whole[lo:int((at + 3) * SR) + len(x)]
    a = np.concatenate([a, np.zeros(max(SR, len(x) + 6 * SR - len(a)), "float32")])  # players cut the padding at a file's end
    c = fftconvolve(a, x[::-1], "valid")
    e = np.concatenate([[0.0], np.cumsum(a.astype("float64") ** 2)])
    s = c / np.sqrt((e[len(x):] - e[:-len(x)]).clip(1)) / max(float(np.linalg.norm(x)), 1)
    k = int(s.argmax())
    return (lo + k) / SR, float(s[k])


def prove(data, points, end, sound, n=16):
    """cut pieces at the table's places, decode each alone, find that sound in the whole file: the error of each in s (a silent
    piece cannot be compared), and the shift all have in common in ms"""
    import numpy as np
    pick = sorted({round(k * (len(points) - 1) / (n - 1)) for k in range(n)})
    offs = []
    for i in pick:
        ms, a, _ = points[i]
        z = next((p[1] for p in points[i + 1:] if p[0] > ms + 5000), end)
        if z - a < 20000:                                                        # a scrap at the very end
            continue
        x = decode(data=data[a:z])[int(.2 * SR):int(5 * SR)]                    # its first frames may lean on bytes before the cut
        if len(x) < SR or np.sqrt((x ** 2).mean()) < 30:
            continue
        s, like = where(sound, x, ms / 1000 + .2)
        # (5 s of sound found within 0.06 s of where it should be, though looked for 3 s around, is no accident)
        if like < .5:
            raise RuntimeError(f"the piece at {ms} ms is not the same sound as in the whole file ({like:.2f})")
        offs.append(round(s - .2 - ms / 1000, 3))
    if len(offs) < min(2, len(pick)):
        raise RuntimeError("too little sound to prove the table")
    shift = float(np.median(offs))
    if max(map(abs, offs)) > LIMIT or max(abs(o - shift) for o in offs) > .03:
        raise RuntimeError(f"the table is {min(offs)} to {max(offs)} s off")
    return offs, round(shift * 1000)


def make_table(url, audio, starts):
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "a.mp3"
        run(["curl", "-sSf", "-m", "1500", "--retry", "4", "--speed-limit", "10000", "--speed-time", "40", "-o", str(f), url])
        data = f.read_bytes()
        if hashlib.sha256(data).hexdigest() != audio["sha256"]:
            raise RuntimeError("the publisher's file is not the file the timings were made on")
        pos, t, end, length = frame_table(f)
        sound = decode(f)
        points = make_points(pos, t, sound, starts)
        offs, shift = prove(data, points, end, sound)
    # many encoders put 25 ms of nothing at the start of a file, and players leave it out: the timings do not count it either
    points = [[max(0, ms + shift), b, q] for ms, b, q in points]
    points = [x for k, x in enumerate(points) if not k or x[0] > points[k - 1][0]]
    return dict(jump="table", end=[round(length * 1000) + shift, int(end)], points=points), offs


# ---------------------------------------------------------------- the job
def main():
    p = argparse.ArgumentParser()
    p.add_argument("--only")
    p.add_argument("--redo", action="store_true")
    p.add_argument("--threads", type=int, default=4)
    a = p.parse_args()
    OUT.mkdir(exist_ok=True)
    failed = 0
    for r in json.loads((ROOT / "v1" / "recordings.json").read_text("utf-8"))["recordings"]:
        rid, out = r["id"], OUT / f"{r['id']}.json"
        have = json.loads(out.read_text("utf-8")) if out.exists() else {}
        want = [x for x in (a.only or "").split(",") if x == rid or x.startswith(rid + "/")]
        if a.only and not want:
            continue
        nums = {int(x.split("/")[1]) for x in want if "/" in x}
        todo = [s for s in json.loads((ROOT / "v1" / "recordings" / f"{rid}.json").read_text("utf-8"))["surahs"]
                if (not nums or s["surah"] in nums) and (a.redo or have.get(str(s["surah"]), {}).get("sha256") != s["audio"]["sha256"])]
        if not todo:
            continue

        def scan(s):
            try:
                return s, is_constant(s["audio"]["url"], s["audio"]["bytes"])
            except Exception as e:
                return s, e
        with cf.ThreadPoolExecutor(a.threads) as ex:
            looked = list(ex.map(scan, todo))
        for s, res in looked:
            n, au = s["surah"], s["audio"]
            try:
                if isinstance(res, Exception):
                    raise res
                if res is None:                                                  # nobody can jump in this file without all of it
                    have[str(n)] = dict(sha256=au["sha256"], byte_ranges=False)
                    save(out, have)
                    continue
                ok, why, cors = res
                if ok:
                    e = dict(jump="plain")
                else:
                    t = json.loads((ROOT / "v1" / "recordings" / rid / "surahs" / f"{n}.json").read_text("utf-8"))
                    e, offs = make_table(au["url"], au, [min([x["start"]] + [w[1] for w in x["words"][:1]]) for x in t["ayahs"]])
                    e["why"] = why
                    print(f"{rid}/{n}: table, {len(e['points'])} places ({why}); pieces off by {min(offs)} to {max(offs)} s", flush=True)
                if not cors:
                    e["cross_origin"] = False
                have[str(n)] = dict(sha256=au["sha256"], **e)
            except Exception as err:
                failed += 1
                have.pop(str(n), None)
                print(f"{rid}/{n}: NOT CHECKED: {err}", flush=True)
            save(out, have)
        c = [v.get("jump") for v in have.values()]
        print(f"{rid}: {c.count('plain')} plain, {c.count('table')} with a table", flush=True)
    return 1 if failed else 0


def save(out, have):
    tmp = out.with_suffix(".tmp")
    # one line per surah, so that a change shows as one line
    tmp.write_text("{\n" + ",\n".join(f'"{k}": ' + json.dumps(have[k], separators=(",", ":")) for k in sorted(have, key=int)) + "\n}\n", "utf-8", newline="\n")
    os.replace(tmp, out)


if __name__ == "__main__":
    sys.exit(main())
