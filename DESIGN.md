# Leash: design

Category: Frankenstein (changed from Skeleton Crew on 2026-12-02). Deadline Dec 4 2026 2:00 PM PT.
Leash is a lean TypeScript skeleton that puts a deterministic safety verifier between an untrusted LLM and anything that can act on the world. One app is built on it: **IGOR**, a warehouse robot fleet you command in plain English. It runs in a 3D browser console and, in ROS mode, drives robots in Gazebo through ROS 2 nodes. A language model, a rule verifier, ROS 2 with Gazebo and a 3D console are stitched together by one shared world file. The second demo app, a simulated cloud operator, was retired on 2026-12-02 and lives only in git history.

## 1. Pipeline

```
text ──► LLM adapter ──► Plan (named refs only) ──► zod schema vs Catalog
                                                      │
                          Domain.compile (bind names, plan actions)
                                                      │
                          simulate -> Trace -> every Rule.check
                                                      │
              ┌──────────── rejected(Violation[]) ◄───┴───► approved(VerifiedPlan)
              ▼                                                   ▼
   plain-English reasons, nothing moves                   execute(VerifiedPlan) only
```

Principles: LLM output is untrusted input; the LLM never emits coordinates or ids; the core is deterministic (seeded RNG, injected clock/tick); rejecting is always fine, approving something unsafe never is (any exception inside a rule, `compile` or `apply` becomes a rejection); every external input is parsed with zod.

## 2. Layout and dependency rules

```
packages/leash/        skeleton (one workspace, subpath exports)
  src/core/            "leash"       types, verify, execute, replay, rng, catalog->schema
  src/llm/             "leash/llm"   adapters, planFromText, budget guard, scripted, fallback
  src/pbt/             "leash/pbt"   fast-check harness
  src/mcp/             "leash/mcp"   MCP server factory
apps/igor/             src/world (seeded world, pure) · src/domain (pure) · src/web (React/R3F) · src/scripted · src/mcp-server.ts
ros/                   ROS 2 Jazzy colcon workspace (igor_description, igor_gazebo, igor_gate, igor_executor, igor_monitor, igor_bringup)
deploy/leash-bridge/   Node: Leash verify + HMAC sign, heartbeat, e-stop; talks to ROS only through rosbridge
deploy/proxy/          Cloudflare Worker + Durable Object: rate-limited, spend-capped LLM proxy
scripts/               check-leash-frozen.mjs, gen-mcp-docs.mjs, build-site.mjs
```

Rules (enforced by ESLint `no-restricted-imports` + a test that greps imports):
- `core` imports only `zod`. No DOM, no Node APIs, no `Date.now()`, no `Math.random()`, no `crypto.randomUUID`.
- `llm` may use injected `fetch` and injected `Clock`; no Node-only APIs (runs in browser and Worker). Imports `core` only.
- `pbt` imports `core` + `fast-check`. Never imported by app runtime code, only by `*.test.ts`.
- `mcp` imports `core` + `@modelcontextprotocol/sdk`. Node only; never bundled into web.
- `apps/*/src/domain` imports `leash` (core) + `zod` only, same purity rules as core. `src/web` may import `domain`, `leash/llm`; `domain` never imports `web`.
- `deploy/proxy` imports `leash/llm` only and never imports an app.
- Skeleton freeze: `leash-v1` git tag at the Nov 22 checkpoint. Any later change under `packages/leash/src` must have a `Finding:` line in `LOG.md` (checked by `scripts/check-leash-frozen.mjs`). The skeleton was written for two apps and needed no edit when the second one was built, nor when it was retired.

## 3. Skeleton API (target signatures)

