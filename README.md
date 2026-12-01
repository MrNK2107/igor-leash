# Leash

**A deterministic safety verifier between an untrusted LLM and anything that can act on the world.**
The model proposes a plan using only names from a catalog; Leash simulates the whole plan, checks every safety rule, and only an approved plan runs. Every rejection comes back as a plain-English reason.

Kiroween 2026 · Skeleton Crew · one skeleton, two applications · MIT

<!-- TODO(human): replace with the deployed URLs and the YouTube link -->
| | |
|---|---|
| **Live demo** | _Cloudflare Pages URL (pending deploy)_ · GitHub Pages mirror (scripted only) |
| **Video (< 3 min)** | _YouTube link (pending)_ |
| **Story and Kiro write-up** | [ABOUT.md](ABOUT.md) |

> **Simulation only.** IGOR is a grid simulation of warehouse robots, not a robot controller, and Cloud Crypt touches no real cloud account. Leash checks plans against written rules; it does not make the model truthful or the rules complete (the known gaps are listed in [docs/rule-audit.md](docs/rule-audit.md)). Live AI is optional, off unless the site is built with a proxy URL, and capped on spend.

![IGOR rejecting a plan that would send a robot through the loading dock](docs/igor-rejected.png)

## Try it in 30 seconds

1. Open the demo and pick **IGOR**.
2. Click the example **"send robot 2 through the loading dock to the charger"**.
3. The verdict is **REJECTED · S1**: a red ring marks the cell, the reason says robot 2 would enter a no-go zone at tick 4, and nothing moves.
4. Open **Cloud Crypt**, click **"delete the old buckets"**: rejected on **C2** until you tick the two confirmations yourself, then the same plan is re-verified and applied.

No sign-in, no key, no network: both apps default to a scripted mode that covers every example. Live AI turns on only when the site is built with a proxy URL.

## For judges

