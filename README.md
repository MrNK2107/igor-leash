# Leash × IGOR

**A deterministic safety verifier between an untrusted LLM and a warehouse robot fleet.**
You command IGOR in plain English. The model proposes a plan using only names from a catalog; Leash simulates the whole plan, checks every safety rule, and only an approved plan runs, first in a 3D browser simulator and, in ROS mode, on robots in Gazebo. Every rejection comes back as a plain-English reason.

Kiroween 2026 · Frankenstein · one app (IGOR) on the Leash skeleton, plus ROS 2 · MIT

<!-- TODO(human): replace with the deployed URLs and the YouTube link -->
| | |
|---|---|
| **Live demo** | _Cloudflare Pages URL (pending deploy)_ · GitHub Pages mirror (scripted only) |
| **Video (< 3 min)** | _YouTube link (pending)_ |
| **Story and Kiro write-up** | [ABOUT.md](ABOUT.md) |

> **Simulation only.** IGOR is a warehouse simulation, not a production robot controller. Leash checks plans against written rules; it does not make the model truthful or the rules complete (the known gaps are listed in [docs/rule-audit.md](docs/rule-audit.md)). Live AI is optional, off unless the site is built with a proxy URL, and capped on spend.

![IGOR rejecting a plan that would send a robot through the loading dock](docs/igor-rejected.png)

## Why Frankenstein

Four technologies that should not fit together, stitched into one system:

| Part | Role |
|---|---|
| A language model | Turns a sentence into a plan of named references. It is untrusted and never writes coordinates or ids. |
| Leash, a formal-style rule verifier | Resolves the names, simulates the plan and checks rules S1-S8. Deterministic TypeScript. |
| ROS 2 Jazzy + Gazebo Harmonic | Runs approved plans on robots in a physics simulation. A gate re-checks the critical rules in Python and a runtime monitor stops a robot that leaves its approved path. |
| A 3D browser console | React Three Fiber scene, plan verdicts, playback and rejection rings, with zero setup in scripted mode. |

One seeded world model feeds the browser scene, the rules and the Gazebo world, so nothing about the world is written twice. The ROS 2 side is specified in [`.kiro/specs/igor-ros2`](.kiro/specs/igor-ros2) and the world model in [`.kiro/specs/igor-world`](.kiro/specs/igor-world); both are still being built.

## Try it in 30 seconds

1. Open the demo and pick **IGOR**.
2. Click the example **"send robot 2 through the loading dock to the charger"**.
3. The verdict is **REJECTED · S1**: a red ring marks the cell, the reason says robot 2 would enter a no-go zone at tick 4, and nothing moves.
4. Click **"send two robots to clear aisle 4, keep everyone out of the loading dock"**: all eight rule chips go green and the plan plays back with ghost trails.

No sign-in, no key, no network: the app defaults to a scripted mode that covers every example. Live AI turns on only when the site is built with a proxy URL.

## For judges

