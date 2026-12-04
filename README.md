# Leash × IGOR

**It's alive — and it's on a leash.** IGOR is a warehouse robot fleet you command in plain English. A language model writes the plan, Leash (a deterministic TypeScript verifier) checks the whole plan against safety rules S1-S9, and only an approved plan moves a robot: in a 3D browser console, and on ROS 2 robots in Gazebo after a Python gate and a Z3 proof check it again. Every rejection is a plain-English sentence, and nothing moves.

Kiroween 2026 · **Frankenstein** · MIT

<!-- TODO(human): replace with the deployed URLs and the YouTube link -->
| | |
|---|---|
| **Live demo** | `https://<live-url>` (pending deploy) · GitHub Pages mirror (scripted only) |
| **Video (< 3 min)** | _YouTube link (pending)_ |
| **Story and Kiro write-up** | [ABOUT.md](ABOUT.md) |
| **ROS 2 workspace** | [ros/README.md](ros/README.md) · last recorded run: [docs/ros-demo-run.md](docs/ros-demo-run.md) |

![The IGOR console replaying the recorded Gazebo run: Leash TS, the Python gate and Z3 all passed the aisle H plan](docs/img/igor-recording.png)

> **Simulation only.** IGOR is a warehouse simulation in the browser and in Gazebo, not a production robot controller. Leash checks plans against written rules; it does not make the model truthful or the rules complete (known gaps: [docs/rule-audit.md](docs/rule-audit.md)).

## Try it in 30 seconds

| Mode | Open | What to do |
|---|---|---|
| **Scripted demo** | `https://<live-url>/igor/` | Click **"Send robot 1 to dock door 3"**: REJECTED · S1, a red ring at the dock edge, "This happens at tick 26", nothing moves. Then click **"Clear aisle H with two robots, ..."**: all nine rule chips go green and two URDF robots carry pallets with their safety fields drawn. |
| **Gazebo recording** | `https://<live-url>/igor/?mode=recording` | A real ROS 2 Jazzy + Gazebo Harmonic run (331.5 s of sim time, 6 robots) replayed from its MCAP file: recorded odometry, lidar, tower lights and the three verdicts (Leash TS, Python gate, Z3). Scrub the timeline to the e-stop and violation markers. |
| **Open in Foxglove** | the button on the landing page or in the recording's timeline | Opens the same `.mcap` flight recording in Foxglove (new tab; Foxglove may ask you to sign in). |

No sign-in, no key, no network: scripted mode covers every example chip. Live AI turns on only when the site is built with a proxy URL, and it is spend-capped.

## One creature, ten organs

Each technology has one job, so the stitched parts read as one design.

