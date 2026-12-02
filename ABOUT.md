# Leash × IGOR: a safety leash between an LLM and a robot fleet

**Kiroween 2026 · Frankenstein** · one app (IGOR) on the Leash skeleton, plus ROS 2 and Gazebo · built spec-first with Kiro

<!-- TODO(human): live URL, video URL -->

## Inspiration

LLMs are very good at turning a sentence into a plan. They are also confidently wrong. That is fine in a chat window, and not fine when the plan moves a forklift-sized robot through a loading dock.

The usual answer is "add a human in the loop", which turns every agent back into a form to fill in. I wanted the opposite: let anyone speak plainly to a system that acts, and put something **deterministic** between the model and the world, so that an unsafe plan simply cannot run, and the operator is told why in plain English.

## What it does

**IGOR** is a warehouse robot fleet you command in plain English. **Leash** is the small TypeScript skeleton underneath, and every command follows one pipeline:

```
words -> LLM -> Plan (catalog names only) -> schema -> compile -> simulate -> every safety rule
                                                                  |
                         REJECTED: plain-English reasons, nothing changes
                         APPROVED: only now does the plan execute
```

The LLM never emits coordinates or ids. It may only name things from a catalog ("aisle-4", "robot-2"), and the plan is simulated in full and checked against every rule before anything happens. Any exception inside a rule, the compiler or the simulator becomes a rejection: rejecting is always acceptable, approving something unsafe never is.

| | **IGOR** |
|---|---|
| World | 3D night-shift warehouse, 4 robots, aisles, chargers, zones |
| You say | "send two robots to clear aisle 4, keep everyone out of the loading dock" |
| Rules | **S1-S8**: no-go zones, collisions, cell swaps, shelves and grid edge, speed and slow zones, human lanes, battery reserve, bounded duration |
| On reject | red ring at the exact cell and tick, robots stay put |
| On approve | the plan plays back with ghost trails in the browser; in ROS mode the signed plan drives robots in Gazebo |

The app runs fully offline in a scripted mode (every example works with no key and no network), and switches to a live LLM through a rate-limited, spend-capped proxy when one is configured.

## Why Frankenstein

Four technologies that should not fit together: a language model, a formal-style rule verifier, ROS 2 Jazzy with Gazebo Harmonic, and a 3D browser console. They are joined by one shared world file, so the same seeded world drives the browser scene, the rules and the Gazebo world. On the ROS side, a gate re-checks S1, S2, S4 and S6 independently in Python and a runtime monitor stops any robot that leaves its approved path. The world model and the ROS 2 side are specified (`.kiro/specs/igor-world`, `.kiro/specs/igor-ros2`) and still being built.

The project began as a Skeleton Crew entry with two apps on the skeleton: IGOR and a simulated cloud operator with rules C1-C6. On 2026-12-02 the cloud operator was retired and the category changed to Frankenstein. It needed no skeleton edits, and its code lives only in git history.

## How I built it

- **Skeleton (`packages/leash`)**: `core` (types, `verify`, `execute`, `replay`, seeded RNG, catalog -> zod schema), `llm` (provider adapters, scripted adapter, fallback, budget guard), `pbt` (fast-check harness), `mcp` (MCP server factory). The core imports only zod: no DOM, no clock, no `Math.random`.
- **App**: React 19 + Vite, three.js through React Three Fiber, zustand stores, a pure domain folder.
- **Property-based testing**: every rule has a `*.prop.test.ts` that checks it against thousands of random worlds and plans, using an oracle that shares no code with the rule. The harness also fails tests that never see a violating case, so a test cannot pass vacuously.
- **Mutation checks**: `npm run mutate` applies 18 realistic weakenings across all 8 rules (off-by-one limits, checking only the first robot, skipping a zone), runs that rule's tests and restores the file. All 18 are killed, so every rule's tests would catch it being weakened (`docs/mutation-report.md`).
- **MCP**: IGOR ships an MCP server with `get_state`, `propose_plan`, `verify_plan` and `replay`. None of them can execute a plan: an MCP-connected agent is itself an untrusted proposer.
- **Deploy**: a static site (landing page plus the app) for Cloudflare Pages with a GitHub Pages mirror, and a Cloudflare Worker + Durable Object proxy that enforces per-IP limits and daily and total spend caps atomically before any LLM call. An independent review of the Worker found no way past the caps but found ways to drain them; those were closed. The proxy now accepts only Leash's own prompt shape and plan-shaped replies, keys rate limits by IPv6 /64, and rejects oversized bodies before reading them.

### Built with Kiro

