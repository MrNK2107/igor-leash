# Brief 57: video card polish — organ diagram animation and numbers that cannot go stale

You are Kiro in the `kiroween` repo, branch `frankenstein`. Read `video/README.md`, `video/cards/`, the card render script, `video/tools/edit.py` and `docs/video-script.md` (Kiro run 54 built them, commit d9a5c40).

Fix:
1. **Organ diagram animation.** In the 0:19.7-0:29.2 cut (`organs_01 .. organs_10`), frame `organs_0x` at about 0:20 shows a single tall, narrow card ("SPINE · one seeded world file") alone in the middle of an empty frame, with its text rotated vertically. It reads as broken. Redesign the sequence so every frame looks finished: the full ten-organ layout is visible from the first frame (dimmed), and each step lights up one organ with its technology and a stitch line to the centre ("Leash"), ending on all ten lit. Horizontal text only, 1920 × 1080, PACT console palette, legible on a phone screen (minimum ~28 px body text).
2. **Numbers that cannot go stale.** The Built-with-Kiro card hard-codes counts (tests 1,089, ROS tests 260, Kiro runs 53, ...). Make the card render script read them at render time: unit/component and property test counts from a fresh `npx vitest run --reporter=json --outputFile=<tmp>` (or the same source `scripts/check-doc-numbers.mjs` uses), the ROS test count from the latest colcon result (`wsl -d Ubuntu-24.04 -- bash -lc 'cat ~/.cache/igor/build/*/pytest.xml'` summed, or a `--ros-tests N` flag), Kiro run count from `LOG.md` headings, mutants from `docs/mutation-report.md`, specs/steering/hooks/agents from `.kiro/`. If a source is missing the script fails loudly rather than printing a stale number. The narration segment that says the test counts must match: if it differs from the fresh counts, print a clear warning listing the segment to update.
3. Re-render the cards and the review cut (`python video/tools/edit.py`); extract frames at 0:20, 0:24, 0:28 and the Kiro card, look at them, and fix anything that looks unfinished.

Rules:
- Edit only `video/` (and `docs/video-script.md` if a number in the narration is wrong). Do not touch `apps/`, `ros/`, `deploy/`, `packages/`. A live Gazebo sim and a Kiro red-team session are running in WSL: do not start or stop anything there, and do not run `ros:*` scripts.
- One Chrome at a time, free RAM ≥ 2 GB.
- Do not commit. Append (at the end only) a dated `LOG.md` section "Kiro run 57 (Sonnet 5.5): video card polish".
- Finish with a short report.