| Organ | Technology | Where a judge sees it |
|---|---|---|
| **Voice** | Web Speech API push-to-talk | Demo top bar: hold the mic (turn voice on in SCOPE; Chrome or Edge) |
| **Brain** | LLM: scripted offline, live through the spend-capped Cloudflare proxy ([`deploy/proxy`](deploy/proxy)) | The example chips; the plan steps in VERDICT. The model names catalog items only, never coordinates or ids |
| **Conscience** | Leash rules S1-S9 (TypeScript) + an independent Python gate (S1, S2, S4, S6, S9) + a Z3 proof of swept motion | The three-tick verdict card; the recording shows "Z3 ✓ proved 468 segments" |
| **Spine** | One seeded world file (`apps/igor/src/world`) → browser scene, rules, Gazebo SDF, Nav2 safety fields | The same warehouse in the demo, the recording and Gazebo; world hash `fc9ef371e303d818` is checked by the gate and by the replay |
| **Body** | One URDF AMR ([`ros/igor_description`](ros/igor_description)), loaded by Gazebo and by the browser | Zoom into a robot: lidar puck, lift deck, tower light |
| **Senses** | Gazebo lidar → `nav2_collision_monitor`; bumper; battery fed into S7 | Safety fields around every robot; amber then red tower light in the recording |
| **Reflexes** | Runtime monitor, e-stop, dead-man heartbeat; manual teleop is leashed too | Violation and e-stop markers on the recording timeline |
| **Memory** | rosbag2 MCAP flight recorder → Foxglove → browser replay | "Gazebo recording" mode and "Open in Foxglove" |
| **Nerves** | HMAC-signed plans, allowlisted rosbridge, lifecycle-managed collision monitors | A forged plan refused with `gate.signature` in [docs/ros-demo-run.md](docs/ros-demo-run.md) beat 1 |
| **Outside agents** | MCP: Kiro proposes through IGOR's MCP server, which can verify and replay but never execute | 54 Kiro attacks, 0 unsafe approvals: [docs/kiro-mcp-session.md](docs/kiro-mcp-session.md) |

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Browser console (React + three.js)"]
    V[Voice: Web Speech] --> B[Brain: LLM adapter<br/>scripted or live proxy]
    B -->|plan of catalog names| L[Leash verify<br/>S1-S9 in TypeScript]
    L -->|rejected| R[Plain-English violations<br/>nothing moves]
    L -->|approved| P[Playback with URDF robots,<br/>safety fields, browser lidar]
    REC[Gazebo recording mode] -. replays .-> P
  end
  W[(Spine: seeded world file<br/>apps/igor/src/world)] -.-> B
  W -.-> L
  W -.->|ros:export| SDF[Gazebo SDF, world.json,<br/>collision_monitor.yaml]
  subgraph Node["leash-bridge (Windows Node)"]
    LB[Leash verify again<br/>Gazebo battery into S7] -->|HMAC sign| S[Signed plan]
  end
  subgraph ROS["ROS 2 Jazzy + Gazebo Harmonic (WSL2)"]
    RB[rosbridge allowlist] --> G[leash_gate: signature, world hash,<br/>replay, stale start, Python S1 S2 S4 S6 S9, Z3]
    G -->|gated plan| E[igor_executor]
    E -->|cmd_vel_nav| M[igor_monitor: corridor, no-go, human,<br/>e-stop, heartbeat, bumper, teleop]
    M -->|cmd_vel_safe| CM[nav2_collision_monitor<br/>lidar fields]
    CM -->|cmd_vel| GZ[Gazebo: 6 URDF AMRs]
    GZ -->|odom, scan, battery, bumper| M
    GZ --> UI[igor_ui_relay: /igor/ui/** mirrors]
    UI --> BAG[(MCAP recorder)]
  end
  S --> RB
  SDF -.-> GZ
  BAG -->|mcap-to-replay| REC
  BAG --> FOX[Foxglove]
  K[Kiro over MCP] -->|propose, verify, replay| L
```

The LLM is untrusted input. It emits `{"ref": "<name>"}` from a catalog, never coordinates. Anything that throws inside a rule, the compiler or the simulator becomes a rejection. Rejecting is always acceptable; approving something unsafe never is.

## ROS 2 mode

Ubuntu 24.04 or WSL2 `Ubuntu-24.04` with ROS 2 Jazzy and Gazebo Harmonic. Install steps and every command: [ros/README.md](ros/README.md). From PowerShell on Windows:

| Command | What it does |
|---|---|
| `npm run ros:build` / `npm run ros:test` | colcon build (one worker) / build and run the colcon tests (no Gazebo) |
| `npm run ros:smoke` | Headless Gazebo smoke test: six URDF robots, scans, batteries, a signed plan, a dropped box (run it alone) |
| `npm run ros:demo` | Gazebo GUI + full stack + MCAP recorder + leash-bridge + the six demo beats; writes [docs/ros-demo-run.md](docs/ros-demo-run.md) |
| `npm run ros:bridge` | The leash-bridge: the only holder of `LEASH_GATE_KEY`, Leash verify + sign, heartbeat, e-stop and reset API on `127.0.0.1` |
| `npm run ros:export [-- --check]` | Regenerate (or check) the Gazebo world, ROS YAML and safety-field YAML from the world file |
| `npm run ros:fixtures [-- --check]` | Regenerate (or check) the differential fixtures that compare Python and Leash |
| `npm run replay:build` | Convert the demo's MCAP bags into the browser replay file |

**What the gate guarantees.** A plan reaches the executor only if its HMAC-SHA256 verifies, the body is canonical, it names this world's hash and the whole fleet, its sequence number is fresh (30 s), no other plan or teleop is running, every robot is within 0.25 m of its start cell, Python's S1, S2, S4, S6 and S9 pass, and Z3 proves that the robot's 0.3 m disc on every straight segment stays outside every no-go and human rectangle. A Python/Leash disagreement is a rejection plus a logged `Finding:`.

**What the monitor guarantees.** `igor_monitor` is the only writer of `cmd_vel_safe`. It stops and latches a robot on e-stop, bumper contact, a heartbeat older than 0.5 s, stale odometry, its footprint on a no-go or human cell, or leaving its corridor. E-stop and bumper latches clear only on a signed reset with a reason. The collision monitor can only slow or zero a command, never create one. rosbridge accepts publishes on four input topics only; raw `cmd_vel*` is refused.

**Measured** (sources: [docs/ros-demo-run.md](docs/ros-demo-run.md) for Gazebo, [LOG.md](LOG.md) runs 45 and 47 for the launch tests):

| What | Number |
|---|---|
| Recorded `ros:demo` | 6 beats, 38 assertions, all passed; Gazebo with the GUI ran at about a third of real time (beat 2: 190 s of sim time in 615 s wall); peak WSL memory 3,335 MB |
| E-stop | every robot below 0.05 m/s within 332 ms of sim time in Gazebo (slowest robot 5); all six at zero in 9-43 ms in the launch test |
| Dead-man heartbeat | beat every 100 ms; `monitor.heartbeat` 486 ms after the last beat (0.5 s limit) |
| Leaving the corridor | robot 3 pushed 1.07 m in Gazebo: `monitor.corridor` after 101 ms sim, below 0.05 m/s after 200 ms |
| Collision monitor | slows to 0.32 m/s from 2.03 m ahead, stops from 0.93 m (fake scan, 0.8 m/s in); scan loss to zero in 498 ms; a dropped pallet stopped robot 1 0.86 m short, amber then red light |
| Z3 proof | 468/468 segments of the aisle H plan in 42 ms; the largest fixture plan (720 segments) in 32-40 ms |
| Python vs Leash | 246 differential fixture plans (125 fulfilment, 121 classic): all agree |
| Leashed teleop | 0.8 m/s commanded, capped at 0.5 m/s; robot 1 stopped 0.493 m from the dock edge |
| Battery | Gazebo reports 0-100 where ROS defines 0-1; a relay divides by 100, and the bridge rounds (float32 0.6399999857 is 64 %, not 63) |

The leash-off cold open in the video uses a separate launch file that starts no gate and no monitor. It refuses to start without `IGOR_LEASH_OFF_DEMO=video-cold-open`, and a test fails if any other launch, test or the bridge mentions it ([ros/README.md](ros/README.md), "DEMO ONLY").

## For judges

| Criterion | Where to look |
|---|---|
| **Impact** | A model that can act needs a check that does not depend on the model. Try the rejections above; the rules are in [`.kiro/steering/safety-rules.md`](.kiro/steering/safety-rules.md) and their weak spots in [docs/rule-audit.md](docs/rule-audit.md). |
| **Kiro implementation depth** | [How it's built with Kiro](#how-its-built-with-kiro) below; every run is in [LOG.md](LOG.md). |
| **Design** | PACT-standard ops console ([`.kiro/steering/ui-theme.md`](.kiro/steering/ui-theme.md), [`world-building.md`](.kiro/steering/world-building.md)): a 70 x 50 m fulfilment warehouse with racking, dock doors, trailers, people and a forklift. Side by side with PACT: [docs/igor-vs-pact-fulfilment.png](docs/igor-vs-pact-fulfilment.png). Screenshots: [console](docs/img/igor-console.png), [recording](docs/img/igor-recording.png), [close-up](docs/img/igor-recording-closeup.png), [people](docs/img/igor-people.png), [landing](docs/landing.png). |
| **Innovation** | Three verifiers in three languages agree on one verdict, and one world file is the browser scene, the rules, the Gazebo world and the Nav2 fields. |
| **Presentation** | The video (link above), the landing page with the organ diagram, and [ABOUT.md](ABOUT.md). |

## How it's built with Kiro

All code was written by Kiro CLI from briefs. Claude Code is the orchestrator: it writes specs and briefs, launches each Kiro run headless (`kiro-cli chat --no-interactive`, [`.kiro/runs/launch.ps1`](.kiro/runs/launch.ps1)), and verifies the result (typecheck, lint, tests, screenshots against PACT) before anything is committed.

```mermaid
flowchart LR
  O[Claude Code<br/>orchestrator] -->|spec + brief| K[Kiro CLI run<br/>Opus 5.5 or Sonnet 5.5]
  K -->|code, tests, LOG.md section| O
  O -->|verify, screenshot, commit| G[(git)]
  S[.kiro/steering, specs, hooks, agents] --> K
```

| Kiro feature | In this repo |
|---|---|
| Specs | 10 active specs in [`.kiro/specs`](.kiro/specs) (EARS requirements, design, tasks with "Done when" checks), 2 retired in [`.kiro/specs/archive`](.kiro/specs/archive). The Frankenstein ones: `igor-world`, `igor-ros2`, `igor-amr` |
| Steering | 7 files in [`.kiro/steering`](.kiro/steering): product, tech, structure, safety rules, UI theme, world building, ROS 2 |
| Hooks | 6 in [`.kiro/hooks`](.kiro/hooks): typecheck on save, property tests when a rule changes, MCP docs regenerated, skeleton-freeze reminder, `ros:export --check` when the world changes, ruff + pytest when a ROS Python file changes |
| Custom agents | 3 in [`.kiro/agents`](.kiro/agents): `leash-builder` (the build rules), `rule-auditor` (read-only, wrote [docs/rule-audit.md](docs/rule-audit.md)), `ros-red-team` (ROS MCP + Leash MCP only, may write only its report) |
| MCP | IGOR's own MCP server in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json) (Kiro used it for the 54-attack red team); a `ros` MCP server entry, disabled by default |
| Runs | Kiro runs are numbered up to 51 (this docs run); 45 earlier `LOG.md` sections record Kiro runs with their numbers and every deviation as a `Finding:`. Model per run: Opus 5.5 for the world, ROS, Z3 and URDF runs (37-47, 50) and this one; Sonnet 5.5 for runs 36 and 49 |

## Testing

| Check | Result |
|---|---|
| Unit and component tests | 1,089 passing, plus 3 documented known-gap markers |
| Property tests (fast-check, independent oracle per rule) | 101 passing (19 files); each rule S1-S9 runs on the classic grid and on the generated fulfilment maps; non-vacuity guards fail any test that never sees a violation |
| Mutation checks | `npm run mutate`: 21 mutants across S1-S9, 21 killed by both suites, 0 survived ([docs/mutation-report.md](docs/mutation-report.md)) |
| ROS 2 tests | `npm run ros:test`: 260 colcon tests, 0 failures (gate 107, bringup 61, monitor 59, executor 20, description 12, `gz sdf` 1; Kiro run 48); `npm run ros:smoke` 4/4 in headless Gazebo; `ros:demo` 38/38 assertions |
| Skeleton freeze | `packages/leash/src` source identical to tag `leash-v1` (one test fix since, recorded); CI fails on an unrecorded change |
| Production headers | `npm run check:csp` loads `/`, `/igor/` and `/igor/?mode=recording` under the exact Cloudflare CSP: no violations |
| Kiro red team over MCP | 54 attacks (25 on IGOR, 29 on the retired app), 0 unsafe plans approved ([docs/kiro-mcp-session.md](docs/kiro-mcp-session.md)) |
| Independent rule audit (Kiro agent) | 8 IGOR rules: 5 OK, 3 concerns ([docs/rule-audit.md](docs/rule-audit.md)) |
| Accessibility | axe-core: no serious or critical issues; contrast >= 4.5:1 tested |

`npm run docs:numbers:check -- <vitest.json>` fails CI if these counts drift from the test run.

## Honest limits

- Simulation only. The grid is 1 m, one move per tick, battery 1 % per metre; timing is simplified.
- Gazebo runs slower than real time on the dev laptop (real-time factor 0.50 headless, 0.24-0.33 with the GUI in the demo), so the times from the Gazebo demo are simulation time.
- In the Gazebo GUI the tower-light lens keeps its URDF colour: the light state is correct on `/igor/robot_<n>/light` and in the recording, and the browser draws it, but the WSLg GUI does not redraw the material.
- The browser never talks to the robots on the public site. ROS live mode (`?ros=1`) is local only.
- rosbridge refusals happen on the server only: the client gets no error message, so tests check that nothing reached ROS.
- Known rule gaps: S2 and S3 check where robots end each tick, not cells passed through, and S6 accepts a plan that ends inside a human zone. The planner never produces those moves; the gaps are pinned by `it.fails` markers in `apps/igor/test/known-gaps.test.ts`, and a stricter version waits on a branch for the owner.
- Not built yet: gate, executor and monitor as lifecycle nodes (only the collision monitors are lifecycle-managed); the Kiro red-team session on the live robots through ROS MCP (the `ros-red-team` agent is ready); the camera that turns a person into a human zone, and rule S9.
- Cut, named as next: VDA 5050, SLAM, docking, EKF, more maps.

## Repository map

```
packages/leash/src/  core (verify, execute, replay, rng) · llm (adapters, budget) · pbt (fast-check harness) · mcp
apps/igor/src/       world (seeded world model, pure) · domain (rules S1-S9, planner, pure) · scripted · web (React + R3F)
ros/                 igor_interfaces · igor_description (URDF) · igor_gazebo (generated world) · igor_gate (Python + Z3)
                     igor_executor · igor_monitor · igor_bringup (launch, relay, rosbridge allowlist, recorder)
deploy/proxy/        Cloudflare Worker + Durable Object: rate-limited, spend-capped LLM proxy
deploy/leash-bridge/ Node: Leash verify + HMAC sign, heartbeat, e-stop, publishes through rosbridge
scripts/             build-site, export-world, ros-fixtures, mcap-to-replay, check-csp, shoot-* screenshots
.kiro/               specs, steering, hooks, agents, briefs, MCP settings
```

## Run locally

Node 22.12 or newer.

```sh
npm ci
npm run dev -w apps/igor          # http://localhost:5173/
npm run build:site                # landing page + app in dist/site
```

| Command | What it does |
|---|---|
| `npm run typecheck` / `npm run lint` / `npm run format:check` | Types, ESLint, Prettier |
| `npm test` / `npm run test:prop` | All tests / property tests only |
| `npm run build:site` / `npm run check:csp` | Build the site / load it under the production CSP |
| `npm run smoke:deploy -- <url> [proxyUrl]` | Check a deployed site and run one approved and one rejected scripted plan |
| `npm run docs:numbers:check [-- <vitest.json>]` | README and ABOUT test counts agree (and match a vitest JSON report) |
| `npm run mutate` | Weaken each rule (18 mutants) and check its tests fail; slow, not in CI |
| `node scripts/shoot-igor.mjs --compare` | Side-by-side screenshot with PACT ([docs/igor-vs-pact-fulfilment.png](docs/igor-vs-pact-fulfilment.png)) |

## Deploy

The site is static (`dist/site`) on Cloudflare Pages, with a scripted-only GitHub Pages mirror (`.github/workflows/pages.yml`). Live AI goes through `deploy/proxy`: the provider key stays a Worker secret, requests must have Leash's exact prompt shape, and a Durable Object enforces per-IP limits and daily and total spend caps before any provider call. Runbook: [deploy/proxy/README.md](deploy/proxy/README.md). Set `SITE_URL` (or rely on Cloudflare's `CF_PAGES_URL`) at build time so the landing page's "Open in Foxglove" button opens Foxglove directly.

### Freezing the skeleton (`leash-v1`)

CI runs `node scripts/check-leash-frozen.mjs`, which compares `packages/leash/src` with the tag `leash-v1`. A difference passes only with a `- Finding:` line in a `LOG.md` section dated on or after the change. Tag once, on the commit where the skeleton is done and green:

```sh
npm run typecheck && npm test && npm run test:prop
git tag -a leash-v1 -m "Leash skeleton v1"
git push origin leash-v1
```

## Credits

- Built with [Kiro](https://kiro.dev) (all code) and Claude Code (orchestration and verification).
- ROS 2 Jazzy, Gazebo Harmonic, `ros_gz`, `rosbridge_suite`, Nav2's `nav2_collision_monitor`, rosbag2 MCAP, Z3 (`z3-solver`), React, three.js, React Three Fiber, drei, zustand, zod, fast-check, Vitest, the MCP TypeScript SDK, `urdf-loader`, `@mcap/core`, `roslib`, Cloudflare Workers, Durable Objects and Pages. Foxglove for viewing the MCAP file.
- Quality bar for the world and console: the author's earlier project PACT (ideas only, no code copied).
- Video voice-over: ElevenLabs.

## License

[MIT](LICENSE)