```ts
// ---- leash (core) ----
export type Result<T, E> = { ok: true; value: T } | { ok: false; error: E };

export type Ref = { ref: string };                              // catalog name, e.g. "aisle-4"
export type ArgValue = Ref | readonly Ref[] | number | boolean | string; // string only for enum args
export interface PlanStep { verb: string; args: Record<string, ArgValue> }
export interface Plan { summary: string; steps: readonly PlanStep[] }

export type ArgSpec =
  | { kind: 'ref'; entity: string; many?: boolean }
  | { kind: 'int'; min: number; max: number }
  | { kind: 'enum'; values: readonly string[] };
export interface VerbSpec { description: string; args: Record<string, ArgSpec> }
export interface Catalog {
  verbs: Record<string, VerbSpec>;
  entities: Record<string, readonly { name: string; summary: string }[]>;
}
export function planSchemaFor(catalog: Catalog): z.ZodType<Plan>; // unknown names/verbs fail parse

export interface Violation { rule: string; message: string; step?: number; subject?: string }
// reserved rule ids: "schema" (bad plan), "resolve" (name did not bind), "internal" (a rule threw)

export interface Trace<S, A> {
  initial: S;
  steps: readonly { action: A; state: S }[];
  grants: ReadonlySet<string>;        // operator confirmations, supplied out-of-band, never by the LLM
}
export interface Rule<S, A> {
  id: string;                          // stable, e.g. "S1", "C2"
  description: string;                 // one line, shown in docs and MCP
  check(trace: Trace<S, A>): readonly Violation[];
}
export function perStep<S, A>(id: string, description: string,
  f: (prev: S, action: A, next: S, i: number) => readonly Violation[]): Rule<S, A>;

export interface Env { rng: Rng; grants: ReadonlySet<string> }
export interface Domain<S, A> {
  readonly id: string;
  readonly stateSchema: z.ZodType<S>;
  readonly actionSchema: z.ZodType<A>;
  readonly rules: readonly Rule<S, A>[];
  catalog(state: S): Catalog;                                    // what the LLM may name
  compile(plan: Plan, state: S, env: Env): Result<readonly A[], readonly Violation[]>; // bind names, plan actions
  apply(state: S, action: A): S;                                 // pure transition
  describeAction(a: A): string;                                  // plain English
}

declare const verifiedBrand: unique symbol;
export interface VerifiedPlan<A> { readonly [verifiedBrand]: true; readonly plan: Plan; readonly actions: readonly A[] }
export type Verdict<A> =
  | { status: 'approved'; verified: VerifiedPlan<A> }
  | { status: 'rejected'; violations: readonly Violation[] };

export function verify<S, A>(d: Domain<S, A>, state: S, plan: unknown,
  opts?: { grants?: Iterable<string>; seed?: number }): Verdict<A>;   // total: never throws
export function execute<S, A>(d: Domain<S, A>, state: S, v: VerifiedPlan<A>): S; // only accepts a VerifiedPlan
export function replay<S, A>(d: Domain<S, A>, state: S, v: VerifiedPlan<A>): Trace<S, A>;
export interface Rng { next(): number; int(min: number, max: number): number }
export function createRng(seed: number): Rng;                      // mulberry32
```

```ts
// ---- leash/llm ----
export interface LlmRequest { system: string; user: string; maxOutputTokens: number }
export interface LlmReply { text: string; costUsd: number; mode: 'live' | 'scripted' }
export interface LlmError { kind: 'rate_limited' | 'budget_exhausted' | 'unavailable' | 'bad_output'; message: string; retryAfterSec?: number }
export interface LlmAdapter { readonly name: string;
  complete(req: LlmRequest, caller: { clientId: string }): Promise<Result<LlmReply, LlmError>> }

export function planFromText(a: LlmAdapter, text: string, catalog: Catalog,
  opts?: { clientId?: string; maxRepairs?: 0 | 1 }): Promise<Result<Plan, PlanError>>; // JSON parse -> planSchemaFor; one repair try

export interface Clock { now(): number }
export interface BudgetConfig { model: string; dailyCapUsd: number; totalCapUsd: number;
  perIp: { perMinute: number; perDay: number }; maxInputChars: number; maxOutputTokens: number }
export interface BudgetStore { add(key: string, by: number, ttlSec: number): Promise<number> } // atomic add-and-return
export interface BudgetGuard {
  admit(clientId: string, worstCaseUsd: number): Promise<Result<Ticket, LlmError>>;
  settle(t: Ticket, actualUsd: number): Promise<void>;
}
export function createBudgetGuard(cfg: BudgetConfig, store: BudgetStore, clock: Clock): BudgetGuard;
export function withBudget(inner: LlmAdapter, guard: BudgetGuard, pricing: Pricing): LlmAdapter;
export function httpProxyAdapter(url: string, fetchFn: typeof fetch): LlmAdapter;      // browser -> proxy
export function createScriptedAdapter(scripts: readonly Script[]): LlmAdapter;         // no key, no network
export function withFallback(primary: LlmAdapter, scripted: LlmAdapter): LlmAdapter;   // degrade, never fail
```

