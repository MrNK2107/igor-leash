# Leash × IGOR: Product

IGOR is a warehouse robot fleet you command in plain English. An untrusted LLM turns the command into a plan of named references; **Leash**, a deterministic TypeScript safety verifier, resolves and checks the whole plan against rules S1–S8; only an approved plan is executed, first in the browser simulator and, in ROS mode, by real ROS 2 nodes driving robots in Gazebo. Every rejection is a plain-English `Violation`, and nothing moves.

- Hackathon: Kiroween 2026, **Frankenstein** category (stitch together technologies that should not fit: a language model, a formal-style rule verifier, ROS 2 Jazzy + Gazebo Harmonic, and a 3D browser console, joined by one shared world file). Deadline Fri Dec 4 2026 2:00 PM PT.
- Changed on 2026-12-02 from Skeleton Crew: **the second demo app (a cloud operator) is retired** (removed from the build, the site and the docs). ROS 2 is **in scope again**.
- All code is new (started after Oct 30 2026). Never copy code from prior projects (AisleZero, PACT, AeroPACT). PACT is a **quality bar and source of ideas** only: read it to learn what good world building looks like, then write fresh code.
- Architecture source of truth: `DESIGN.md`. Specs: `.kiro/specs/*`.
- Judging (20% each): impact, Kiro implementation depth, design/polish, innovation, presentation (video < 3 min, end to end). Judges only touch the live URL and watch the video, so every feature must be visible in one of them (or in the repo's `.kiro/` for Kiro depth).

## Pitch: one creature, not a list
Leash × IGOR is one creature whose organs are technologies that should not fit together. Its **voice** is Web Speech push-to-talk; its **brain** is an LLM (scripted offline, live through the spend-capped Cloudflare proxy); its **conscience** is three verifiers in three languages (Leash rules S1-S8 in TypeScript, an independent Python gate, and a Z3 proof of swept motion); its **spine** is one seeded world file that becomes the browser scene, the rules, the Gazebo SDF and the Nav2 safety fields; its **body** is one URDF AMR shared by Gazebo and the browser; its **senses** are lidar into a collision monitor, a camera that turns a person into a human zone, a bumper and a real battery; its **reflexes** are the runtime monitor, e-stop and dead-man heartbeat, with human teleop leashed too; its **memory** is an MCAP flight recorder replayed in Foxglove and in the browser; its **nerves** are an allowlisted rosbridge, HMAC-signed plans and lifecycle nodes; and **outside agents** (Kiro over MCP and over ROS MCP) can propose and attack, but never bypass the leash.

| Organ | Technology |
|---|---|
| Voice | Web Speech API push-to-talk |
| Brain | LLM (scripted offline, live through the spend-capped Cloudflare proxy) |
| Conscience | Leash rules S1-S9 (TS) + Python gate + Z3 |
| Spine | One seeded world file → browser scene, rules, Gazebo SDF, Nav2 fields |
| Body | URDF AMR in Gazebo and in the browser (same file) |
| Senses | Lidar → collision monitor; camera → person detection → world update; bumper; battery |
| Reflexes | Runtime monitor, e-stop, dead-man heartbeat; human teleop is leashed too |
| Memory | rosbag2 / MCAP flight recorder → Foxglove → browser replay |
| Nerves | rosbridge (allowlisted), HMAC-signed plans, lifecycle nodes |
| Outside agents | MCP: Kiro proposes over MCP and attacks over ROS MCP; neither can bypass the leash |

S9 ships in Leash (TypeScript, run 53; the Python gate does not re-check it yet), so say "S1-S9". The camera is a stretch item (spec `igor-amr` §14); leave it out of the pitch until it ships. The console stays a professional ops console; the Frankenstein theme lives in the story, the diagram, the video and the landing page.

## Principles
1. The LLM is untrusted input. It emits named references, never coordinates or ids.
2. One world, two runtimes: the same seeded world model drives the browser scene and the Gazebo world. Nothing about the world is hand-written twice.
3. Deterministic core: same seed plus same commands gives the same result.
4. Rejecting is always acceptable; approving something unsafe never is. On the ROS side, a plan without a valid Leash approval never reaches a robot, and a runtime monitor stops any robot that leaves its approved path.
5. The world must look like a real warehouse a judge believes in: racking, pallets, dock doors, trucks, chargers, floor markings, people. A grid of boxes is not acceptable.
6. Zero setup for judges in the browser (scripted mode). ROS mode is shown in the video and reproducible with one `make` target on Ubuntu 24.04 / WSL2.
7. The skeleton (`packages/leash`) stays small. If the app needs a skeleton edit, record a `Finding:` in `LOG.md`.
