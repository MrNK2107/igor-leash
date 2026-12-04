# Leash × IGOR: it's alive, and it's on a leash

**Kiroween 2026 · Frankenstein** · a language model, a rule verifier, ROS 2 with Gazebo and a 3D console, stitched into one creature · built spec-first with Kiro

**Live demo:** <https://igor-leash.pages.dev> · **Code:** <https://github.com/MrNK2107/igor-leash> · **Video:** <https://youtu.be/aAIGmVbnLLQ>


## Inspiration

Language models are good at turning a sentence into a plan, and they are confidently wrong some of the time. In a chat window that is an annoyance. When the plan drives a robot past a loading dock where people work, it is an accident.

The usual answer is a human approving every step, which turns the agent back into a form. I wanted the opposite: anyone can speak plainly to robots, and something **deterministic** sits between the model and the motors, so an unsafe plan cannot run and the operator is told why in one sentence.

Frankenstein was the right category because the answer is a stitched body. None of these parts was made to work with the others: a language model, a formal-style rule verifier, a Python re-check with an SMT solver, ROS 2 and Gazebo, and a browser console. The job was to make them one creature.

## What it does

IGOR is a fleet of six warehouse robots (AMRs) in a 70 x 50 m fulfilment centre with racking, dock doors, trailers, a packing area, chargers, people and a forklift. You type or say "Clear aisle H with two robots, keep off the racking walkway and the packing crossing".

1. The **brain**, an LLM, turns the sentence into a plan of catalog names. It cannot write coordinates or ids. Offline, a scripted adapter answers; live, a spend-capped Cloudflare proxy does.
2. The **conscience**, Leash, simulates the whole plan and checks rules S1-S9: no-go zones, collisions, cell swaps, racking and the grid edge, speed and slow zones, human zones, battery reserve, plan length, and load-aware motion (a robot carrying a pallet moves 1 cell per tick and never U-turns). One violation rejects the plan with a sentence like "Robot 1 would enter the dock edge at dock door 3, which is a no-go zone. This happens at tick 26." Nothing moves.
3. An approved plan plays in the 3D console with the same URDF robots Gazebo uses, their lidar safety fields drawn around them.
4. In ROS mode the leash-bridge signs the plan. A Python gate re-checks S1, S2, S4, S6 and S9 on its own, and **Z3** proves that each robot's 0.3 m disc on every straight segment stays clear of every no-go and human area. The executor drives the robots in Gazebo. The runtime monitor, the lidar collision monitor, the e-stop and a dead-man heartbeat can only slow or stop them.
5. The **memory**, an MCAP flight recorder, captures the run. The website replays the real Gazebo run in the browser ("Gazebo recording" mode), and "Open in Foxglove" opens the same file.

Judges need nothing installed: scripted mode and the recording work on the live site with no key.

## How we built it: fifteen technologies, one creature

| Organ | Technologies |
|---|---|
| Voice | Web Speech API (push-to-talk) |
| Brain | an LLM through an OpenAI-compatible API, behind a Cloudflare Worker + Durable Object proxy with per-IP limits and daily and total spend caps |
| Conscience | Leash in TypeScript (zod at every boundary), a Python `rclpy` gate, Z3 (`z3-solver`) |
| Spine | one seeded world generator (`apps/igor/src/world`) exported to the browser scene, the rules, the Gazebo SDF and the Nav2 safety fields |
| Body | a URDF/xacro AMR, loaded by Gazebo and, through `urdf-loader`, by React Three Fiber |
| Senses and reflexes | ROS 2 Jazzy, Gazebo Harmonic sensors, `nav2_collision_monitor`, the runtime monitor |
| Nerves | `rosbridge_server` with an allowlist, HMAC-signed plans and heartbeats |
| Memory | rosbag2 MCAP, Foxglove, a converter that turns the MCAP into the browser replay |
| Outside agents | the Model Context Protocol: Kiro proposes through IGOR's MCP server |

The stitches are what make it one body:

- **One world file.** `buildWorld('fulfilment', 1)` returns plain data. The browser draws it, the Leash domain projects it to a grid, `npm run ros:export` writes the Gazebo SDF and `world.json`, and the safety-field file becomes `collision_monitor.yaml`. A 64-bit world hash (`fc9ef371e303d818`) is checked by the gate on every plan and by the browser on every recording. A Kiro hook runs `ros:export --check` whenever a world file changes, so the two runtimes cannot drift.
- **One body file.** The same generated URDF spawns the robots in Gazebo and is bundled into the browser.
- **Three verifiers, one verdict.** 255 differential fixture plans generated from the TypeScript domain are checked by Python, and the two agree on every one. Z3 agrees with an independent closed-form oracle on 665 segments.
- **One recording.** The demo's MCAP drives the browser replay and Foxglove.

The skeleton (`packages/leash`: core, llm, pbt, mcp) was tagged `leash-v1` before any app existed. Its source has not changed since.

### Built with Kiro

- **Claude Code (orchestrator)** writes the specs and a brief for each step, launches Kiro CLI headless, then verifies the result (typecheck, tests, ROS tests, screenshots) and commits.
- **Kiro CLI (builder)** implements one brief task by task, runs the checks itself and appends its section to LOG.md.

