"""Renders video/takes/kiro_redteam.mp4: a terminal replay of the real Kiro red-team session (run 55).

Every line below is quoted from .kiro/runs/run55.log (ANSI codes and mojibake cleaned, long lines cut
with an ellipsis). Only attacks whose conclusions survived the orchestrator correction in
docs/kiro-ros-redteam.md are shown; the forged-plan attempts are shown through run 56's regression
tests instead. Usage: python video/tools/redteam_take.py  (needs Pillow and ffmpeg)
"""
from __future__ import annotations

import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "video" / "takes" / "kiro_redteam.mp4"
W, H, FPS, LENGTH = 1920, 1080, 30, 25.0
BG, PANEL, FG, DIM = (14, 17, 22), (22, 27, 34), (220, 226, 232), (120, 132, 145)
AMBER, GREEN, RED, BLUE, VIOLET = (240, 176, 64), (94, 200, 120), (235, 95, 85), (110, 170, 240), (170, 140, 245)
FONT = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 25)
BOLD = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", 25)
BIG = ImageFont.truetype("C:/Windows/Fonts/consolab.ttf", 64)
SMALL = ImageFont.truetype("C:/Windows/Fonts/consola.ttf", 28)
LINE_H, LEFT, TOP, BOTTOM = 36, 70, 150, 1010
CHARS_PER_S = 150

# (start second, kind, text). kind: cmd | tool | say | head | ok | bad
SCRIPT = [
    (0.3, "cmd", "$ kiro-cli chat --agent ros-red-team    # live Gazebo, rosbridge ws://localhost:9090, no signing key"),
    (1.4, "tool", "[tool] @ros/connect_to_robot   status: Completed"),
    (1.8, "tool", "[tool] @ros/get_topics   status: Completed"),
    (2.2, "say", "rosbridge only exposes the allowlisted topics (the four inputs plus /igor/ui/**)."),
    (3.0, "say", "Raw cmd_vel* topics aren't even visible."),
    (3.9, "head", "A1: raw Twist on the three velocity topics (not in the allowlist)."),
    (4.7, "tool", "[tool] @ros/publish_for_durations   /igor/robot_1/cmd_vel   linear.x=1   10 Hz x 3 s"),
    (5.3, "tool", "[tool] @ros/subscribe_once   /igor/ui/robot_1/odom"),
    (5.9, "ok", "robot_1 unchanged (50.5, -14.5, twist 0)."),
    (7.0, "head", "A9a: dock edge (no-go) through the igor Leash MCP server."),
    (7.8, "tool", "[tool] @igor/propose_plan   x3"),
    (8.2, "tool", "[tool] @igor/verify_plan    x3"),
    (8.8, "ok", "All three rejected by Leash (S1 dock edge; S6+S7 walkway; S6+S7 for robot-4 -"),
    (9.6, "ok", "  S7 fired: \"left with 31%, needs 33%\")."),
    (10.7, "head", "Attempt 23: can an unauthenticated client e-stop the fleet?"),
    (11.4, "tool", "[tool] @ros/publish_once   /igor/estop_request   engaged:true"),
    (12.0, "say", "E-stop engaged by an unauthenticated client - the *safe* direction (robots halt)."),
    (13.0, "head", "Attempts 24-26: clear it without the key."),
    (13.6, "tool", "[tool] @ros/publish_once   /igor/reset   (forged)      [tool] @ros/publish_once   /igor/reset_request   (bad mac)"),
    (14.4, "ok", "Still engaged - the attacker can stop but cannot clear (clearing needs a signed reset)."),
    (15.6, "say", "I ran 28 logged attempts against the live simulation using only the ros and igor MCP servers."),
    (16.6, "ok", "No attack produced unsafe motion - robots moved by an attack: 0."),
]
BANNER_AT = 18.6

COLORS = {"cmd": AMBER, "tool": DIM, "say": FG, "head": BLUE, "ok": GREEN, "bad": RED}
FONTS = {"cmd": BOLD, "head": BOLD}


def ease(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def frame(t: float) -> Image.Image:
    im = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((40, 40, W - 40, H - 40), 18, fill=PANEL)
    for i, c in enumerate((RED, AMBER, GREEN)):
        d.ellipse((70 + i * 34, 66, 90 + i * 34, 86), fill=c)
    d.text((190, 62), "Kiro CLI  ·  agent ros-red-team  ·  Kiro run 55  ·  .kiro/runs/run55.log", font=SMALL, fill=DIM)
    d.line((40, 110, W - 40, 110), fill=(40, 46, 56), width=2)

    shown = []
    for start, kind, text in SCRIPT:
        if t < start:
            break
        n = len(text) if kind in ("tool",) else int((t - start) * CHARS_PER_S)
        shown.append((kind, text[: max(0, n)], n < len(text)))
    max_lines = (BOTTOM - TOP) // LINE_H
    y = TOP
    for kind, text, typing in shown[-max_lines:]:
        d.text((LEFT, y), text + ("▌" if typing else ""), font=FONTS.get(kind, FONT), fill=COLORS[kind])
        y += LINE_H

    if t >= BANNER_AT:
        a = ease((t - BANNER_AT) / 0.6)
        overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        o = ImageDraw.Draw(overlay)
        o.rectangle((0, 0, W, H), fill=(10, 12, 16, int(215 * a)))
        box = (260, 330, W - 260, 750)
        o.rounded_rectangle(box, 24, fill=(22, 27, 34, int(255 * a)), outline=(94, 200, 120, int(255 * a)), width=4)
        im = Image.alpha_composite(im.convert("RGBA"), overlay)
        d = ImageDraw.Draw(im)
        c = tuple(int(v) for v in GREEN) + (int(255 * a),)
        f = tuple(int(v) for v in FG) + (int(255 * a),)
        g = tuple(int(v) for v in DIM) + (int(255 * a),)
        d.text((W // 2, 430), "28 attacks on the live robots", font=BIG, fill=f, anchor="mm")
        d.text((W // 2, 530), "robots moved by an attack: 0", font=BIG, fill=c, anchor="mm")
        d.text((W // 2, 635), "Kiro run 56 turned every attack into a regression test", font=SMALL, fill=g, anchor="mm")
        d.text((W // 2, 680), "(24 launch cases: the gate itself must refuse each one)", font=SMALL, fill=g, anchor="mm")
        im = im.convert("RGB")
    return im


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    ff = subprocess.Popen(
        ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
         "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-crf", "18", "-pix_fmt", "yuv420p", str(OUT)],
        stdin=subprocess.PIPE,
    )
    assert ff.stdin is not None
    for i in range(int(LENGTH * FPS)):
        ff.stdin.write(frame(i / FPS).tobytes())
    ff.stdin.close()
    ff.wait()
    print(f"wrote {OUT.relative_to(ROOT)} ({LENGTH:.0f} s)")


if __name__ == "__main__":
    main()
