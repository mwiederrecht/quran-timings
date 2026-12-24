"""Daily publish job for the Quran Timings Library (Windows task "QuranTimingsPublish").

Runs hidden (pythonw), every 6 hours:
  1. node sync/sync.mjs: copy newly published, gate-passed recordings from the alignment repo
     (C:/Development/tajweed-reciter-timings, read only, committed state only) into v1/
     then sync/jumps.py: check whether a player can jump in the audio files that are new, and sync again if so
  2. if anything changed: commit and push to github.com/mwiederrecht/quran-timings
  3. build and deploy quran.software on the Mac (ssh imac; the PC only orchestrates)
  4. make the bulk zips and a GitHub release "data-YYYY-MM-DD-HHMM" (keeps the newest 10)
  5. check the live index.json shows the new source commit

    pythonw C:/Development/quran-timings/sync/publish.py            (normal run)
    python  C:/Development/quran-timings/sync/publish.py --force    (deploy even if nothing changed)
    python  C:/Development/quran-timings/sync/publish.py --dry-run  (sync check only, writes nothing)

Log: C:/Development/quran-timings/logs/publish.log. Secrets are read with the AGENTS helper
("Cloudflare API token - big useful") and `gh auth token --user mwiederrecht`; they are passed to
child processes through the environment or stdin only.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LOG = ROOT / "logs" / "publish.log"
LOCK = ROOT / "logs" / "publish.lock"
MAC_DIR = "~/AgentJobs/timings-library"
LIVE = os.environ.get("QT_LIVE", "https://quran.software/timings/v1/index.json")
NOWIN = 0x08000000 if os.name == "nt" else 0  # CREATE_NO_WINDOW: no console pops up
sys.path.insert(0, r"C:\Users\Owner\Scripts\secrets")


def log(msg):
    LOG.parent.mkdir(exist_ok=True)
    line = f"{datetime.now(timezone.utc):%Y-%m-%d %H:%M:%S}Z {msg}"
    with LOG.open("a", encoding="utf-8") as f:
        f.write(line + "\n")
    if sys.stdout:
        try:
            print(line)
        except Exception:
            pass


def run(args, env=None, input=None, check=True, cwd=ROOT, timeout=1800):
    r = subprocess.run(args, cwd=cwd, env={**os.environ, **(env or {})}, input=input, capture_output=True,
                       text=True, encoding="utf-8", errors="replace", creationflags=NOWIN, timeout=timeout)
    if check and r.returncode:
        raise RuntimeError(f"{args[0]} {args[1] if len(args) > 1 else ''} failed ({r.returncode}): {(r.stderr or r.stdout)[-600:]}")
    return r


def gh_token():
    return run(["gh", "auth", "token", "--user", "mwiederrecht"]).stdout.strip()


def live_request():
    # Cloudflare refuses Python's own user agent (403)
    return urllib.request.Request(LIVE + f"?t={int(time.time())}", headers={"User-Agent": "quran-timings-publisher"})


def main():
    force, dry = "--force" in sys.argv, "--dry-run" in sys.argv
    if LOCK.exists() and time.time() - LOCK.stat().st_mtime < 3 * 3600:
        log("another run holds the lock; stopping")
        return
    LOCK.parent.mkdir(exist_ok=True)
    LOCK.write_text(str(os.getpid()))
    try:
        res = run(["node", "sync/sync.mjs"] + (["--dry-run"] if dry else []))
        summary = json.loads(res.stdout.strip().splitlines()[-1])
        if not dry:
            # new audio files: can a player jump in them? (a failure here never holds the timings back)
            try:
                before = {f: f.read_bytes() for f in (ROOT / "sync" / "jumps").glob("*.json")}
                j = run([sys.executable.replace("pythonw", "python"), "sync/jumps.py"], check=False, timeout=2 * 3600)
                if j.stdout.strip() or j.returncode:
                    log("jumps: " + " | ".join((j.stdout + j.stderr).strip().splitlines()[-6:]))
                if before != {f: f.read_bytes() for f in (ROOT / "sync" / "jumps").glob("*.json")}:
                    again = json.loads(run(["node", "sync/sync.mjs"]).stdout.strip().splitlines()[-1])
                    summary = {**again, "changes": summary["changes"] + again["changes"], "removed": summary["removed"]}
            except Exception as e:
                log(f"jumps: {e}")
        log(f"sync: {summary}")
        # A failed upload must not wait for the next new recording: compare with what is live, not only with the last sync.
        try:
            behind = json.load(urllib.request.urlopen(live_request(), timeout=30)).get("counts", {}).get("recordings", 0) != summary["recordings"]
        except Exception as e:
            log(f"live check before publishing: {e}")
            behind = False
        if dry or (not summary["changes"] and not summary["removed"] and not behind and not force):
            return

        tok = gh_token()
        genv = {"QT_GH": tok, "GIT_TERMINAL_PROMPT": "0"}
        helper = ["-c", "credential.helper=", "-c", "credential.helper=!f(){ echo username=mwiederrecht; echo password=$QT_GH; }; f"]
        run(["git", "add", "v1", "sync/jumps", "CHANGELOG.md"])
        if run(["git", "diff", "--cached", "--quiet"], check=False).returncode:
            msg = f"Data: {summary['changes']} recording(s) updated (source {summary['source']})"
            run(["git", "commit", "-q", "-m", msg + "\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"])
        run(["git", *helper, "push", "-q", "origin", "HEAD:main"], env=genv, timeout=900)
        head = run(["git", "rev-parse", "--short", "HEAD"]).stdout.strip()
        log(f"pushed {head}")

        # build + deploy on the Mac
        bundle = ROOT / "logs" / "qt.bundle"
        run(["git", "bundle", "create", str(bundle), "main"])
        run(["scp", "-q", "-o", "BatchMode=yes", str(bundle), f"imac:{MAC_DIR.replace('~/', '')}/qt.bundle"], timeout=900)
        run(["ssh", "-o", "BatchMode=yes", "imac", f"cd {MAC_DIR}/repo && git pull -q ../qt.bundle main"])
        from get_secret import get_secret
        cf = get_secret("Cloudflare API token - big useful")
        out = run(["ssh", "-o", "BatchMode=yes", "imac", f"zsh {MAC_DIR}/repo/scripts/mac-deploy.sh main"],
                  input=cf + "\n", timeout=1800).stdout
        log("deploy: " + " | ".join(l.strip() for l in out.splitlines() if "Deployment" in l or "dist:" in l))

        # bulk downloads
        run(["node", "scripts/release.mjs"])
        tag = f"data-{datetime.now(timezone.utc):%Y-%m-%d-%H%M}"
        zips = sorted(str(p) for p in (ROOT / "release").glob("*.zip"))
        notes = (ROOT / "CHANGELOG.md").read_text("utf-8").split("\n## ")[1].split("\n", 1)[1].strip() if (ROOT / "CHANGELOG.md").exists() else ""
        henv = {"GH_TOKEN": tok}
        run(["gh", "release", "create", tag, *zips, "--repo", "mwiederrecht/quran-timings", "--title",
             f"Data {tag[5:15]}", "--notes", f"Timings data as of {tag[5:]}.\n\n{notes}\n\nCC BY 4.0. Format: https://quran.software/timings/api/",
             "--latest"], env=henv, timeout=3600)
        rel = json.loads(run(["gh", "release", "list", "--repo", "mwiederrecht/quran-timings", "--limit", "100", "--json", "tagName,createdAt"], env=henv).stdout)
        data = sorted((r for r in rel if r["tagName"].startswith("data-")), key=lambda r: r["createdAt"], reverse=True)
        for r in data[10:]:
            run(["gh", "release", "delete", r["tagName"], "--repo", "mwiederrecht/quran-timings", "--yes", "--cleanup-tag"], env=henv, check=False)
        log(f"release {tag}: {len(zips)} zips")

        # verify live
        for _ in range(14):  # the API's edge copy lives up to 5 minutes
            try:
                live = json.load(urllib.request.urlopen(live_request(), timeout=30))
                if live.get("source_commit", "")[:7] == summary["source"]:
                    log(f"live OK: {live['counts']}")
                    break
            except Exception as e:
                log(f"live check: {e}")
            time.sleep(30)
        else:
            log("WARNING: live index.json does not show the new data yet")
    except Exception as e:
        log(f"FAILED: {e}")
        raise
    finally:
        LOCK.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
