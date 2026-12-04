"""
Assembles the Leash x IGOR demo video: cards, takes and voice-over into video/out/leash-igor.mp4
(1920 x 1080, 30 fps, H.264 + AAC, at most 3:00) with captions burned in from the narration.

Inputs (see video/README.md for the render order):
  video/cards/png/*.png          tools/render_cards.mjs
  video/takes/browser_*.mp4      tools/rec/takes.mjs (plus <take>.marks.json: named moments in the take)
  video/takes/landing.mp4        tools/rec/takes.mjs landing
  video/takes/gazebo_*.mp4,      filmed later on the ROS side (script/slots.json). Until a file exists its
  video/takes/kiro_redteam.mp4   slot shows the labelled placeholder card ph_<name>.png, so the cut is reviewable.
  video/audio/vo/<id>.mp3        tools/tts.py

Outputs: out/leash-igor.mp4, out/captions.ass, out/timeline.txt (segment, start, end, source).
Each part is rendered once to out/parts/ and cached by its recipe and its inputs' modification times.
    python video/tools/edit.py [--no-captions]
"""
import argparse
import hashlib
import json
import pathlib
import re
import subprocess
import sys

V = pathlib.Path(__file__).resolve().parents[1]
OUT = V / "out"
PARTS = OUT / "parts"
TAKES = V / "takes"
CARDS = V / "cards" / "png"
VO = V / "audio" / "vo"
FPS = 30
W, H = 1920, 1080
LIMIT = 180.0
ENC = ["-c:v", "h264_nvenc", "-preset", "p5", "-cq", "18", "-pix_fmt", "yuv420p", "-r", str(FPS)]


def ff(args, cwd=None):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y"] + args, capture_output=True, text=True, cwd=cwd)
    if r.returncode:
        sys.exit("ffmpeg failed:\n" + " ".join(map(str, args)) + "\n" + r.stderr[-2500:])


def dur(p):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(p)],
                         capture_output=True, text=True).stdout.strip()
    try:
        return float(out)
    except ValueError:
        return 0.0


def marks(take):
    p = TAKES / take.replace(".mp4", ".marks.json")
    return json.loads(p.read_text()) if p.exists() else {}


def m(take, name, default):
    return float(marks(take).get(name, default))


# ---- parts ---------------------------------------------------------------------------------------------------
# card(png, L) | cards([(png, L)]) | clip(take, a, L) | slot(file, L) | split(left_part, right_part)
# Optional on any part: "bug" (a transparent PNG laid over the whole part), "fade" ("in", "out", "both").
def card(png, length, **kw):
    return dict(kind="card", png=f"{png}.png", length=length, **kw)


def cards(seq, **kw):
    return dict(kind="cards", seq=[(f"{p}.png", l) for p, l in seq], length=round(sum(l for _, l in seq), 3), **kw)


def clip(take, start, length, **kw):
    return dict(kind="clip", file=take, start=max(0.0, round(start, 3)), length=length, **kw)


def slot(file, length, **kw):
    """A take filmed later; until it exists, its labelled placeholder card."""
    if (TAKES / file).exists():
        return dict(clip(file, 0.0, length, **kw), slot=file)
    return dict(card(f"ph_{file[:-4]}", length, **kw), slot=file, pending=True)


def split(left, right, length, **kw):
    return dict(kind="split", left=left, right=right, length=length, **kw)