```ts
// ---- leash/pbt ----
export interface RuleHoldsConfig<S, A> {
  domain: Domain<S, A>;
  states: fc.Arbitrary<S>;
  actions: (s: S) => fc.Arbitrary<readonly A[]>;
  violates: (t: Trace<S, A>) => boolean;      // independent, deliberately naive oracle
  numRuns?: number; seed?: number;
  minViolatingRatio?: number;                 // non-vacuity, default 0.05
}
export function assertRuleHolds<S, A>(rule: Rule<S, A>, cfg: RuleHoldsConfig<S, A>): void;
export function assertVerifyInvariants<S, A>(cfg: Omit<RuleHoldsConfig<S, A>, 'violates'>): void;

// ---- leash/mcp ----
export function createMcpServer<S, A>(d: Domain<S, A>, opts: { name: string; initialState: () => S; seed: number }): McpServer;
// tools: get_state() · propose_plan({plan}) · verify_plan({planId, grants?}) · replay({planId})
// No tool executes anything: MCP is read, propose, verify, replay only.
```

## 4. How the app plugs in

The app exports one `Domain`, its scripted demo scripts, and a web UI. Nothing else touches the skeleton.

**IGOR (`apps/igor`)** `Domain<WarehouseState, Tick>`
- State: a grid projected from the World (section 4.1; default `fulfilment`, 70 x 50 cells), blocked cells, zones (`no-go`, `human`, `slow`), up to 6 robots (cell, battery, speed), seed. Action `Tick` = joint move of all robots for one tick. The original 20 x 14 grid survives as a test fixture (`apps/igor/test/fixtures/classic.ts`), so every property test runs on both.
- Catalog verbs: `move_robots {robots: robot[], to: place}`, `clear_aisle {aisle, robots: int}`, `avoid {zones: zone[]}`, `charge {robots}`. Entities: `robot`, `aisle`, `zone`, `place`.
- `compile` binds names, then runs A* with a reservation table to emit Ticks. The planner knows shelves and grid bounds only; zones are the verifier's job (so "send robot 2 to the loading dock" is planned, then rejected by S1/S6). `avoid` adds planner constraints so "keep everyone out of the loading dock" reroutes around it.
- Rules S1-S9 (see `.kiro/steering/safety-rules.md`), each a `Rule` in `src/domain/rules/`. S9 (load-aware motion, igor-amr 28) is checked by Leash and re-checked by the Python gate, which also re-checks S1, S2, S4 and S6.
- Demo peak: "Send robot 1 to dock door 3" -> `rejected: S1 "Robot 1 would enter the dock edge at dock door 3, which is a no-go zone. This happens at tick 26."`, nothing moves.
- ROS 2 mode: section 4.2.
- Skeleton reuse test: `git diff leash-v1 -- packages/leash/src` must be empty at release, or each change has a `Finding:` in LOG.md.

### 4.1 World model: one seeded world, four consumers

Spec: [`.kiro/specs/igor-world`](.kiro/specs/igor-world/design.md); steering: `world-building.md`.

```
buildWorld(mapId, seed) -> World          apps/igor/src/world (pure data, imports only its own files)
   ├─► browser scene      web/scene: instanced racking, docks, trailers, people, markings, URDF robots
   ├─► Leash rules        domain/fromWorld.ts: toWarehouseState(world, scenario, seed) -> S1-S9
   ├─► Gazebo             npm run ros:export: <map>.sdf, <map>.world.json, bridge + robots YAML
   └─► Nav2 fields        world/safetyFields.ts -> collision_monitor.yaml, sensors.yaml (same export)
```

