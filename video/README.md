# Leash × IGOR demo video

Everything needed to re-render the 2:50 demo video (`out/leash-igor.mp4`). Beat sheet and sources: [`docs/video-script.md`](../docs/video-script.md). Rendered media is not committed (see `.gitignore`).

| Path | What |
|---|---|
| `script/narration.json` | Voice-over text, one entry per segment. Voice: ElevenLabs premade "Chris", `eleven_multilingual_v2`. |
| `script/slots.json` | The takes filmed on the ROS side, with the beat each one fills. |
| `tools/tts.py` | Voice-over. Keys from `~/.secrets/elevenlabs.key` (one per line, never printed; the next key is tried on a quota error). Unchanged segments are not regenerated (`.hash` sidecars). `--dry-run` counts characters. |
| `tools/stt_check.py` | Transcribes every clip back (ElevenLabs speech-to-text) and diffs it with the script, word by word; numbers count either way. |
| `tools/rec/cdp.mjs` | Headless Chrome over CDP (no dependency): GPU WebGL at 1920 × 1080, a drawn cursor, eased mouse, typing, wheel zoom, and a screencast recorder resampled to 30 fps. |
| `tools/rec/takes.mjs` | The browser takes, from the real built site (no faked states). Writes `takes/<take>.mp4` and `takes/<take>.marks.json` (moments the edit cuts on). |
| `cards/cards.html`, `tools/render_cards.mjs` | Title, organ diagram (11 frames: all ten organs visible and dimmed, one lit per step, stitched to a LEASH hub), Built with Kiro, end card, placeholder cards, split-screen frame and source bugs, in the console palette. |
| `tools/card_stats.mjs` | The numbers on the Built-with-Kiro card, read at render time (fresh vitest run, colcon results in WSL, `LOG.md`, `docs/mutation-report.md`, `.kiro/`). A missing source stops the render. Warns when the voice-over figures in `narration.json` differ. |
| `tools/edit.py` | The edit: cards, takes and voice into `out/leash-igor.mp4` (H.264 + AAC, ≤ 3:00), captions burned in, `out/timeline.txt`. |

## Render order

Needs Node 22+, Python 3.12 with `requests`, ffmpeg with NVENC and libass, and Chrome or Edge.

```
npm run build:site                              # the site the takes are recorded from
node video/tools/rec/takes.mjs all              # reject, approve, recording, landing (starts vite preview on :4173 if needed)
python video/tools/tts.py                       # voice-over (only changed segments)
python video/tools/stt_check.py                 # every segment should match >= 0.9
node video/tools/render_cards.mjs               # LIVE_URL=... REPO_URL=... fill the end card
python video/tools/edit.py                      # out/leash-igor.mp4 + out/timeline.txt
```

One browser take runs at a time, and `takes.mjs` refuses to start with less than 2.5 GB of free RAM (Gazebo may be running in WSL).

## Takes filmed on the ROS side

Drop these into `video/takes/` and run `python video/tools/edit.py` again. Until a file exists, its slot shows a labelled "TAKE PENDING" card with the beat, so the whole cut can be reviewed now.

| File | Beat | Length used |
|---|---|---|
| `gazebo_leashoff.mp4` | 0:00-0:15 cold open, `make ros-leash-off-demo` | 15 s from 0:00 |
| `gazebo_twin.mp4` | 0:54-1:09, Gazebo half of the split screen (the browser half is the recording take) | 15 s from 0:00 |
| `gazebo_pallet.mp4` | 1:09-1:24, `ros:demo` beat 4 | 15 s from 0:00 |
| `gazebo_teleop_estop.mp4` | 1:24-1:44, beats 6 and 5 | 20 s from 0:00 |
| `kiro_redteam.mp4` | 1:44-2:09, the `ros-red-team` session | 25 s from 0:00 |

Each take is used from its first frame, so trim it to the beat before dropping it in (or change the `start` in `beats()` in `edit.py`). A take shorter than its slot holds its last frame. Any 16:9 size works; it is scaled to 1920 × 1080 (960 × 540 inside the split).