def beats():
    r, a, rec = "browser_reject.mp4", "browser_approve.mp4", "browser_recording.mp4"
    organs = [(f"organs_{n:02d}", 0.8) for n in range(1, 10)] + [("organs_10", 2.3)]
    twin_right = clip(rec, m(rec, "ticks", 1.0) + 1.6, 15.0)  # the recorded aisle H run, three ticks on screen
    twin = (split(slot("gazebo_twin.mp4", 15.0), twin_right, 15.0) if (TAKES / "gazebo_twin.mp4").exists()
            else slot("gazebo_twin.mp4", 15.0))
    return [
        dict(id="leashoff", title="Leash off (cold open)", vo=("s1_leashoff", 0.8),
             parts=[slot("gazebo_leashoff.mp4", 15.0, fade="out")]),
        dict(id="title", title="Title + organ diagram", vo=("s2_title", 0.7),
             parts=[card("title", 4.7, fade="in"), cards(organs, fade="out")]),
        dict(id="browser", title="Browser: S1 rejected, aisle H approved", vo=("s3_browser", 3.2),
             parts=[clip(r, m(r, "type", 2.5) - 0.3, 12.0, bug="bug_browser", fade="in"),
                    clip(a, m(a, "chip", 1.0) - 0.4, 13.0, bug="bug_browser", fade="out")]),
        dict(id="twin", title="Gazebo + browser twin, pallet drop", vo=("s4_twin", 0.5),
             parts=[dict(twin, fade="in"), slot("gazebo_pallet.mp4", 15.0, fade="out")]),
        dict(id="teleop", title="Leashed teleop + e-stop", vo=("s5_teleop", 0.5),
             parts=[slot("gazebo_teleop_estop.mp4", 20.0, fade="both")]),
        dict(id="redteam", title="Kiro red team over ROS MCP", vo=("s6_redteam", 0.6),
             parts=[slot("kiro_redteam.mp4", 25.0, fade="both")]),
        dict(id="memory", title="Memory: Gazebo recording in the browser + Foxglove", vo=("s7_memory", 0.5),
             parts=[clip(rec, m(rec, "pallet", 9.0) + 1.0, 4.0, bug="bug_recording", fade="in"),
                    clip(rec, m(rec, "estop", 16.0) + 0.6, 4.5, bug="bug_recording"),
                    clip(rec, m(rec, "foxglove", 22.0) - 0.3, 3.0, bug="bug_recording"),
                    clip("landing.mp4", m("landing.mp4", "scroll", 2.0) - 1.0, 3.5, bug="bug_landing", fade="out")]),
        dict(id="kiro", title="Built with Kiro", vo=("s8_kiro", 0.5),
             parts=[card("kiro", 20.0, fade="both", push=True)]),
        dict(id="end", title="End card", vo=("s9_end", 0.5),
             parts=[card("end", 6.5, fade="in")]),
    ]


def stamp(o):
    if isinstance(o, str) and o.endswith((".png", ".mp4")):
        for base in (CARDS, TAKES):
            p = base / o
            if p.exists():
                return f"{o}@{p.stat().st_mtime_ns}"
    return str(o)


def fades(length, fade):
    f = []
    if fade in ("in", "both"):
        f.append("fade=t=in:st=0:d=0.35")
    if fade in ("out", "both"):
        f.append(f"fade=t=out:st={length - 0.4:.3f}:d=0.4")
    return f


def video_chain(p, idx, w=W, h=H):
    """Inputs and a filter chain that turn part p into [v{idx}] at w x h, exactly p['length'] long."""
    L = p["length"]
    norm = f"scale={w}:{h}:flags=lanczos,fps={FPS},format=yuv420p,setsar=1"
    if p["kind"] == "card":
        ins = ["-loop", "1", "-framerate", str(FPS), "-t", f"{L}", "-i", str(CARDS / p["png"])]
        motion = []
        if p.get("push"):  # a slow 3 % push-in, so a long card is not a freeze frame
            motion = [f"scale=w='trunc({w}*(1+0.03*t/{L})/2)*2':h=-2:eval=frame", f"crop={w}:{h}"]
        return ins, [f"[{idx}:v]" + ",".join([norm] + motion + ["trim=duration=%.3f" % L, "setpts=PTS-STARTPTS"]) + f"[v{idx}]"], 1
    if p["kind"] == "cards":
        ins, chain = [], []
        for j, (png, l) in enumerate(p["seq"]):
            ins += ["-loop", "1", "-framerate", str(FPS), "-t", f"{l}", "-i", str(CARDS / png)]
            chain.append(f"[{idx + j}:v]{norm},trim=duration={l:.3f},setpts=PTS-STARTPTS[c{idx}_{j}]")
        n = len(p["seq"])
        chain.append("".join(f"[c{idx}_{j}]" for j in range(n)) + f"concat=n={n}:v=1:a=0[v{idx}]")
        return ins, chain, n
    if p["kind"] == "clip":
        src = TAKES / p["file"]
        if not src.exists():
            sys.exit(f"missing take {src}: record it first (video/README.md)")
        ins = ["-ss", f"{p['start']}", "-i", str(src)]
        # a take shorter than its slot holds its last frame
        return ins, [f"[{idx}:v]{norm},tpad=stop_mode=clone:stop_duration={L},trim=duration={L:.3f},setpts=PTS-STARTPTS[v{idx}]"], 1
    if p["kind"] == "split":
        li, lc, ln = video_chain(dict(p["left"], length=L), idx, 960, 540)
        ri, rc, rn = video_chain(dict(p["right"], length=L), idx + ln, 960, 540)
        k = idx + ln + rn
        ins = li + ri + ["-loop", "1", "-framerate", str(FPS), "-t", f"{L}", "-i", str(CARDS / "split_twin.png")]
        chain = lc + rc + [f"color=c=0x0b0d14:s={W}x{H}:r={FPS}:d={L:.3f}[bg{idx}]",
                           f"[bg{idx}][v{idx}]overlay=0:270[s{idx}a]", f"[s{idx}a][v{idx + ln}]overlay=960:270[s{idx}b]",
                           f"[s{idx}b][{k}:v]overlay=0:0:shortest=1[v{idx}]"]
        return ins, chain, ln + rn + 1
    raise ValueError(p["kind"])