- Metres, +X east, +Z south, +Y up; one planning cell is 1 m. Every element has a stable id and a human name ("Dock door 3", "Rack C-east").
- Map `fulfilment` (70 x 50 m): 8 racked aisles (16 runs, 22 bays x 5 levels), bulk store, 6 dock doors with trailers, packing with conveyors and workstations, 6 chargers, office and break room, floor markings, signs, 6 people and a forklift. Scenarios `night-pick` and `blocked-aisle` (`?map=&scenario=&seed=`). `cross-dock` and `cold-store` were cut.
- Zones come from the layout (dock edges are no-go, walkways and the forklift lane are human, conveyor heads are slow). `validateWorld` checks that every charger is reachable without crossing a no-go or human zone.
- World hash: FNV-1a 64 over integer-only canonical JSON, `fc9ef371e303d818` for `fulfilment` (equal for seeds 1-20, which change decor only). The gate refuses a plan for another hash, and the browser refuses a recording made on another world.
- `buildWorld` takes 1.4 ms warm (median); the A* planner on `fulfilment` has p95 1.5-2.0 ms per plan (`npm run bench:planner`).
- One safety-field file, `world/safetyFields.ts` (speed bands, footprint, lidar), drives the browser fields and browser lidar and the generated `collision_monitor.yaml`. A Kiro hook runs `ros:export --check` whenever a world file changes.

### 4.2 ROS 2 side

Specs: [`.kiro/specs/igor-ros2`](.kiro/specs/igor-ros2/design.md) (core) and [`.kiro/specs/igor-amr`](.kiro/specs/igor-amr/design.md) (body, senses, Z3, reflexes, recorder). Steering: `ros2.md`. Operator guide: [`ros/README.md`](ros/README.md).

```
leash-bridge (Node, Windows)        verify with Leash (Gazebo battery into S7), HMAC-SHA256 sign, 100 ms heartbeat
   │  rosbridge allowlist: publish /igor/plan_request, heartbeat, estop_request, reset_request; read /igor/ui/**
   ▼
leash_gate (Python)                 signature, canonical body, world hash, busy, replay + 30 s, stale start 0.25 m,
   │                                teleop, Python S1 S2 S4 S6 S9, Z3 proof of every straight segment
   ▼ /igor/plan_gated
igor_executor                       per-tick waypoints with a tick barrier -> cmd_vel_nav
   ▼
igor_monitor                        only writer of cmd_vel_safe: corridor, no-go/human footprint, e-stop, bumper,
   │                                heartbeat 0.5 s, stale odometry, teleop envelope; tower light state
   ▼ cmd_vel_safe
nav2_collision_monitor (robots 1-2) lidar velocity polygons from safetyFields.ts; can only slow or stop
   ▼ cmd_vel
Gazebo Harmonic                     6 URDF AMRs; odometry, scans, battery (0-100, relayed as 0-1), bumper
igor_ui_relay -> /igor/ui/**        read-only mirrors for the browser, the bridge and the recorder
rosbag2 (MCAP)                      /igor/ui/frame, /igor/ui/events, verdicts, violations -> replay JSON + Foxglove
```

