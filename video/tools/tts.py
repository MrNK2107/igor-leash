"""
Voice-over for the Leash x IGOR video: one MP3 per segment of video/script/narration.json, with ElevenLabs.

Voice "Chris" (premade, voice_id iP95p4xoKVk53GoZ742B), model eleven_multilingual_v2, settings from
narration.json. Keys come from ~/.secrets/elevenlabs.key, one per line. A key is never printed or logged:
keys are named by their position only ("key 2"). On a quota or auth error the next key is tried.

A segment is regenerated only when its text, voice, model or settings change (a .hash sidecar), so a
re-run costs nothing for unchanged lines. Writes video/audio/vo/<id>.mp3 and durations.json.
    python video/tools/tts.py [--only s3_browser] [--dry-run]
"""
import argparse
import hashlib
import json
import pathlib
import subprocess
import sys

import requests

V = pathlib.Path(__file__).resolve().parents[1]
OUT = V / "audio" / "vo"
API = "https://api.elevenlabs.io/v1"
KEY_FILE = pathlib.Path.home() / ".secrets" / "elevenlabs.key"
MAX_CHARS = 3000


def keys():
    if not KEY_FILE.exists():
        sys.exit(f"no key file at {KEY_FILE}")
    lines = KEY_FILE.read_text(encoding="utf-8-sig").splitlines()
    ks = [ln.strip() for ln in lines if ln.strip() and not ln.strip().startswith("#")]
    if not ks:
        sys.exit("the key file has no keys")
    return ks


def remaining(key):
    """Characters left on a key, or None when the subscription endpoint is not allowed for it."""
    try:
        r = requests.get(f"{API}/user/subscription", headers={"xi-api-key": key}, timeout=30)
        if r.ok:
            d = r.json()
            return d["character_limit"] - d["character_count"]
    except requests.RequestException:
        pass
    return None


def seg_hash(cfg, text):
    s = json.dumps(cfg["voice_settings"], sort_keys=True)
    return hashlib.sha256(f'{cfg["voice_id"]}|{cfg["model_id"]}|{s}|{text}'.encode()).hexdigest()


def synth(key, cfg, text):
    r = requests.post(
        f'{API}/text-to-speech/{cfg["voice_id"]}?output_format=mp3_44100_128',
        headers={"xi-api-key": key, "Content-Type": "application/json", "Accept": "audio/mpeg"},
        json={"text": text, "model_id": cfg["model_id"], "voice_settings": cfg["voice_settings"]},
        timeout=180,
    )
    return r


def duration(p):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                         capture_output=True, text=True).stdout.strip()
    return float(out or 0)


def quota_error(r):
    body = r.text[:400].lower()
    return r.status_code in (401, 402, 429) or "quota" in body or "credits" in body or "limit" in body


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    ap.add_argument("--dry-run", action="store_true", help="count characters and list stale segments only")
    a = ap.parse_args()
    cfg = json.loads((V / "script" / "narration.json").read_text(encoding="utf-8"))
    total = sum(len(s["text"]) for s in cfg["segments"])
    print(f"{len(cfg['segments'])} segments, {total} characters (limit {MAX_CHARS})")
    if total > MAX_CHARS:
        sys.exit("the narration is over the character budget")
    OUT.mkdir(parents=True, exist_ok=True)
    todo = []
    for seg in cfg["segments"]:
        dest, tag = OUT / f'{seg["id"]}.mp3', OUT / f'{seg["id"]}.hash'
        fresh = dest.exists() and tag.exists() and tag.read_text() == seg_hash(cfg, seg["text"])
        if (a.only is None or seg["id"] == a.only) and not fresh:
            todo.append(seg)
    print("to generate:", [s["id"] for s in todo] or "nothing", f'({sum(len(s["text"]) for s in todo)} characters)')
    if a.dry_run or not todo:
        write_durations(cfg)
        return
    ks = keys()
    left = [remaining(k) for k in ks]
    print("keys:", len(ks), "characters left:", ["?" if n is None else n for n in left])
    i = 0
    for seg in todo:
        sid, text = seg["id"], seg["text"]
        while True:
            if i >= len(ks):
                sys.exit(f"{sid}: every key is out of quota or refused")
            if left[i] is not None and left[i] < len(text) + 10:
                i += 1
                continue
            try:
                r = synth(ks[i], cfg, text)
            except requests.RequestException as e:
                sys.exit(f"{sid}: request failed ({type(e).__name__})")
            if r.ok and r.headers.get("content-type", "").startswith("audio"):
                break
            if quota_error(r):
                print(f"{sid}: key {i + 1} refused (HTTP {r.status_code}), trying the next key")
                i += 1
                continue
            sys.exit(f"{sid}: HTTP {r.status_code} {r.text[:200]}")
        (OUT / f"{sid}.mp3").write_bytes(r.content)
        (OUT / f"{sid}.hash").write_text(seg_hash(cfg, text))
        if left[i] is not None:
            left[i] -= len(text)
        print(f"{sid}: {len(text)} chars, key {i + 1}, {duration(OUT / f'{sid}.mp3'):.2f} s")
    write_durations(cfg)


def write_durations(cfg):
    d = {s["id"]: round(duration(OUT / f'{s["id"]}.mp3'), 3) for s in cfg["segments"] if (OUT / f'{s["id"]}.mp3').exists()}
    (OUT / "durations.json").write_text(json.dumps(d, indent=1))
    print("total voice:", round(sum(d.values()), 1), "s")


if __name__ == "__main__":
    main()
