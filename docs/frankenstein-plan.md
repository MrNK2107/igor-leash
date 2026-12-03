# Frankenstein plan v4: optimised to win the category

Written 2026-12-03 09:00 IST. Deadline: **Dec 5 03:30 IST** (Fri Dec 4 2:00 PM PT). About 42 h left.
v3 listed everything the AMR can do. v4 keeps what moves the score and cuts what doesn't.

## 1. How this is judged

| Criterion (20% each) | What the judges actually look at |
|---|---|
| Potential impact | Whether the problem is real and the answer believable. |
| Technological implementation, with **depth of Kiro use** | The repo, `.kiro/`, the write-up, and whether the stitched technologies genuinely work together. |
| Design | **The live URL** (the only thing they can touch) and the video. |
| Innovation | Whether anyone else would think of it. |
| Presentation | The **video, under 3 minutes**, plus the README. |

Prizes we can stack: **Best Frankenstein** ($5K) *or* an overall prize, plus **Best Student Project: Frankenstein** and **Best Demo** (bonuses), plus the blog and social bonuses.

**The core insight:** judges never run ROS. They open a link and watch a video. v3 put most of the effort into Gazebo sensors that only appear on film. v4 moves each stitched technology to where a judge can **see it, touch it, or replay it**.

## 2. Six changes that move the score most

1. **Open the video with the monster unleashed** (presentation, best demo). The first 15 seconds: the LLM's raw plan runs straight into Gazebo with no leash, and a robot drives through the dock edge into a walking worker. Cut to black: *"This is what happens when you let a language model drive."* Then the same sentence, leashed. The leash-off run is a separate, clearly labelled demo launch file that is never part of the product path.
2. **Bring real ROS to the judges' browser** (design, tech). Record the filmed `ros:demo` run to MCAP, convert it to a compact replay file shipped with the site, and add a **"Gazebo recording"** mode to the console. It plays the real Gazebo odometry, lidar scans, safety fields and verdicts, with zero setup. Add an **"Open in Foxglove"** button that loads the same `.mcap` from the site URL.
3. **One safety-field file drives Nav2 and the browser** (Frankenstein stitch, design). The speed-scaled protective and warning fields are defined once in TypeScript. They are exported to `nav2_collision_monitor` YAML for ROS and drawn live around every robot in the 3D console, with a browser lidar (2D raycast on the world) so judges *see* the fields react.
4. **Kiro attacks the live robots** (Kiro depth, innovation). Kiro, not Claude, is connected to live ROS through the ROS MCP server and runs a red-team session: raw `cmd_vel`, a forged plan, a replayed plan, unsafe proposals. Every refusal is logged, and the attacks become regression tests. This repeats our existing 54-attack MCP session one level deeper: on the robot itself.
5. **Three verifiers, three languages, one verdict** (innovation). Leash in TypeScript, an independent Python re-check, and a **Z3 proof** of the continuous swept motion. The console's verdict card shows all three ticks. Differential tests prove that they agree.
6. **Tell it as one creature, not a list** (presentation). Every technology has an organ, so 15 technologies read as one design:

| Organ | Technology |
|---|---|
| **Voice** | Web Speech API push-to-talk |
| **Brain** | LLM (scripted offline, live through the spend-capped Cloudflare proxy) |
| **Conscience** | Leash rules S1-S9 (TS) + Python gate + **Z3** |
| **Spine** | One seeded world file → browser scene, rules, Gazebo SDF, Nav2 fields |
| **Body** | URDF AMR in Gazebo **and** in the browser (same file) |
| **Senses** | Lidar → collision monitor; camera → person detection → world update; bumper; battery |
| **Reflexes** | Runtime monitor, e-stop, dead-man heartbeat; human teleop is leashed too |
| **Memory** | rosbag2 / MCAP flight recorder → Foxglove → browser replay |
| **Nerves** | rosbridge (allowlisted), HMAC-signed plans, lifecycle nodes |
| **Outside agents** | MCP: Kiro proposes over MCP and attacks over ROS MCP; neither can bypass the leash |