- **Gate.** `igor_gate/gate.py::decide` runs the checks in the order above and the first failure is the verdict (`gate.signature`, `gate.schema`, `gate.world`, `gate.busy`, `gate.replay`, `gate.stale`, `gate.teleop`, S1/S2/S4/S6/S9, `gate.proof`). A crash inside a check is a `gate.schema` rejection, and a rejection never advances the replay memory. A signed plan that fails the Python rules or Z3 means Leash and the gate disagree, so it is logged as a `Finding:`.
- **Differential tests.** `npm run ros:fixtures` writes 255 plans (131 fulfilment, 124 classic) with Leash's per-rule verdicts from the TypeScript domain. The Python checks give the same verdict, first violating tick and robots on every plan.
- **Z3.** `proof.py` uses exact rationals, one query per segment with a disjunction over candidate rectangles, and a 200 ms timeout per segment; a timeout is a rejection. It agrees with a closed-form oracle (which imports nothing from the gate) on 665 segments.
- **Executor.** Follows the gated plan tick by tick, never commands a speed whose protective field would reach past the far edge of its target cell, and settles within 0.05 m of each final cell. After 3 s of sim time the plan ends only when every robot that moved is within 0.15 m and nearly stopped (hard cap 15 s, with a WARN naming each robot).
- **Monitor.** Has its own world reader (it never imports the gate). Takes the corridor from the gated plan, latches stops, and releases e-stop and bumper latches only on a signed reset with a reason. Executor and monitor ignore a latched plan whose start cells do not match the robots, so an old plan cannot run twice after a restart.
- **Bridge.** `deploy/leash-bridge` is the only holder of `LEASH_GATE_KEY` (never logged; the demo greps every log for it). HTTP on `127.0.0.1` only: `/plan`, `/estop`, `/reset`, `/state`, `/health`. It refuses to verify on battery data older than 2 s, a world-hash mismatch, a robot between cells, or a safety node that is not active.
- **Allowlist.** rosbridge 2.7.1 has separate publish and subscribe globs. A refused operation is dropped on the server with a log line and no client message. rosapi's `params_glob: "[]"` refuses the parameter services.
- **MCAP.** `record:=true` records uncompressed MCAP. `scripts/mcap-to-replay.mjs` decodes `std_msgs/String` CDR, validates frames with the browser's own zod schemas and writes `apps/igor/public/replay/fulfilment-night-pick.replay.json` (1654 frames, 24 events, 331.5 s). The site serves the MCAP with a CORS rule for Foxglove only; the CSP is unchanged.
- **Leash-off demo.** `leash_off_demo.launch.py` (no gate, no monitor) exists for the video cold open only. It refuses to start without an explicit environment variable, and a test fails if anything else references it.
- Not built: lifecycle versions of the gate, executor and monitor (igor-amr 11), the `SubmitPlan` service, the camera-to-human-zone stretch and rule S9.

## 5. LLM budget and fallback

Goal: free and unrestricted for judges until Jan 29 2027, with a hard ceiling on spend and a complete zero-key mode.

- **Scripted mode is the default and always works.** `createScriptedAdapter` maps normalized phrases (lowercase, strip punctuation, token-set match) to canned Plans, plus clickable example chips. Unmatched text answers "Demo mode understands these phrases" and shows the chips. Covers every video and README scenario for both apps.
- **Live mode** is an opt-in toggle ("Live AI"), enabled only if `GET /health` on the proxy returns `{live:true}`. Browser -> `httpProxyAdapter` -> Worker -> provider. Provider key lives only as a Worker secret.
- **Guard (in the Worker, `createBudgetGuard`)**, defaults overridable by env: cheap small model (`LLM_MODEL`), `maxInputChars` 280, `maxOutputTokens` 512, per-IP 6/min and 40/day (IP hashed with a daily salt, never stored raw), `dailyCapUsd` 2, `totalCapUsd` 40. Worst-case cost is reserved before the call and settled after; counters live in one Durable Object so the cap is atomic.
- **Degrade, never fail:** `withFallback` switches to scripted on `rate_limited`, `budget_exhausted`, `unavailable`, timeout (6 s) or `bad_output` after one repair try. The UI shows a badge: `LIVE AI` or `DEMO · scripted` with the reason in text.
- The LLM only sees the catalog (names + summaries) and the user text; its output is parsed by `planSchemaFor(catalog)`, so a hallucinated name or coordinate fails before any rule runs.
- Kill switch: env `LIVE_ENABLED=false` makes `/health` report `live:false`; the site keeps working.
- **Open-relay guard (added 2026-12-01 after an independent review):** the Worker accepts only system prompts with Leash's exact preamble and catalog grammar (printable ASCII, short lines), only repair requests in the exact `buildRepairPrompt` shape, and only replies that are plan-shaped (`summary` <= 200 chars, <= 50 steps, every verb declared in the prompt); anything else is refused before any budget is spent (`deploy/proxy/src/guard.ts`). Per-IP keys use the IPv6 /64 prefix; `/health` is cached 15 s per isolate; bodies over 32 KB get 413 before being read.
- zod runs in jitless mode in both apps, so no `eval` happens under the site's CSP (`script-src 'self'`).

## 6. Test strategy

Vitest everywhere; fast-check via `leash/pbt`. Unit/example tests sit next to source (`*.test.ts`), property tests as `*.prop.test.ts`.