def render_part(p, name):
    PARTS.mkdir(parents=True, exist_ok=True)
    names = re.findall(r'"([^"]+\.(?:png|mp4))"', json.dumps(p))
    if p.get("kind") == "split":
        names.append("split_twin.png")
    if p.get("bug"):
        names.append(f"{p['bug']}.png")
    recipe = json.dumps(p, sort_keys=True) + "|".join(stamp(x) for x in names)
    key = hashlib.sha256(recipe.encode()).hexdigest()[:12]
    out = PARTS / f"{name}_{key}.mp4"
    if out.exists():
        return out
    ins, chain, n = video_chain(p, 0)
    cur = "v0"
    if p.get("bug"):
        ins += ["-loop", "1", "-framerate", str(FPS), "-t", f"{p['length']}", "-i", str(CARDS / f"{p['bug']}.png")]
        chain.append(f"[{cur}][{n}:v]overlay=0:0:shortest=1[vb]")
        cur = "vb"
    fx = fades(p["length"], p.get("fade"))
    chain.append(f"[{cur}]" + ",".join(fx + ["format=yuv420p"]) + "[vo]")
    ff(ins + ["-filter_complex", ";".join(chain), "-map", "[vo]", "-t", f"{p['length']:.3f}"] + ENC + [str(out)])
    return out


# ---- captions -------------------------------------------------------------------------------------------------
# The voice-over spells numbers out so the voice reads them right; captions show the figures.
CAPTION_FIGURES = [
    ("One thousand one hundred and ten", "1,110"), ("a hundred and one", "101"), ("two hundred fifty-five", "255"),
    ("four hundred sixty-eight", "468"), ("eighty-six centimetres", "86 cm"), ("twenty-six", "26"),
    ("twenty-one", "21"), ("sixty-four", "64"), ("dock door three", "dock door 3"), ("robot one", "robot 1"),
]


def figures(text):
    for words_, fig in CAPTION_FIGURES:
        text = text.replace(words_, fig)
    return text


def chunks(text, maxlen=74):
    """Sentences, and long sentences split at a comma, colon or question mark near the middle."""
    out = []
    for s in [x.strip() for x in re.split(r"(?<=[.!?])\s+", text) if x.strip()]:
        while len(s) > maxlen:
            cuts = [mm.end() for mm in re.finditer(r"[,:;?]\s", s) if 18 < mm.end() < len(s) - 12]
            if not cuts:
                break
            c = min(cuts, key=lambda x: abs(x - len(s) / 2))
            out.append(s[:c].strip())
            s = s[c:].strip()
        out.append(s)
    return out


def ass_time(t):
    cs = int(round(t * 100))
    return f"{cs // 360000}:{cs // 6000 % 60:02d}:{cs // 100 % 60:02d}.{cs % 100:02d}"


