# Leash × IGOR: Product

IGOR is a warehouse robot fleet you command in plain English. An untrusted LLM turns the command into a plan of named references; **Leash**, a deterministic TypeScript safety verifier, resolves and checks the whole plan against rules S1–S8; only an approved plan is executed, first in the browser simulator and, in ROS mode, by real ROS 2 nodes driving robots in Gazebo. Every rejection is a plain-English `Violation`, and nothing moves.

- Hackathon: Kiroween 2026, **Frankenstein** category (stitch together technologies that should not fit: a language model, a formal-style rule verifier, ROS 2 Jazzy + Gazebo Harmonic, and a 3D browser console, joined by one shared world file). Deadline Fri Dec 4 2026 2:00 PM PT.
- Changed on 2026-12-02 from Skeleton Crew: **the second demo app (a cloud operator) is retired** (removed from the build, the site and the docs). ROS 2 is **in scope again**.
- All code is new (started after Oct 30 2026). Never copy code from prior projects (AisleZero, PACT, AeroPACT). PACT is a **quality bar and source of ideas** only: read it to learn what good world building looks like, then write fresh code.
- Architecture source of truth: `DESIGN.md`. Specs: `.kiro/specs/*`.
- Judging (20% each): impact, Kiro implementation depth, design/polish, innovation, presentation (video < 3 min, end to end).

## Principles
1. The LLM is untrusted input. It emits named references, never coordinates or ids.
2. One world, two runtimes: the same seeded world model drives the browser scene and the Gazebo world. Nothing about the world is hand-written twice.
3. Deterministic core: same seed plus same commands gives the same result.
4. Rejecting is always acceptable; approving something unsafe never is. On the ROS side, a plan without a valid Leash approval never reaches a robot, and a runtime monitor stops any robot that leaves its approved path.
5. The world must look like a real warehouse a judge believes in: racking, pallets, dock doors, trucks, chargers, floor markings, people. A grid of boxes is not acceptable.
6. Zero setup for judges in the browser (scripted mode). ROS mode is shown in the video and reproducible with one `make` target on Ubuntu 24.04 / WSL2.
7. The skeleton (`packages/leash`) stays small. If the app needs a skeleton edit, record a `Finding:` in `LOG.md`.