The console stays a professional ops console (PACT standard). The Frankenstein theme lives in the story, the architecture diagram, the video and the landing page, not in Halloween styling.

## 3. Final scope, scored

Score impact: ●●● big, ●● medium, ● small. "Seen" says where judges meet it: **B**rowser, **V**ideo, **R**epo.

### Must (this is the submission)

| Item | Seen | Score impact | Notes |
|---|---|---|---|
| PACT-grade `fulfilment` world (igor-world 3-13) | B V | ●●● design | Brief 38 first. Nothing else matters if this looks like a grid. |
| URDF AMR, same file in Gazebo and in the browser (A1, A2) | B V R | ●●● Frankenstein | Shows the stitch at a glance. |
| ROS core: exporter, Gazebo, gate, executor, monitor, bridge, `ros:demo` (igor-ros2 2-10) | V R | ●●● tech | |
| **Z3 proof** in the gate + three-tick verdict card | B V R | ●●● innovation | |
| Safety lidar + `nav2_collision_monitor` + **shared field file + browser fields** | B V | ●●● design, stitch | Change 3. |
| **Leash-off cold open** | V | ●●● presentation | Change 1. |
| **Kiro red-teams the live robots through ROS MCP** + rosbridge allowlist | V R | ●●● Kiro depth | Change 4. |
| MCAP recorder → **browser "Gazebo recording" mode** + Foxglove link | B V | ●●● design, tech | Change 2. |
| E-stop, heartbeat, leashed teleop, tower light | B V | ●● | Cheap, and very readable on screen. |
| Battery from Gazebo feeds S7 | V | ●● | |
| Voice push-to-talk | B V | ●● | The demo starts with a spoken sentence. |
| Lifecycle-managed gate, executor and monitor | R | ● | Cheap credibility with ROS judges. |

### Stretch (after Checkpoint C, in this order)

1. **Camera + walking worker → human zone → S6 rejection.** ●●● on video. It also powers the cold open, so it comes first.
2. **Lift deck + rule S9 (load-aware speed)** with a property test and a mutant. ●● (a new rule shows the method scales).
3. Diagnostics / HEALTH panel. ●

### Cut (named in the write-up as "next", not built)

- **VDA 5050 / MQTT**: no judge would ever see it. Mentioned as the integration path to real fleets.
- **SLAM map check**: slow to film, invisible in the browser.
- **opennav_docking**: needs a lot of Nav2 configuration for one beat; charging stays in the leash's own plans.
- **EKF (`robot_localization`)**: invisible. Odometry comes straight from Gazebo.
- Old spec items: igor-world 14 (extra maps), igor-ros2 14, 16, 17.

## 4. Kiro depth: make it visible

Judges score "depth of Kiro use" from what is in `.kiro/` and the write-up, so:

- **New spec `igor-amr`** (requirements, design, tasks) covering the URDF, sensors, safety fields, Z3, MCAP replay and red team.
- **Two new hooks:**
  - Saving a world file runs `ros:export --check`, so the Gazebo world can never drift from the browser world.
  - Saving any `ros/**/*.py` runs `ruff` and the pure pytest suite.
- **New custom agent `ros-red-team`:** it only has the ROS MCP server and the Leash MCP server, and may write only its report. Its session log becomes `docs/kiro-ros-redteam.md`, and the attacks become launch tests.
- **Steering update:** `ros2.md` gets the safety-field rule ("one field file; never hand-edit the YAML") and the "leash-off launch is demo-only" rule.
- **Model choice per run in `LOG.md`:** Opus 5.5 for world, ROS, Z3 and URDF; Sonnet 5.5 for UI and docs.
- `ABOUT.md` "Built with Kiro" gets the new counts and a small diagram of how Claude Code (orchestrator) and Kiro (builder) split the work.

## 5. Video: 2:50, Chris voice