| Criterion | Where to look |
|---|---|
| **Impact** | A model that can act on the world needs a check that does not depend on the model. Leash is that check, and it sits in front of real robot commands. Try the rejections above; the rules are in [`.kiro/steering/safety-rules.md`](.kiro/steering/safety-rules.md), and [`docs/rule-audit.md`](docs/rule-audit.md) lists where they are still weak. |
| **Kiro implementation depth** | Nine active specs with requirements, design and tasks in [`.kiro/specs`](.kiro/specs) (two retired ones in [`.kiro/specs/archive`](.kiro/specs/archive)); seven steering files in [`.kiro/steering`](.kiro/steering); four hooks in [`.kiro/hooks`](.kiro/hooks); two custom agents in [`.kiro/agents`](.kiro/agents); IGOR's MCP server, registered in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json). Kiro attacked the rules through it: [`docs/kiro-mcp-session.md`](docs/kiro-mcp-session.md). Every build run, number and deviation is in [LOG.md](LOG.md). |
| **Design and polish** | An ops-console standard ([`.kiro/steering/ui-theme.md`](.kiro/steering/ui-theme.md)): status pills, scope panels, and a spooky look that never hides the verdict. IGOR draws a 3D warehouse with a red ring at the exact cell and tick of a violation. Keyboard focus rings, reduced-motion support and mobile layouts are built in, and an axe-core accessibility check and a production CSP check cover the built site. Screenshots: [IGOR](docs/igor-rejected.png), [landing page](docs/landing.png), [mobile](docs/igor-mobile.png). |
| **Innovation** | The verifier sits outside the model: the model names catalog items, never coordinates or ids, and a plan without a valid Leash approval never reaches a robot. A bad plan is rejected before anything moves, with a reason an operator can read. See [How it works](#how-it-works). |
| **Presentation** | Video under 3 minutes (link at the top; pending upload), with a script in [`docs/video-script.md`](docs/video-script.md). The site needs no sign-in or key: the app runs a scripted mode with clickable examples. Story and Kiro write-up: [ABOUT.md](ABOUT.md). |

## One app on an unchanged skeleton

| | **IGOR** (`apps/igor`) |
|---|---|
| World | 3D warehouse, 4 robots (React Three Fiber); a generated, seeded world is the next step |
| Rules | **S1** no-go zones · **S2** collisions · **S3** cell swaps · **S4** shelves and grid edge · **S5** speed and slow zones · **S6** human lanes · **S7** battery reserve · **S8** bounded duration |
| Rejection | red ring at the exact cell and tick |
| Approval | playback with ghost trails; in ROS mode, the signed plan goes to the robots |

The skeleton was tagged `leash-v1` before the apps were written. Its source has not changed since (`git diff leash-v1 -- packages/leash/src ':!*.test.ts'` is empty); the only diff is one test whose probability bound was too tight, recorded as a `Finding:` in LOG.md. CI fails on any skeleton change without a recorded reason.

A second demo app, a simulated cloud operator with rules C1-C6, was built on the same skeleton and retired on 2026-12-02 when the project moved to Frankenstein. It needed no skeleton edits and lives only in git history; its specs are in [`.kiro/specs/archive`](.kiro/specs/archive).

## How it works

```
words -> LLM adapter -> Plan (catalog names only) -> zod schema vs catalog
                                                      |
                              Domain.compile: bind names, plan actions
                                                      |
                              simulate -> trace -> every Rule.check
                                                      |
        REJECTED (violations, nothing changes)  <-----+----->  APPROVED (VerifiedPlan)
                                                                 |
                                                  browser playback, or signed plan to ROS 2
```

- The LLM never emits coordinates, ids or commands, only `{"ref": "<name>"}` from the catalog.
- The core is deterministic: seeded RNG, injected clock, no DOM or Node APIs; same seed and commands give the same result.
- Any exception inside a rule, the compiler or the simulator becomes a rejection. Rejecting is always acceptable; approving something unsafe never is.
- On the ROS side, `igor_gate` re-checks S1, S2, S4 and S6 independently in Python (a disagreement is a rejection), and `igor_monitor` stops any robot that leaves its approved path.
- The MCP server (`get_state`, `propose_plan`, `verify_plan`, `replay`) can verify and replay plans but never execute one.

## Evidence

| Check | Result |
|---|---|
| Unit and component tests | 716 passing, plus 3 documented known-gap markers |
| Property tests (fast-check, independent oracle per rule) | 65 passing; the state updates are cross-checked by an independent reference simulator; exact limits and boundaries counted; non-vacuity guard fails any test that never sees a violation |
| Mutation checks | `npm run mutate`: 18 mutants across all 8 rules (S1-S8), 18 killed, 0 survived; see [docs/mutation-report.md](docs/mutation-report.md) |
| Skeleton freeze | skeleton source identical to `leash-v1` after the second app (one test fix since, recorded) |
| Live mode contract | the real IGOR adapters run against the real Worker handler: health, approve, reject, bad origin, 429, kill switch |
| Production headers | `npm run check:csp` (in CI) loads every page under the exact Cloudflare CSP: no violations, no console errors |
| Proxy abuse resistance | independent review of the Worker: strict prompt, reply and repair shapes (no general-LLM use), IPv6 /64 rate keys, cached `/health`, early 413; 135 proxy tests |
| Accessibility | axe-core with no serious or critical issues; theme contrast >= 4.5:1 tested |
| Independent rule audit (Kiro custom agent) | the 8 IGOR rules: 5 OK, 3 concerns documented in [docs/rule-audit.md](docs/rule-audit.md) (the audit also covers the retired C1-C6 as history) |
| Kiro red team over MCP | 54 attacks through the apps' own MCP servers (25 on IGOR, 29 on the retired app), 38 rejected, 0 unsafe plans approved: [docs/kiro-mcp-session.md](docs/kiro-mcp-session.md) |

## Repository map

```
packages/leash/src/
  core/   verify, execute, replay, seeded RNG, catalog -> zod schema   (imports only zod)
  llm/    provider + scripted adapters, fallback, prompt, budget guard
  pbt/    fast-check harness: assertRuleHolds, assertVerifyInvariants
  mcp/    MCP server factory: get_state, propose_plan, verify_plan, replay (never executes)
apps/igor/          domain/ (pure) · scripted/ · web/ (React + R3F) · mcp-server.ts
deploy/proxy/       Cloudflare Worker + Durable Object: per-IP limits, daily and total spend caps
scripts/            build-site, check-csp, smoke-deploy, check-leash-frozen, gen-mcp-docs, screenshot scripts
.kiro/              specs (9 active, 2 archived), steering (7), hooks (4), agents (2), MCP settings
```

The ROS 2 workspace (`ros/`) and the Leash bridge (`deploy/leash-bridge`) are specified in `.kiro/specs/igor-ros2` and are not built yet.

## Built with Kiro

- **Specs first.** EARS requirements, design and tasks in `.kiro/specs`, written before any code. Each build step implemented one spec, task by task.
- **Steering.** Product, tech, structure, safety-rule, world-building, ROS 2 and UI standards in `.kiro/steering`, so every agent run followed the same purity rules, rule ids and visual system.
- **Hooks.** Typecheck on save; property tests whenever a rule or the skeleton changes; MCP docs regenerated when a server changes; a skeleton-freeze reminder.
- **Headless Kiro build agents** wrote the code from briefs; an orchestrator verified each step (typecheck, lint, tests, property tests, build, screenshots) before committing. [LOG.md](LOG.md) has every step, its numbers and each deviation as a `Finding:`.
- **MCP.** IGOR ships its own MCP server, registered for Kiro in `.kiro/settings/mcp.json`; Kiro used it to red-team the rules.
- **Custom agents.** `rule-auditor` (read-only plus the MCP server) audited the rules against their tests and wrote `docs/rule-audit.md`; `leash-builder` carries the build rules and closed the audit's test gaps, added the live-mode contract test and the CSP check.

## Run locally

Node 22.12 or newer.

```sh
npm ci
npm run dev -w apps/igor          # http://localhost:5173/
npm run build:site                # the app + landing page in dist/site
```

| Command | What it does |
|---|---|
| `npm run typecheck` | Type-check every workspace |
| `npm run lint` / `npm run format:check` | ESLint / Prettier |
| `npm test` / `npm run test:prop` | All tests / property tests only |
| `npm run build:site` | Build the app and the landing page into `dist/site` |
| `npm run smoke:deploy -- <url> [proxyUrl]` | Check a deployed site (and proxy `/health`) and run one approved and one rejected scripted plan |
| `npm run docs:numbers:check [-- <vitest.json>]` | Check that README and ABOUT agree on the test counts (and match a vitest JSON report if given) |
| `npm run docs:mcp` | Regenerate [docs/mcp-tools.md](docs/mcp-tools.md) |
| `npm run mutate` | Weaken each safety rule (18 mutants) and check its tests fail; slow, not in CI; writes [docs/mutation-report.md](docs/mutation-report.md) |

## Deploy

The site is static (`dist/site`) and hosted on Cloudflare Pages; `.github/workflows/pages.yml` mirrors the scripted-only build to GitHub Pages. Live AI is optional and goes through `deploy/proxy`, a Cloudflare Worker that keeps the provider key as a secret, validates every request, rate-limits per hashed client address and enforces daily and total spend caps atomically in a Durable Object before any provider call. Runbook: [deploy/proxy/README.md](deploy/proxy/README.md).

## Freezing the skeleton (`leash-v1`)

`packages/leash/src` is frozen once the skeleton is finished. CI runs `node scripts/check-leash-frozen.mjs`, which compares it with the git tag `leash-v1`. A difference passes only if `LOG.md` has a `- Finding:` line in a `## yyyy-mm-dd ...` section dated on or after the day of the change.

Tag the skeleton once, on the commit where it is done and green:

```sh
npm run typecheck && npm test && npm run test:prop
git tag -a leash-v1 -m "Leash skeleton v1"
git push origin leash-v1
```

CI fetches tags, so push the tag before relying on the check. Without the tag the script prints a notice and exits 0. To change the skeleton later, make the change, add a `- Finding:` line to today's `LOG.md` section saying why, and commit both together. Do not move the tag.

## License

[MIT](LICENSE)