| Area | Property tests (fast-check) | Example/golden tests |
|---|---|---|
| core | `verify` total and deterministic; approved implies every rule clean on re-run; unknown name/verb/coordinate always rejected (`schema`/`resolve`); a throwing rule yields rejection | brand: `execute` rejects unverified input (type test) |
| IGOR | **S1-S9 each get `assertRuleHolds`**, plus A* reservation table: no vertex or swap conflicts for random starts/goals; same seed = same Ticks | demo peak golden; "clear aisle 4" golden |
| llm | budget guard never admits beyond daily/total cap or per-IP limits for any request sequence; settle never lowers spend below actual; scripted adapter deterministic; fallback always returns a Plan result for scripted-covered text | `planFromText` repair path |
| pbt | harness catches a deliberately broken rule (mutation self-test) and fails on vacuous generators | |
| mcp | tool inputs/outputs round-trip through zod; `replay` equals `execute` trace | in-memory MCP client smoke test |
| web | none property-based | store tests (zustand) in jsdom; manual video script |

Added during the 2026-12-01 night run:
- **Mutation testing** (`npm run mutate`): 21 realistic weakenings across S1-S9, each must make its rule's tests fail; rule files are restored and checked byte-identical (`docs/mutation-report.md`).
- **Independent reference simulators** for both domains' `apply` (`apps/*/test/reference-apply.ts`, types-only imports) cross-check every state the oracles read.
- **Boundary and non-vacuity counters**: exact limits (S5, S7, S8, C5, C6), cost exactly at the cap (C3), walled-off robots (S7), two human zones (S6), empty plans.
- **Live-mode contract** (`deploy/proxy/test/contract.test.ts`): the apps' real stores and adapters against the real Worker handler.
- **Production CSP check** (`npm run check:csp`, in CI): every page under the exact `_headers` policy in headless Chrome.
- **Known gaps as markers**: `apps/igor/test/known-gaps.test.ts` pins S2/S3 pass-through and S6 end-inside behaviour with `it.fails`; a stricter version waits on branch `proposal/strict-s2-s3-s6` for the owner.

Every rule change needs its property test change in the same commit. `npm run typecheck` and `npm test` before finishing any task; `npm run test:prop` runs `*.prop.test.ts` only (used by the hook).

## 7. Deploy plan

- One static site built by `scripts/build-site.mjs`: `/` landing (the Frankenstein story, the organ diagram as inline SVG, buttons for the demo, the Gazebo recording and Foxglove) and `/igor/`. Hosted on Cloudflare Pages (free, no login for visitors). GitHub Pages mirror of the same build (scripted mode only) as a fallback URL in the README.
- Proxy: `deploy/proxy` Worker `leash-proxy` + one Durable Object (`BudgetDO`) on the free plan; CORS limited to the site origins. Env: `LLM_API_KEY` (secret), `LLM_MODEL`, `DAILY_CAP_USD`, `TOTAL_CAP_USD`, `LIVE_ENABLED`. Documented in `.env.example`; no secrets in the repo.
- Provider-side monthly spend limit also set at the provider dashboard as a second cap.
- Smoke check `npm run smoke:deploy`: fetch site, fetch `/health`, run one approved and one rejected scripted plan headlessly through the built domain. Run before submission and weekly until Jan 29.
- Video (<3 min) is the primary demo; uploaded public on YouTube. Judges may never open the site.
- README top section: URL, 30-second path (click chip -> see rejection), repo map, how Kiro was used.

## 8. Kiro usage map (for the Technological Implementation score)

Steering (7 files in `.kiro/steering`), ten active specs (`.kiro/specs`, each with EARS requirements), six agent hooks (`.kiro/hooks`, including `ros:export --check` and the ROS Python checks), and the project's own MCP server (`leash/mcp`) used from Kiro to inspect and verify plans while building. `LOG.md` records spec-vs-vibe moments, hook catches and MCP debugging with dates. Specs were written first; code comes from specs. Three custom agents (`.kiro/agents/`): `rule-auditor` (read-only plus the MCP servers; wrote `docs/rule-audit.md`), `leash-builder` (the build rules every brief repeated) and `ros-red-team` (ROS MCP and Leash MCP only, writes only its report). Kiro red-teamed the rules through the apps' own MCP servers (`docs/kiro-mcp-session.md`).