def write_ass(cues, path):
    head = """[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,Segoe UI Semibold,44,&H00F0EEEE,&H00F0EEEE,&H38140D0B,&H00000000,0,0,0,0,100,100,0,0,3,14,0,2,240,240,150,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    lines = [f"Dialogue: 0,{ass_time(a)},{ass_time(b)},Cap,,0,0,0,,{t}" for a, b, t in cues]
    path.write_text(head + "\n".join(lines) + "\n", encoding="utf-8")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-captions", action="store_true")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    narr = {s["id"]: s["text"] for s in json.loads((V / "script" / "narration.json").read_text(encoding="utf-8"))["segments"]}
    files, timeline, cues, vo_in = [], [], [], []
    t = 0.0
    for b in beats():
        start = t
        for i, p in enumerate(b["parts"]):
            path = render_part(p, f"{b['id']}{i}")
            files.append(path)
            if p.get("pending"):
                src = f"PLACEHOLDER {p['slot']} (take pending)"
            elif p["kind"] == "split":
                src = f"split: {p['left'].get('slot', p['left'].get('file'))} | {p['right'].get('file')} @{p['right']['start']:.1f}s"
            elif p["kind"] == "clip":
                src = f"{p['file']} @{p['start']:.1f}-{p['start'] + p['length']:.1f}s"
            elif p["kind"] == "cards":
                src = "cards " + ", ".join(x[0][:-4] for x in p["seq"][:1]) + f" .. {p['seq'][-1][0][:-4]} ({len(p['seq'])} frames)"
            else:
                src = f"card {p['png'][:-4]}"
            timeline.append((b["id"], t, t + p["length"], src))
            t += p["length"]
        sid, off = b["vo"]
        mp3 = VO / f"{sid}.mp3"
        vlen = dur(mp3)
        if off + vlen > t - start - 0.25:
            print(f"warning: {b['id']}: voice {vlen:.1f} s + {off} s runs past the beat ({t - start:.1f} s)")
        vo_in.append((mp3, start + off))
        # captions: chunk by sentence, timed by character share of the clip
        parts_ = chunks(figures(narr[sid]))
        total = sum(len(x) for x in parts_) or 1
        ct = start + off
        for x in parts_:
            d = vlen * len(x) / total
            cues.append((ct, ct + d - 0.05, x))
            ct += d
        print(f"{b['id']:<9} {start:6.1f} - {t:6.1f} s   voice {sid} {vlen:4.1f} s")
    total_len = t
    if total_len > LIMIT:
        sys.exit(f"the cut is {total_len:.1f} s, over the {LIMIT:.0f} s limit")

    # one audio track: every voice clip at its absolute time, loudness-normalised once
    ains, mix = [], []
    for i, (mp3, at) in enumerate(vo_in):
        ains += ["-i", str(mp3)]
        ms = int(at * 1000)
        mix.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,adelay={ms}|{ms}[a{i}]")
    mix.append("".join(f"[a{i}]" for i in range(len(vo_in))) + f"amix=inputs={len(vo_in)}:normalize=0,apad,atrim=0:{total_len:.3f},"
               "loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000[a]")
    audio = OUT / "voice.m4a"
    ff(ains + ["-filter_complex", ";".join(mix), "-map", "[a]", "-c:a", "aac", "-b:a", "192k", str(audio)])

    lst = OUT / "concat.txt"
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in files), encoding="utf-8")
    write_ass(cues, OUT / "captions.ass")
    vf = "fps=30,format=yuv420p" + ("" if args.no_captions else ",subtitles=captions.ass")
    ff(["-f", "concat", "-safe", "0", "-i", "concat.txt", "-i", "voice.m4a", "-map", "0:v", "-map", "1:a", "-vf", vf,
        "-c:v", "libx264", "-preset", "medium", "-crf", "19", "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-t", f"{total_len:.3f}", "-movflags", "+faststart", "leash-igor.mp4"], cwd=OUT)

    rows = [f"{'segment':<10} {'start':>7} {'end':>7}  source"]
    rows += [f"{seg:<10} {mmss(a):>7} {mmss(b_):>7}  {src}" for seg, a, b_, src in timeline]
    pending = sorted({s for *_, s in timeline if s.startswith("PLACEHOLDER")})
    rows += ["", f"total {mmss(total_len)} ({total_len:.1f} s), limit 3:00", f"placeholders: {len(pending)}"]
    (OUT / "timeline.txt").write_text("\n".join(rows) + "\n", encoding="utf-8")
    print("\n".join(rows))
    print(f"wrote {OUT / 'leash-igor.mp4'} ({dur(OUT / 'leash-igor.mp4'):.1f} s)")


def mmss(t):
    return f"{int(t // 60)}:{t % 60:05.2f}"


if __name__ == "__main__":
    main()