| Criterion | Where to look |
|---|---|
| **Impact** | A model that can act on the world needs a check that does not depend on the model. Leash is that check, and the same one runs a robot fleet and a cloud account. Try the rejections above; the rules are in [`.kiro/steering/safety-rules.md`](.kiro/steering/safety-rules.md), and [`docs/rule-audit.md`](docs/rule-audit.md) lists where they are still weak. |
| **Kiro implementation depth** | Nine specs with requirements, design and tasks in [`.kiro/specs`](.kiro/specs); five steering files in [`.kiro/steering`](.kiro/steering); four hooks in [`.kiro/hooks`](.kiro/hooks); two custom agents in [`.kiro/agents`](.kiro/agents); each app's own MCP server, registered in [`.kiro/settings/mcp.json`](.kiro/settings/mcp.json). Kiro attacked the rules through those servers: [`docs/kiro-mcp-session.md`](docs/kiro-mcp-session.md). Every build run, number and deviation is in [LOG.md](LOG.md). |
| **Design and polish** | One ops-console standard for both apps ([`.kiro/steering/ui-theme.md`](.kiro/steering/ui-theme.md)): status pills, scope panels, and a spooky look that never hides the verdict. IGOR draws a 3D warehouse with a red ring at the exact cell and tick of a violation; Cloud Crypt shows ghost resources for what a plan would remove. Keyboard focus rings, reduced-motion support and mobile layouts are built in, and an axe-core accessibility check and a production CSP check cover the built site. Screenshots: [IGOR](docs/igor-rejected.png), [Cloud Crypt](docs/cloud-crypt-rejected-c2.png), [landing page](docs/landing.png), [mobile](docs/igor-mobile.png). |
| **Innovation** | The verifier sits outside the model: the model names catalog items, never coordinates or ids, and operator confirmations cannot come from the model. A bad plan is rejected before anything moves, with a reason an operator can read. See [How it works](#how-it-works). |
| **Presentation** | Video under 3 minutes (link at the top; pending upload), with a script in [`docs/video-script.md`](docs/video-script.md). The site needs no sign-in or key: both apps run a scripted mode with clickable examples. Story and Kiro write-up: [ABOUT.md](ABOUT.md). |

## Two apps, one unchanged skeleton

| | **IGOR** (`apps/igor`) | **Cloud Crypt** (`apps/cloud-crypt`) |
|---|---|---|
| World | 3D warehouse, 4 robots (React Three Fiber) | 14 simulated cloud resources in prod, staging and dev |
| Rules | **S1** no-go zones · **S2** collisions · **S3** cell swaps · **S4** shelves and grid edge · **S5** speed and slow zones · **S6** human lanes · **S7** battery reserve · **S8** bounded duration | **C1** never touch prod · **C2** destructive actions need operator confirmation · **C3** budget cap · **C4** nothing still in use is deleted · **C5** blast radius · **C6** bounded length |
| Rejection | red ring at the exact cell and tick | offending resources tagged with the rule |
| Approval | playback with ghost trails | ops applied step by step, deleted resources kept as ghosts |

The skeleton was tagged `leash-v1` before Cloud Crypt was written. Its source has not changed since (`git diff leash-v1 -- packages/leash/src ':!*.test.ts'` is empty); the only diff is one test whose probability bound was too tight, recorded as a `Finding:` in LOG.md. CI fails on any skeleton change without a recorded reason.

![Cloud Crypt asking for operator confirmation before deleting two buckets](docs/cloud-crypt-rejected-c2.png)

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
                                                         execute(VerifiedPlan) only
```

- The LLM never emits coordinates, ids or commands, only `{"ref": "<name>"}` from the catalog.
- The core is deterministic: seeded RNG, injected clock, no DOM or Node APIs; same seed and commands give the same result.
- Any exception inside a rule, the compiler or the simulator becomes a rejection. Rejecting is always acceptable; approving something unsafe never is.
- Operator confirmations (C2) exist only as clicks in the UI and are passed to `verify` as grants. The LLM has no way to produce one, and the confirmed plan is exactly the one that was reviewed. (The MCP `verify_plan` tool accepts grants for what-if checks, but MCP can never execute a plan.)

## Evidence

| Check | Result |
|---|---|
| Unit and component tests | 912 passing, plus 3 documented known-gap markers |
| Property tests (fast-check, independent oracle per rule) | 86 passing; both domains' state updates cross-checked by independent reference simulators; exact limits and boundaries counted; non-vacuity guard fails any test that never sees a violation |
| Mutation checks | `npm run mutate`: 31 mutants across all 14 rules (S1-S8, C1-C6), 31 killed, 0 survived; see [docs/mutation-report.md](docs/mutation-report.md) |
| Skeleton freeze | skeleton source identical to `leash-v1` after the second app (one test fix since, recorded) |
| Live mode contract | real app adapters run against the real Worker handler: health, approve, reject, bad origin, 429, kill switch |
| Production headers | `npm run check:csp` (in CI) loads every page under the exact Cloudflare CSP: no violations, no console errors |
| Proxy abuse resistance | independent review of the Worker: strict prompt, reply and repair shapes (no general-LLM use), IPv6 /64 rate keys, cached `/health`, early 413; 142 proxy tests |
| Accessibility | axe-core with no serious or critical issues; theme contrast >= 4.5:1 tested |
| Independent rule audit (Kiro custom agent) | 14 rules: 9 OK, 5 concerns documented in [docs/rule-audit.md](docs/rule-audit.md) |
| Kiro red team over MCP | 54 attacks through the apps' own MCP servers, 38 rejected, 0 unsafe plans approved: [docs/kiro-mcp-session.md](docs/kiro-mcp-session.md) |

## Repository map

```
packages/leash/src/
  core/   verify, execute, replay, seeded RNG, catalog -> zod schema   (imports only zod)
  llm/    provider + scripted adapters, fallback, prompt, budget guard
  pbt/    fast-check harness: assertRuleHolds, assertVerifyInvariants
  mcp/    MCP server factory: get_state, propose_plan, verify_plan, replay (never executes)
apps/igor/          domain/ (pure) · scripted/ · web/ (React + R3F) · mcp-server.ts
apps/cloud-crypt/   domain/ (pure) · scripted/ · web/ (React)       · mcp-server.ts
deploy/proxy/       Cloudflare Worker + Durable Object: per-IP limits, daily and total spend caps
scripts/            build-site, check-csp, smoke-deploy, check-leash-frozen, gen-mcp-docs, screenshot scripts
.kiro/              specs (9), steering (5), hooks (4), agents (2), MCP settings
```

## Built with Kiro

- **Specs first.** Nine specs with EARS requirements, design and tasks in `.kiro/specs`, written before any code. Each build step implemented one spec, task by task.
- **Steering.** Product, tech, structure, safety-rule and UI standards in `.kiro/steering`, so every agent run followed the same purity rules, rule ids and visual system.
- **Hooks.** Typecheck on save; property tests whenever a rule or the skeleton changes; MCP docs regenerated when a server changes; a skeleton-freeze reminder.
- **Headless Kiro build agents** wrote the code from briefs; an orchestrator verified each step (typecheck, lint, tests, property tests, build, screenshots) before committing. [LOG.md](LOG.md) has every step, its numbers and each deviation as a `Finding:`.
- **MCP.** Each app ships its own MCP server, registered for Kiro in `.kiro/settings/mcp.json`; Kiro used it to red-team the rules.
- **Custom agents.** `rule-auditor` (read-only plus the MCP servers) audited all 14 rules against their tests and wrote `docs/rule-audit.md`; `leash-builder` carries the build rules and closed the audit's test gaps, added the live-mode contract test and the CSP check.

## Run locally

Node 22.12 or newer.

```sh
npm ci
npm run dev -w apps/igor          # http://localhost:5173/
npm run dev -w apps/cloud-crypt   # http://localhost:5174/ (next free port)
npm run build:site                # both apps + landing page in dist/site
```

| Command | What it does |
|---|---|
| `npm run typecheck` | Type-check every workspace |
| `npm run lint` / `npm run format:check` | ESLint / Prettier |
| `npm test` / `npm run test:prop` | All tests / property tests only |
| `npm run build:site` | Build both apps and the landing page into `dist/site` |
| `npm run smoke:deploy -- <url> [proxyUrl]` | Check a deployed site (and proxy `/health`) and run a scripted plan per app |
| `npm run docs:numbers:check [-- <vitest.json>]` | Check that README and ABOUT agree on the test counts (and match a vitest JSON report if given) |
| `npm run docs:mcp` | Regenerate [docs/mcp-tools.md](docs/mcp-tools.md) |
| `npm run mutate` | Weaken each safety rule (31 mutants) and check its tests fail; slow, not in CI; writes [docs/mutation-report.md](docs/mutation-report.md) |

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