- **Specs and steering**: nine active specs (`.kiro/specs`, EARS requirements, design, tasks; two retired ones are in `.kiro/specs/archive`) were written before any code, and seven steering files (`product`, `tech`, `structure`, `safety-rules`, `ui-theme`, `world-building`, `ros2`) kept every run consistent: purity rules, rule ids, "never weaken a rule", one shared UI standard.
- **Hooks (4)**: typecheck on save, property tests whenever a rule or the skeleton changes, MCP docs regenerated when a server changes, and a skeleton-freeze reminder.
- **Who wrote what**: every line of app code was written by Kiro CLI build agents from briefs that point at a spec; `LOG.md` has the runs, with their numbers and each deviation as a `Finding:`. Claude Code only orchestrated and verified each step (typecheck, lint, all tests, property tests, build, screenshots) before committing. Once the orchestrator edited some CSS itself; that edit was reverted and Kiro redid it from a brief.
- **MCP server**: registered for Kiro in `.kiro/settings/mcp.json`. In one session Kiro made 112 calls to the two servers then registered and tried 54 plans built to slip past the rules (grazing the no-go zone, wrong delete order, exactly at the blast-radius limit, unknown names). 38 were rejected, every verdict was correct, and no unsafe plan was approved. Fourteen of those attacks are now regression tests (`docs/kiro-mcp-session.md`; 25 of the 54 targeted IGOR, the rest the retired app).
- **Custom agents (2)**: `rule-auditor` (read-only, plus the MCP server, may write only its report) audited the rules against the steering and their property tests. For the 8 IGOR rules it found 5 OK and 3 concerns (`docs/rule-audit.md`). `leash-builder` carries the build rules (frozen skeleton, never weaken a rule, verify before done) and closed the audit's test gaps.
- **Skeleton freeze**: the skeleton was tagged `leash-v1` before the apps were built. The second app needed zero skeleton changes: the skeleton's source is identical to the tag, and the only diff since is one flaky test whose probability bound was too tight, recorded as a `Finding:`. CI enforces the freeze.
- **Where the numbers stand**: 716 unit and component tests passing (plus 3 documented known-gap markers) and 65 property tests passing, measured with `npx vitest run --maxWorkers=1` and `npm run test:prop`. `npm run docs:numbers:check` fails if this file and the README disagree.

## Challenges I ran into

- **Tests that pass for the wrong reason.** A first property test never generated a plan long enough to break its rule (`fc.array` favours short lists). The harness's non-vacuity guard caught it (0 of 400 cases violated) and the generator now draws the length uniformly.
- **Designing one skeleton for different worlds.** Robots act per tick; other domains act per step and need operator grants. Grants, per-step actions and running aggregates had to fit one `Domain` interface before the first app existed. It worked: the second app needed no skeleton edits, and removing it needed none either.
- **Making the UI explain itself.** A rejection is only useful if the operator sees where and why. IGOR re-derives the offending cell from the same pure domain functions to place the red ring, so the picture can never disagree with the verdict.
- **A test that was right 99.996% of the time.** One skeleton property test claimed that 200 random draws hit every value in a range. That is only very likely, so the suite failed about once in eight runs. Before touching it I checked the generator itself (20,000 draws, evenly spread), then raised the draw count so a miss is effectively impossible, and recorded the change because the skeleton is frozen.
- **Green locally, red on a clean machine.** A rehearsal of CI from a fresh clone failed on `npm ci`: the lockfile had drifted from `package.json`. It passed locally only because `node_modules` already existed. Now the same pipeline runs green from a clean checkout.
- **Auditing the auditors.** An independent Kiro agent reviewed every rule against its property test. It found that two IGOR rules check only where robots end each tick, not the cells they pass through. The planner never produces such moves, but the rules should not depend on that, so a stricter version is ready as a proposal.
- **Changing category in the last days.** Retiring a whole app touched the build, the landing page, CI scripts, the mutation suite, the agents' tool lists and the docs. A grep for the app's name is now the check that nothing was left behind.
- **A small laptop.** Builds, a 3D scene in headless Chrome and hundreds of property tests had to share limited memory, so every run is sequential and capped.

## Accomplishments that I'm proud of

- Every safety rule backed by an independent oracle, plus mutation checks showing the tests bite.
- A skeleton that stayed unchanged while two very different apps came and went on it.
- A free, zero-setup demo with a hard spend ceiling.

## What I learned

- Spec-first work with Kiro pays off most at the boundaries: when the specs pinned down the `Domain` interface, parts of the system could be built without touching each other.
- Property tests need their own tests. Non-vacuity checks and mutation checks found more problems than extra examples would have.
- "Reject when unsure" is easier to build than "approve when safe", and it makes a better product: every rejection is a clear sentence, not a mystery.

## What's next

- The seeded world model and the instanced 3D warehouse (`.kiro/specs/igor-world`).
- ROS 2 Jazzy nodes that accept only signed, Leash-approved plans and drive robots in Gazebo (`.kiro/specs/igor-ros2`).
- Rule packs that teams can review like code, with property tests as the review evidence.
