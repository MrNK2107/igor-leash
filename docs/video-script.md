# Demo video script (target 2:50, hard limit 3:00)

The video follows `docs/frankenstein-plan.md` §5. It is narrated in first person by the builder (ElevenLabs voice "Chris"), with captions burned in. The pipeline that renders it is in [`video/`](../video/README.md); the voice-over text lives in `video/script/narration.json`, and this file is the beat sheet. The current cut is 2:50.7.

Browser takes are recorded from the real built site (`npm run build:site`, scripted mode and the Gazebo recording mode) by `video/tools/rec/takes.mjs`. The Gazebo and Kiro takes are filmed on the ROS side. Until they exist, their slots show a labelled placeholder card.

| # | Time | Beat | Source take | Voice-over |
|---|---|---|---|---|
| 1 | 0:00-0:15 | **Leash off.** The raw LLM plan runs in Gazebo with no leash, and robot 1 drives onto the dock edge at dock door 3. | `gazebo_leashoff.mp4` (pending; `make ros-leash-off-demo`) | "This is a language model driving a warehouse robot, with nothing checking it. I asked for dock door three, and it drove straight onto the dock edge, a no-go zone. This is what happens when you let a language model drive." |
| 2 | 0:15-0:29 | Title card ("Leash × IGOR: it's alive, and it's on a leash"), then the organ diagram builds one stitch at a time: spine first, then the nine organs. | cards `title`, `organs_01`..`organs_10` | "So I built a leash. IGOR is a robot fleet you command in plain English, and Leash checks every plan before anything moves. It's stitched from parts that shouldn't fit, all grown from one world file." |
| 3 | 0:29-0:54 | **Browser.** I type "Send robot 1 to dock door 3": REJECTED, the S1 sentence, the ring at the dock. Then I click "Clear aisle H...": APPROVED, the S1-S9 chips, playback with safety fields and tags, and a slow zoom onto robots 1 and 2. | `browser_reject.mp4`, `browser_approve.mp4` | "Same sentence, leash on. Rejected under rule S1: robot one would enter the dock edge at tick twenty-six, and the ring marks the exact spot. Nothing moves. Now a real job: clear aisle H with two robots. All nine rules pass, so it runs." |
| 4 | 0:54-1:24 | **Gazebo + browser twin.** Split screen: Gazebo on the left, the browser replay of the same run on the right, with the same URDF robots and safety fields. Then the pallet drop: the light goes amber, then red, and the robot stops short. | `gazebo_twin.mp4` (pending) + `browser_recording.mp4` in the split; `gazebo_pallet.mp4` (pending) | "Here's that plan on ROS 2, in Gazebo, with the browser twin beside it. Same robot file, same safety fields. A Python gate checks it again, and Z3 proves all four hundred sixty-eight path segments. Then I drop a pallet in robot one's way. The warning field slows it, the light goes amber, and the protective field stops it eighty-six centimetres short." |
| 5 | 1:24-1:44 | **Teleop + e-stop.** I drive robot 1 by hand towards the dock, and it stops at the line. Then E-STOP: all six robots freeze. A reset without a reason is refused. | `gazebo_teleop_estop.mp4` (pending) | "People are leashed too. When I drive robot one by hand towards the dock, it stops at the line. And when I press e-stop, all six robots stop in about a third of a second. A reset needs a reason, and it never restarts the old plan." |
| 6 | 1:44-2:09 | **Kiro red team.** The `ros-red-team` agent attacks the live robots over the ROS MCP server: raw `cmd_vel`, a forged plan, a replayed plan. | `kiro_redteam.mp4` (pending) | "Then I let Kiro attack the robots through the ROS MCP server. Raw velocity commands? The rosbridge allowlist refuses them. A forged plan isn't signed by Leash, so the gate refuses it. A replayed plan is refused too. Even an AI agent with a socket to the robots stays on the leash." |
| 7 | 2:09-2:24 | **Memory.** Gazebo recording mode in the browser: the pallet-drop plan with three green ticks, the e-stop markers and runtime monitor, a hover on "Open in Foxglove", then the landing page. | `browser_recording.mp4`, `landing.mp4` | "Every run is recorded to MCAP, and the console replays the real Gazebo run: the pallet stop, the e-stop, all three checks. Foxglove opens the same file. You can watch it in your browser right now." |
| 8 | 2:24-2:44 | **Built with Kiro** card: specs, steering, hooks, agents, Kiro runs, S1-S9, mutants, differential fixtures, test counts. | card `kiro` (slow push-in) | "Kiro built all of this from specs, steering, hooks and custom agents, over fifty-three logged runs. One thousand and eighty-nine tests pass, plus a hundred and one property tests. All twenty-one rule mutants get caught, and Python and Leash agree on all two hundred forty-six differential plans." |
| 9 | 2:44-2:51 | End card: live URL, repo, "Voice: ElevenLabs". | card `end` | "Rejecting is always fine. Approving something unsafe never is. Try it at the link below." |