## 9. Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Skeleton plus IGOR, the world model and ROS 2 in the time left | miss deadline | one app only; checkpoints A and B in `.kiro/specs/igor-world/tasks.md`; cut order written down |
| LLM cost abuse | surprise bill | scripted default, atomic caps, per-IP limits, provider-side cap, kill switch |
| Durable Object / Worker free-tier limits hit | live mode off | falls back to scripted; site unaffected |
| LLM output flaky | demo failure | schema + one repair + scripted fallback; video uses scripted-verified phrases |
| 3D perf on judges' laptops | poor first impression | instanced meshes, light cap, 2D-top-down toggle |
| A* plus reservation table bugs (swaps, deadlocks) | S2/S3 false approves | verifier is independent of the planner; S2/S3 property tests with naive oracle |
| Rules weakened to pass tests | unsafe approvals | steering rule + hook + oracle independent of the rule |
| Scope creep (voice, ROS, extra apps) | slip | stretch items ordered in `igor-amr` §14; VDA 5050, SLAM, docking, EKF and extra maps cut |
| Four technologies judged as glued, not stitched | score hit | one shared world file feeds the browser scene, the rules and the Gazebo world; ROS side re-checks the rules independently |
| Hackathon rules: new code only after Oct 30 | disqualification | all code new; no AisleZero code; git history from Nov 13 |
| Stale IDEA.md / ABOUT.md still describe Frankenstein/ROS | confusing judges | rewrite ABOUT.md on D9; IDEA.md marked superseded |

## 10. Build schedule

Ten build days (D1-D10) between Nov 14 and Dec 3. Gap days are buffer for slip, review and classes. Note: a literal run of 10 consecutive days ending Dec 3 would start Nov 24, after the Nov 22 checkpoint, so build days are spread out instead.

| Day | Date | Work (specs) | Done when |
|---|---|---|---|
| D1 | Sat Nov 14 | Workspace scaffold, CI scripts, `leash-core` | core tests + prop tests green; `npm run typecheck` clean |
| D2 | Mon Nov 16 | `leash-pbt-harness`, `leash-llm-and-budget` | harness mutation self-test green; budget prop tests green |
| D3 | Wed Nov 18 | `leash-mcp`, `igor-sim-and-rules` part 1 (state, A*, reservation table) | MCP in-memory smoke test; A* prop tests |
| D4 | Fri Nov 20 | `igor-sim-and-rules` part 2 (S1-S8 + prop tests, scripted scripts) | all S-rule prop tests green; demo-peak golden |
| D5 | Sun Nov 22 | **CHECKPOINT.** `igor-web-ui` minimal: command bar, scripted mode, 3D scene, verdict panel | see below |
| D6 | Wed Nov 25 | second demo app domain and rules (retired 2026-12-02); tag check | skeleton diff vs `leash-v1` empty or logged |
| D7 | Fri Nov 27 | second demo app UI (retired 2026-12-02); IGOR UI polish | go/no-go taken; the app was later cut for the Frankenstein pivot |
| D8 | Sun Nov 29 | `deploy-and-demo-mode`: proxy, site build, live toggle, smoke script | deployed URL passes `smoke:deploy`; live toggle works or falls back |
| D9 | Tue Dec 1 | Polish, a11y pass, README, ABOUT.md, record video | video < 3 min uploaded; README complete |
| D10 | Thu Dec 3 | Final checks, submit on Devpost (morning, PT-safe) | submission confirmation; repo public; `/.kiro` present |

**Checkpoint Nov 22 passes if:** `leash-v1` tagged with core, llm, pbt, mcp; IGOR runs in the browser in scripted mode: type a chip phrase -> robots move; the loading-dock command is rejected in plain English; S1-S8 prop tests and `npm test` green.

**If it fails:** (a) slip of one day or less: continue, drop the 2D toggle and voice. (b) core or IGOR not working: cut to a single-app entry and finish IGOR on Leash. That is the path taken on 2026-12-02, when the category moved to Frankenstein.
**Nov 27 go/no-go:** taken on 2026-12-02 in favour of the single-app fallback (b).
