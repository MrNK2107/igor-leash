"""
Transcribes each voice-over clip back with ElevenLabs speech-to-text (scribe_v1) and compares it with
the script, word by word. Numbers are compared as words ("twenty-six" and "26" both count), so only
real mispronunciations or dropped words show up. Keys as in tts.py (never printed).
    python video/tools/stt_check.py [--only s3_browser]
Exit code 1 when a segment matches below --min (default 0.9). Writes video/audio/vo/stt.json.
"""
import argparse
import difflib
import json
import pathlib
import re
import sys

import requests

from tts import keys, quota_error

V = pathlib.Path(__file__).resolve().parents[1]
VO = V / "audio" / "vo"

ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split()
TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()


def spell(n):
    """Integer to words the way the script writes them ("one thousand and eighty nine")."""
    if n < 20:
        return ONES[n]
    if n < 100:
        return TENS[n // 10] + ("" if n % 10 == 0 else " " + ONES[n % 10])
    if n < 1000:
        rest = n % 100
        return ONES[n // 100] + " hundred" + ("" if rest == 0 else " " + spell(rest))
    rest = n % 1000
    return spell(n // 1000) + " thousand" + ("" if rest == 0 else " " + spell(rest))


def words(s):
    s = s.lower().replace("-", " ").replace(",", "")
    s = re.sub(r"\d+", lambda m: " " + spell(int(m.group())) + " ", s)
    ws = re.findall(r"[a-z0-9]+", s)
    # "a hundred" / "one hundred" and "and" are read either way
    return [w for w in ws if w not in ("and", "a", "one")] or ws


def stt(path, key):
    with path.open("rb") as f:
        return requests.post("https://api.elevenlabs.io/v1/speech-to-text", headers={"xi-api-key": key},
                             data={"model_id": "scribe_v1"}, files={"file": (path.name, f, "audio/mpeg")}, timeout=180)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--min", type=float, default=0.9)
    a = ap.parse_args()
    cfg = json.loads((V / "script" / "narration.json").read_text(encoding="utf-8"))
    ks, k = keys(), 0
    report, worst = {}, 1.0
    for seg in cfg["segments"]:
        if a.only and seg["id"] != a.only:
            continue
        p = VO / f'{seg["id"]}.mp3'
        while True:
            if k >= len(ks):
                sys.exit("every key refused speech-to-text")
            r = stt(p, ks[k])
            if r.ok:
                break
            if quota_error(r):
                k += 1
                continue
            sys.exit(f'{seg["id"]}: STT HTTP {r.status_code} {r.text[:200]}')
        heard = r.json()["text"]
        x, y = words(seg["text"]), words(heard)
        sm = difflib.SequenceMatcher(None, x, y)
        diffs = [f"{op}: {' '.join(x[i1:i2])!r} -> {' '.join(y[j1:j2])!r}"
                 for op, i1, i2, j1, j2 in sm.get_opcodes() if op != "equal"]
        report[seg["id"]] = {"match": round(sm.ratio(), 3), "heard": heard, "diffs": diffs}
        worst = min(worst, sm.ratio())
        print(f'{seg["id"]:<12} match {sm.ratio():.3f}', "; ".join(diffs[:5]))
    (VO / "stt.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(f"worst match {worst:.3f}")
    sys.exit(0 if worst >= a.min else 1)


if __name__ == "__main__":
    main()