- **Specs:** 10 active specs with EARS requirements, design and tasks (each with a checkable "Done when"), 2 retired. `igor-world`, `igor-ros2` and `igor-amr` drove the Frankenstein build.
- **Steering:** 7 files (product, tech, structure, safety rules, UI theme, world building, ROS 2). Two of them, "never weaken a rule to make a test pass" and "one safety-field file, never hand-edit the YAML", shaped many runs.
- **Hooks:** 6. Typecheck on save, property tests when a rule changes, MCP docs regenerated, a skeleton-freeze reminder, `ros:export --check` when the world changes, and ruff plus pytest when a ROS Python file changes.
- **Custom agents:** 3. `leash-builder` carries the build rules; `rule-auditor` (read-only plus MCP) audited every rule against its property test (`docs/rule-audit.md`); `ros-red-team` may use only the ROS and Leash MCP servers and write only its report.
- **MCP:** in one session Kiro made 112 calls to the project's own MCP servers and tried 54 plans built to slip past the rules. Every verdict was correct and no unsafe plan was approved (`docs/kiro-mcp-session.md`; 25 of the 54 targeted IGOR, the rest the retired cloud-operator app). Seven of the IGOR attacks are now regression tests.
- **Runs:** Kiro runs are numbered up to 64, and 45 earlier `LOG.md` sections record what each run built, measured and deviated from (`Finding:` lines). Opus 5.5 did the world, ROS, Z3 and URDF runs; Sonnet 5.5 did two UI and cleanup runs. All app, ROS and script code was written by Kiro; Claude Code only orchestrated and verified.
- **Which Kiro, and why:** every one of the 64 runs used **Kiro CLI**, headless (kiro-cli chat --no-interactive). One brief per run made each change reviewable and repeatable, and let an orchestrator verify every run before commit. We did not build with the Kiro IDE, Kiro Web or Kiro Crew; the hooks are written in the IDE hook format and act as the project's guard rails when the repo is opened in the IDE.
- **Powers:** none. Steering, hooks, specs and three custom agents covered what we needed.
- **Spec-driven, not vibe coding:** nothing was built from a loose prompt. Every feature started as an EARS requirement with a design and tasks that each end in a checkable "Done when"; each run cited the spec tasks it ticked, and LOG.md records what it measured and where it deviated.
- **Where the numbers stand:** 1,110 unit and component tests passing (plus 3 known-gap markers) and 101 property tests passing; 21 of 21 rule mutants killed; 315 colcon tests and a 4/4 headless Gazebo smoke test; the recorded `ros:demo` passed all 48 assertions in 7 beats. `npm run docs:numbers:check` fails CI if this file and the README disagree with the test run.

## Challenges we ran into

- **A battery bug that would have switched off S7.** Gazebo's battery plugin publishes `percentage` from 0 to 100, but ROS defines 0 to 1. The first Gazebo run read 64.0 for robot 4. Fed into Leash as a whole percentage, that is battery 6400, and every plan would have passed the battery-reserve rule. A relay node now divides by 100 and drops readings outside 0-100, so a bad reading goes stale and the bridge refuses to verify.
- **Float32 rounding.** After the fix, robot 4's battery arrived as 0.6399999857, and `floor(x * 100)` gave 63 instead of 64. That errs on the safe side, but S7 would have seen 1 % less everywhere. The bridge rounds instead, with tests for both values.
- **A stale plan that could run twice.** `/igor/plan_gated` is latched. After a node restart, the executor could have picked up the last gated plan again. The executor and the monitor now ignore a latched plan whose start cells do not match where the robots are. A related bug: the monitor switched corridors only when the executor reported `running`, so a robot moved between plans was stopped as "out of corridor" before its new plan started.
- **rosbridge refuses in silence.** The allowlist works, but a refused publish sends the client no error. It only logs a line on the server. The tests check that nothing reached ROS, and the docs say so. Publish and subscribe turned out to have separate allowlists, which made the read-only mirrors stricter than designed.
- **Gazebo at half speed.** Headless Gazebo ran at a real-time factor of 0.50 on the laptop, 0.24-0.33 with the GUI. A wall-clock `ros2 topic pub` moved a robot 0.81 m instead of 1 m, and the IMU read 51.5 Hz instead of 100. Every check now runs on simulation time.
- **Network drops and a small laptop.** Kiro runs were cut by connection errors and killed by the memory reaper several times (runs 40, 41, 42 and 43). The launcher retries a cut run with "keep the work on disk and continue", and every brief says one Gazebo at a time, with free memory checked first.
- **Smaller ROS surprises.** sdformat renames collisions when it converts a URDF, so the contact sensors use the converted names, and a test converts the URDF to catch drift. A lidar on the robot saw its own lift deck until the deck and tower light moved into its blind sector. A launch started in the background ignored Ctrl+C and left Gazebo running.

## Accomplishments that we're proud of

- A rejected plan never reaches a robot. Leash and the Python gate agree on all 255 fixture plans, and Z3 agrees with an independent oracle on all 665 test segments.
- One world file really is the browser scene, the rules, the Gazebo world and the Nav2 fields. The hash proves it.
- The judges can replay the real Gazebo run in their browser, with no setup.
- Every rule is backed by an independent oracle, and mutation testing shows that the tests catch a weakened rule.

## What we learned

- Make the verifier boring. A deterministic check that says no with a reason is easier to trust than a clever one that says yes.
- Units are where stitched systems tear. The worst bug was a 0-100 versus 0-1 scale between two well-documented components.
- Spec-first with Kiro pays off at the seams: when a spec pinned the world hash, the message types and the signed-plan format, the browser, the bridge and the ROS nodes were built in parallel runs without breaking each other.
- Property tests need their own tests. Non-vacuity guards and mutants found more problems than extra examples did.

## What's next

- **VDA 5050** over MQTT, the integration path to real fleet managers.
- **SLAM** map checking, so the world file is compared with what the robots see.
- **Docking** with `opennav_docking` instead of the leash's own charge plans.
- **EKF** localisation (`robot_localization`) instead of Gazebo's ground-truth odometry.
- **More maps** (cross-dock, cold store), the camera that turns a person into a human zone, rule S9 for load-aware speed, and the live Kiro red-team session on the robots through ROS MCP.