Exact cut points per take are in `video/out/timeline.txt` after `python video/tools/edit.py`.

## Where every number comes from

| Said | Source |
|---|---|
| dock door 3, tick 26 (S1) | `docs/ros-demo-run.md` beat 1; the browser take shows the same sentence |
| nine rules, S1-S9 | `.kiro/steering/safety-rules.md`; LOG.md run 53 |
| 468 path segments proved by Z3 | `docs/ros-demo-run.md` beat 2 (468/468 in 42 ms); LOG.md runs 47 and 48 |
| stops 86 cm short of the pallet | `docs/ros-demo-run.md` beat 4 ("stopped 0.86 m before the pallet"); LOG.md run 48 |
| e-stop: "about a third of a second" | LOG.md run 48: 332 ms (sim); the latest `docs/ros-demo-run.md` beat 5 says 329 ms. Both round to a third of a second, so the voice-over does not pin one run's value. |
| all six robots | `docs/ros-demo-run.md` (6 robots, all lights red) |
| reset needs a reason, nothing restarts | `docs/ros-demo-run.md` beat 5 (HTTP 400 without a reason; 0.0000 m in 3 s after a reset) |
| robot 1 by hand stops at the line | `docs/ros-demo-run.md` beat 6 (0.495 m disc clearance; LOG.md run 48: 0.493 m) |
| raw `cmd_vel` refused by the allowlist | LOG.md run 47 (rosbridge refused-topic list) |
| forged plan refused | `docs/ros-demo-run.md` beat 1 (`gate.signature`) |
| replayed plan refused | LOG.md run 45 (launch test: replayed `seq` rejected, `gate.replay`) |
| 53 logged Kiro runs | LOG.md (runs are numbered; run 53 is the last before this video pipeline) |
| 1,089 tests, 101 property tests | `npm run docs:numbers:check` (README and ABOUT agree: 1,089 tests, 101 property tests); LOG.md run 53 |
| 21/21 mutants | LOG.md run 53; `docs/mutation-report.md` |
| 246 differential plans | LOG.md run 45 (fulfilment 125 + classic 121, all agree) |
| card: specs, steering files, hooks, agents, tests, ROS tests, runs, mutants, differential plans | read at render time by `video/tools/card_stats.mjs` (not hard-coded); `video/out/card-stats.json` has the last values |

**Before release:** the red-team beat (6) describes attacks the ROS tests already cover. When `kiro_redteam.mp4` is filmed, check the voice-over against `docs/kiro-ros-redteam.md` and change the line if the session shows different refusals.

## Shot checklist (ROS-side takes)

- [ ] Gazebo GUI full screen, 16:9, at least 1280 × 720, no terminal on top.
- [ ] Leash-off take is labelled DEMO ONLY on screen (the launch prints the banner).
- [ ] Twin take: Gazebo only. The edit puts the browser recording beside it.
- [ ] Trim each take to its beat length (`video/README.md`) and drop it into `video/takes/`.
- [ ] End card: render with `LIVE_URL=... REPO_URL=... node video/tools/render_cards.mjs end`.
- [ ] Upload to YouTube (public), then paste the link into Devpost and the README.