| Time | Beat |
|---|---|
| 0:00-0:15 | **Leash off.** Raw LLM plan in Gazebo, robot crosses the dock edge towards a worker. "This is what happens when you let a language model drive." |
| 0:15-0:30 | Title: *Leash × IGOR: it's alive, and it's on a leash.* The organ diagram assembles stitch by stitch. |
| 0:30-0:55 | **Voice** in the browser: the same sentence is rejected (S1), with a red ring at the exact cell. Rephrased: approved, and the verdict card shows **TS ✓ Python ✓ Z3 ✓**, signed. |
| 0:55-1:25 | Split screen: Gazebo and the browser twin move together, with the same URDF robot and safety fields breathing with speed. A pallet drops: the warning field slows the robot, the protective field stops it, the light turns amber then red. |
| 1:25-1:45 | **Camera** (stretch): a worker walks in, a human zone appears, and the next plan is rejected under S6. **Teleop**: a human drives towards the dock and stops at the line. **E-stop**: the fleet freezes. |
| 1:45-2:10 | **Kiro attacks**: raw `cmd_vel` refused by rosbridge, forged plan → `gate.signature`, replay → `gate.replay`, unsafe plan → S1. "Even an AI agent with a socket to the robots stays on the leash." |
| 2:10-2:25 | **Memory**: Foxglove opens the MCAP and shows the incident timeline. "And you can replay this exact run in your browser, right now." |
| 2:25-2:45 | **Built with Kiro**: specs, steering, hooks, agents, LOG runs, property tests, 100% of mutants killed. |
| 2:45-2:50 | End card: live URL, repo, ElevenLabs credit. |

## 6. Timeline (IST)

| Step | When | Work |
|---|---|---|
| R0 | Dec 3 09:00-09:30 | Spike: `gpu_lidar` + `boundingbox_camera` headless on the RTX 5060; RAM with 2 sensor robots. If it fails, use CPU lidar and cut the camera (the cold open then uses a scripted actor with no detection). |
| W1 | Dec 3 09:00-17:00 | World 3-8 (brief 38 now), **Checkpoint A** |
| R1 | Dec 3 09:30-17:00 | `igor-amr` spec, URDF/xacro + TF, exporter, Gazebo bring-up with odometry, bumper, battery |
| R2 | Dec 3 17:00-Dec 4 01:00 | Gate + **Z3** + differential tests; gate node, executor, monitor (e-stop, heartbeat, teleop), lifecycle |
| W2 | Dec 3 17:00-Dec 4 01:00 | 3D scene, **URDF robots in the browser**, PACT console, **shared safety fields + browser lidar**, verdict card |
| R3 | Dec 4 01:00-07:00 | Lidar + collision monitor, tower light, bridge, smoke, `ros:demo`, **rosbridge allowlist**, **MCAP**, **leash-off launch** |
| X1 | Dec 4 07:00-10:00 | Voice, **MCAP → browser replay + Foxglove link**, ROS pill |
| C | **Dec 4 10:00** | **Checkpoint C**: `ros:test`, `ros:smoke`, `ros:demo` green; take stretch items |
| K | Dec 4 10:00-12:00 | **Kiro `ros-red-team` session** on live ROS; attacks become tests |
| S | Dec 4 12:00-15:00 | Stretch: camera + worker → lift + S9 → HEALTH panel |
| F | Dec 4 15:00-21:00 | Film (Gazebo, browser, Foxglove, red team), voice-over, edit |
| D | Dec 4 21:00-Dec 5 01:00 | README, ABOUT, DESIGN, landing page with the organ diagram; numbers check; fresh-clone CI |
| You | Dec 5 01:00-03:00 | Deploy, push and tag, YouTube, Devpost (category **Frankenstein**, student bonus fields), blog + social posts |

All code is written by Kiro from briefs. Claude Code writes the specs and briefs, then verifies every run, comparing screenshots against PACT for anything visual.

## 7. What you need to do (only you can)

1. Approve v4: the must list, the stretch order and the cuts.
2. OK: `pip install z3-solver` (ROS venv); npm `urdf-loader` and `@mcap/core`.
3. OK to start the R0 spike and brief 38 now.
4. An ElevenLabs key with about 3,000 characters free for the new voice-over.
5. Before Dec 5 01:00: the Cloudflare login, the GitHub repo, and the student details (LinkedIn, student email, year, degree, school). Also update `docs/submission-checklist.md` to say **Frankenstein**; it still says Skeleton Crew.
