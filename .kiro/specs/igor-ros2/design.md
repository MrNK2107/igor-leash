# igor-ros2: design

## 1. Overview

The browser simulator stays the zero-setup path for judges. ROS mode adds a second runtime for the same World: Gazebo Harmonic drives diff-drive AMRs, and nothing reaches a wheel without a Leash approval that a Python gate checks again.

```
 browser console (ROS live)          Windows Node                         WSL2 Ubuntu 24.04, ROS 2 Jazzy
 ───────────────────────────         ─────────────────────────            ───────────────────────────────────────────────
 command / chip ──HTTP 127.0.0.1──►  leash-bridge                          rosbridge_server :9090
                                     buildWorld + toWarehouseState              │
                                     Leash verify (S1-S8)                       ▼
                                     ├─ rejected: /igor/verdict only  ──► /igor/verdict
                                     └─ approved: canonical body,       ──► /igor/plan_approved ──► leash_gate
                                        HMAC-SHA256 (LEASH_GATE_KEY)                               signature, world hash,
                                                                                                   replay/expiry, stale start,
                                                                                                   Python S1 S2 S4 S6 S9
                                                                                                     │ reject: /igor/verdict
                                                                                                     ▼ accept
                                                                                                   /igor/plan_gated
                                                                                                     ▼
                                                                                                   igor_executor (tick barrier)
                                                                                                     │ /igor/robot_n/cmd_vel_nav
                                                                                                     ▼
                                                                    /igor/violations ◄──────────  igor_monitor (S1, S6, corridor,
                                                                    (executor holds)              watchdog) ── only writer of
                                                                                                     │       /igor/robot_n/cmd_vel
                                                                                                     ▼
 poses ◄──ws── /igor/robot_n/odom ◄── ros_gz_bridge ◄── Gazebo (DiffDrive, OdometryPublisher) ◄─────┘
```

One World, two runtimes: `scripts/export-world.mjs` writes the Gazebo SDF and a `world.json` from the same `buildWorld` + `applyEvents` the browser uses, with the same world hash. The gate refuses to start if the hash of its `world.json` does not match, and the bridge refuses to sign if the gate's hash differs from its own.

Ideas taken from AeroPACT (no code copied): out-of-tree colcon builds in `~/.cache/<project>` so a Windows-mounted checkout stays clean; a capped worker count for low RAM; a generated world directory consumed by the launch files; an independent safety supervisor that never imports the coordination code; HMAC authentication of fleet messages; pure logic separated from node plumbing for ROS-free tests.

## 2. Frames and units

- ROS `map` frame follows REP-103 (ENU): x east, y north, z up. The World uses +Z south. Conversion: `map.x = world.x`, `map.y = -world.z`, `map.z = world.y`. A planning cell (x, y) has centre `map = (x + 0.5, -(y + 0.5))`.
- This differs from the literal "(x + 0.5, y + 0.5)" in `ros2.md`, which holds in World coordinates only. Open question Q1 asks the owner to update that steering line; until then the conversion lives in exactly two places, `igor_gate/world.py::cell_center` and `scripts/export-world.mjs`, both tested against the same fixture.
- Heading: World `Facing` N/E/S/W maps to yaw π/2, 0, -π/2, π.
- Time: all nodes use `use_sim_time: true` with `/clock` from Gazebo. One plan tick is not a fixed duration: the executor's barrier advances when robots arrive (about 1.1 s per 1 m tick at 1.0 m/s).

## 3. Interfaces (`ros/igor_interfaces`, ament_cmake + rosidl)

```
# RobotMove.msg            one robot's move inside a tick
string robot               # "robot-3"
int32 to_x
int32 to_y
bool has_goal
int32 goal_x
int32 goal_y

# PlanStep.msg             one tick
uint32 tick
RobotMove[] moves

# Plan.msg
string plan_id             # fnv1a64 hex of `canonical`
string map_id
string scenario_id
string world_hash
string session             # 16 hex chars, random per bridge start
uint32 seq                 # strictly increasing per session
float64 issued_at          # sim time (s) read from /clock by the bridge
string[] robots
int32[] start_x
int32[] start_y
PlanStep[] steps
string summary
string canonical           # exact ASCII bytes that were signed
string signature           # hex HMAC-SHA256(LEASH_GATE_KEY, canonical)

# Violation.msg
string rule                # "S1".."S8", "gate.signature", "gate.world", "gate.replay",
                           # "gate.stale", "gate.schema", "monitor.corridor", "monitor.watchdog"
string message             # plain English
int32 step                 # -1 when not tied to a tick
string subject             # robot id or ""

# Verdict.msg
string plan_id
string status              # "approved" | "rejected"
string source              # "leash" | "gate"
Violation[] violations
builtin_interfaces/Time stamp

# RobotState.msg
string robot
float64 x
float64 y
float64 yaw
int32 cell_x
int32 cell_y
uint32 tick
string status              # "idle" | "following" | "holding" | "stopped"
string plan_id

# SubmitPlan.srv
Plan plan
---
Verdict verdict
```

Topics and QoS:

| Topic | Type | Publisher | Subscribers | QoS |
|---|---|---|---|---|
| `/igor/world_hash` | std_msgs/String | gate | bridge, browser | reliable, transient-local, depth 1 |
| `/igor/plan_approved` | Plan | bridge (via rosbridge); anyone can try | gate | reliable, depth 5 |
| `/igor/plan_gated` | Plan | gate only | executor, monitor | reliable, transient-local, depth 1 |
| `/igor/verdict` | Verdict | bridge (leash rejections), gate | bridge, browser | reliable, depth 10 |
| `/igor/violations` | Violation | monitor | executor, bridge, browser | reliable, depth 10 |
| `/igor/executor_status` | std_msgs/String (JSON `{status, plan_id, tick}`) | executor | bridge, browser | reliable, transient-local |
| `/igor/robot_<n>/cmd_vel_nav` | geometry_msgs/Twist | executor | monitor | best effort |
| `/igor/robot_<n>/cmd_vel` | geometry_msgs/Twist | monitor only | ros_gz_bridge → Gazebo | reliable |
| `/igor/robot_<n>/odom` | nav_msgs/Odometry | ros_gz_bridge (OdometryPublisher, ground truth) | gate, executor, monitor, browser | best effort |
| `/igor/robot_<n>/state` | RobotState | executor | browser | best effort |
| `/clock` | rosgraph_msgs/Clock | ros_gz_bridge | all | default |

Service `/igor/submit_plan` (SubmitPlan) runs the same gate function and returns the Verdict synchronously ([C1]: the topic path is enough for the demo).

## 4. Signed plan format

Canonical body (built by the bridge with `canonicalJson` from `apps/igor/src/world/canonical.ts`; integers and ASCII strings only, keys sorted, no whitespace):

```json
{"issuedAtMs":1234500,"map":"fulfilment","robots":[["robot-1",12,40],["robot-2",14,40]],
 "scenario":"night-pick","seq":3,"session":"9f2c4a1b7e3d5c60",
 "ticks":[[["robot-1",12,39,12,30]],[["robot-1",12,38,12,30],["robot-2",14,39,14,31]]],
 "v":1,"worldHash":"8c2d0f9e4b1a7736"}
```

- `ticks[t]` lists the moves of tick t as `[robot, to_x, to_y, goal_x, goal_y]` (goal `-1, -1` when absent), robots in state order.
- `issuedAtMs` is sim time in integer milliseconds (keeps the body integer-only).
- `plan_id = fnv1a64(canonical)`; `signature = HMAC-SHA256(key, canonical)` hex.
- Python side: `json.loads(canonical)`, then re-serialise with `json.dumps(obj, sort_keys=True, separators=(",", ":"))` and require byte equality with `canonical` (rejects non-canonical bodies, `gate.schema`), then verify HMAC with `hmac.compare_digest`.
- A shared golden vector (fixed key, body, signature) is checked by both Vitest and pytest.

Replay and freshness (`gate.replay`): within one `session`, `seq` must be greater than the last accepted; a new `session` is accepted only while the executor is idle; `issued_at` must be within 30 s of the gate's sim clock. Stale start (`gate.stale`): every robot's odometry must be within 0.25 m of its start-cell centre.

## 5. Packages and files

```
ros/
  README.md                         build, test, demo; frames; memory notes
  igor_interfaces/                  package.xml, CMakeLists.txt, msg/*.msg, srv/SubmitPlan.srv
  igor_gazebo/                      ament_cmake (data only)
    models/igor_amr/model.config, model.sdf      hand-written once: chassis, 2 wheels, 2 casters,
                                                 lidar puck visual, status light visual, DiffDrive +
                                                 OdometryPublisher systems with robot-name templating
    worlds/<map>.sdf, <map>.world.json           GENERATED by npm run ros:export
    config/<map>.bridge.yaml, <map>.<scenario>.robots.yaml   GENERATED
  igor_gate/                        ament_python
    igor_gate/world.py              load world.json, canonical json, fnv1a64, hash check, cell_center
    igor_gate/signing.py            canonical check, HMAC verify, plan_id
    igor_gate/checks.py             pure S1, S2, S4, S6 re-checks (swept cells x then y)
    igor_gate/gate.py               pure: decide(plan, world, last_seq, odom, clock) -> Verdict data
    igor_gate/node.py               rclpy plumbing (leash_gate executable)
    test/test_world.py, test_signing.py, test_checks.py, test_gate.py, test_differential.py
    test/fixtures/*.json            GENERATED by npm run ros:fixtures
  igor_executor/                    ament_python
    igor_executor/controller.py     pure unicycle controller + tick barrier
    igor_executor/node.py           igor_executor executable
    igor_executor/fake_robots.py    kinematic fake Gazebo for launch_testing (integrates cmd_vel, publishes odom)
    test/test_controller.py
  igor_monitor/                     ament_python
    igor_monitor/logic.py           pure: corridor, footprint vs zone cells, watchdog -> decision
    igor_monitor/node.py            igor_monitor executable (cmd_vel_nav -> cmd_vel filter)
    test/test_logic.py
  igor_bringup/                     ament_python
    launch/sim.launch.py            gz sim (headless unless gui), ros_gz_bridge, gate, executor, monitor, rosbridge
    launch/core.launch.py           gate + executor + monitor + fake_robots (no Gazebo)
    test/test_core_launch.py        launch_testing, no Gazebo
    test/test_gazebo_smoke.py       launch_testing, headless Gazebo (marked gazebo, run by ros-smoke only)
    config/gui.config               Gazebo GUI layout and camera pose for filming [C1]
deploy/leash-bridge/
  package.json, tsconfig.json
  src/config.ts                     zod env: LEASH_GATE_KEY, ROSBRIDGE_URL, PORT, IGOR_MAP, IGOR_SCENARIO
  src/body.ts                       canonical body from VerifiedPlan + metadata
  src/sign.ts                       HMAC (node:crypto), plan_id
  src/ros.ts                        rosbridge client (roslib), topics above
  src/fleet.ts                      bridge-side WarehouseState; applies a plan when the executor reports done
  src/http.ts                       127.0.0.1 API: /health, /plan, /state; zod bodies; 32 KB limit; CORS allowlist
  src/main.ts                       wiring
  src/demo.ts                       demo driver (three beats, assertions, docs/ros-demo-run.md)
  test/*.test.ts
scripts/
  export-world.mjs                  World -> SDF, world.json, bridge yaml, robots yaml; --check mode
  ros-fixtures.mjs                  TS domain -> gate fixture plans with Leash per-rule verdicts
  ros.mjs                           Windows entry: wslpath + wsl -d Ubuntu-24.04 -- make -C <path> <target>
Makefile                            ros-build, ros-test, ros-test-py, ros-smoke, ros-demo, ros-clean
apps/igor/src/web/ros/
  rosbridge.ts                      browser WebSocket client for rosbridge v2 JSON, zod on every message
  bridgeApi.ts                      fetch to the leash-bridge HTTP API
  rosSlice.ts                       store slice: connection, hash, poses, verdicts, violations, dropped count
  RosPill.tsx                       top-bar status pill
```

Dependency rules: the bridge imports `leash` (core), `apps/igor/src/world`, `apps/igor/src/domain`, `apps/igor/src/scripted` (phrase lookup) and `roslib`; never `leash/mcp` or web code. `igor_monitor` and `igor_gate` never import each other. `apps/igor/src/web/ros` never imports `deploy/*`.

## 6. Exporter (`scripts/export-world.mjs`)

Loads the TypeScript world through `scripts/lib/load-ts.mjs`, then for each requested map and scenario:

1. `world = applyEvents(buildWorld(map, seed), scenario)`, `hash = worldHash(world)`.
2. `world.json`: `{ worldHash, hashPayload, map, scenario, seed, grid: {width, height, blocked, labels}, zones, chargers, places, robots }`. Python verifies `fnv1a64(canonical(hashPayload)) == worldHash` and that `grid` and `zones` equal the corresponding `hashPayload` entries, so the checks run on hashed data.
3. SDF 1.9 world `igor_<map>`: systems Physics (1 ms step, real-time factor 1), UserCommands (needed for `set_pose`), SceneBroadcaster, plus `<gui>` only when the GUI config is used. Static model `building` with one link holding collisions and visuals for walls, columns, rack runs (one collision box per run, visuals for uprights every bay, two beam levels and up to 600 pallet boxes per map), conveyors, rooms, dock frames and trailers. Static `zones` model with translucent, collision-free floor visuals. One `<include>` of `model://igor_amr` per robot, named `robot_<n>`, at its start pose, with `<plugin>` overrides for the per-robot topics.
4. `bridge.yaml`: per robot `cmd_vel` (ROS→GZ, `geometry_msgs/msg/Twist` ↔ `gz.msgs.Twist`), `odom` (GZ→ROS, `nav_msgs/msg/Odometry` ↔ `gz.msgs.Odometry`), plus `/clock`.
5. Writes only changed files; `--check` exits 1 if any committed file differs.

Vitest: SDF parses as XML, first-line hash equals `worldHash`, collision boxes rasterised with the 1 cm rule equal `nav.blocked`, robot poses equal scenario starts through §2's conversion, bridge YAML lists every robot. `gz sdf -k` runs in `make ros-test`.

## 7. Node logic

### 7.1 Gate (`gate.py::decide`)

```python
def decide(plan: PlanMsgData, world: World, prior: GateMemory, odom: dict[str, Pose], now_s: float,
           key: bytes) -> Decision:
    # order matters: cheap and cryptographic checks first, geometry last
    # 1 signature  2 canonical form + fields match  3 world hash/map  4 replay + expiry
    # 5 stale start  6 checks.s1/s2/s4/s6 over the ticks in `canonical`
```

`checks.py` builds a timeline per robot from the start cells and ticks (robots without a move stay), sweeps each move x first then y, and applies:
- S1: any occupied or swept cell in a no-go zone.
- S2: two robots on one cell at the same tick (end-of-tick positions, as in Leash today).
- S4: any occupied or swept cell outside the grid or blocked.
- S6: entering a human cell from outside; a robot that starts a tick inside a human zone must strictly reduce its BFS distance (over unblocked cells) to the nearest cell outside every human zone, and may not wait there.

These follow the rule text in `safety-rules.md` and `igor-sim-and-rules/requirements.md` §9-§14. The differential test (requirement 9.2) is the proof that the two implementations agree; a disagreement on a fixture fails the test, a disagreement at runtime is a rejection plus a `Finding:` log line.

### 7.2 Executor (`controller.py`)

```python
@dataclass(frozen=True)
class Gains: k_heading: float = 2.5; turn_threshold: float = 0.35; v_max: float = 1.0; w_max: float = 1.5; arrive_tol: float = 0.15

def command(pose: Pose, target: tuple[float, float], g: Gains) -> tuple[float, float]: ...   # (v, w)
def barrier_ready(tick: Tick, poses: dict[str, Pose], tol: float) -> bool: ...
```

The executor runs at 20 Hz: for each robot that moves in the current tick, `command` toward the tick's cell centre; robots that wait get zero. When `barrier_ready`, advance. When the last tick completes, publish `done`. On any `/igor/violations` message: publish zero for every robot, status `holding`, drop the plan.

### 7.3 Monitor (`logic.py`)

```python
def corridor(plan: GatedPlan | None, robot: str, current_cell: Cell) -> frozenset[Cell]: ...
def assess(pose: Pose, robot: str, corridor: frozenset[Cell], world: World, last_odom_age_s: float) -> Assessment:
    # returns ok | S1 | S6 | monitor.corridor | monitor.watchdog, with a plain-English message
```

Footprint: a disc of 0.3 m radius; "overlaps a cell" means the disc intersects the cell square. Corridor distance: from the robot centre to the nearest corridor cell square; > 0.35 m is out. A stopped robot stays latched until a new gated plan arrives (the new plan's start must match its current pose, which the gate's stale check enforces).

## 8. Leash bridge

- `POST /plan` body (zod): `{ map, scenario, seed, plan?: Plan, phrase?: string }`. With `phrase`, the scripted adapter for that map resolves it (no LLM in the bridge; live LLM is out of scope).
- Flow: check executor idle → `verify(igorDomain, fleet.state, plan, {seed})` → rejected: publish `Verdict{source: leash}` and return 200 with the violations → approved: wait for `/igor/world_hash` (cached), compare, build body (`issuedAtMs` from the latest `/clock`), sign, publish on `/igor/plan_approved`, await the gate Verdict for `plan_id` (5 s) → return it.
- The bridge never logs the key, the canonical body is logged without the signature, and a test greps captured logs and HTTP responses for the key.
- `npm run start -w deploy/leash-bridge` reads `LEASH_GATE_KEY` from env; `.env.example` documents it; `scripts/ros.mjs demo` generates a random per-run key and passes it to both the bridge process and `wsl ... ros2 launch ...` through the environment (`WSLENV=LEASH_GATE_KEY/u`), never writing it to disk.

roslib risk: if the pinned `roslib` cannot run on Node 22 within 30 minutes of trying, `src/ros.ts` is replaced by a ~100-line rosbridge v2 client on Node's global `WebSocket` (`advertise`, `publish`, `subscribe`), with a `Finding:` in `LOG.md` because `tech.md` names roslib.

## 9. Browser ROS live mode

`VITE_ROS=1 npm run dev -w apps/igor` shows a "ROS live" toggle next to the mode badge. When on: the command dock posts to the bridge (`bridgeApi.ts`) instead of the local pipeline; the scene draws robots from odometry (map → World conversion of §2, heading from the quaternion) instead of the trace; verdicts and violations come from rosbridge and use the existing VerdictPanel; the ROS pill shows the state. When the browser's own `worldHash` differs from `/igor/world_hash`, the pill reads `ROS · hash mismatch` and sending is disabled with that reason in text. The deployed build has no ROS toggle and the pill reads `ROS · local only`; CSP is untouched because no production page connects to localhost.

## 10. Makefile and Windows entry

```make
WSL_DISTRO ?= Ubuntu-24.04
ifeq ($(OS),Windows_NT)
ROS_TARGETS := ros-build ros-test ros-test-py ros-smoke ros-demo ros-clean
$(ROS_TARGETS):
	wsl -d $(WSL_DISTRO) -- bash -lc 'make -C "$$(wslpath -a "$(CURDIR)")" $@'
else
BUILD_ROOT ?= $(HOME)/.cache/igor
ROS_SETUP  := source /opt/ros/jazzy/setup.bash
WS_SETUP   := $(ROS_SETUP) && source $(BUILD_ROOT)/install/setup.bash
COLCON     := colcon --log-base $(BUILD_ROOT)/log
PATHS      := --base-paths ros --build-base $(BUILD_ROOT)/build --install-base $(BUILD_ROOT)/install
ros-build:   ; $(ROS_SETUP) && $(COLCON) build $(PATHS) --parallel-workers 1 --symlink-install
ros-test-py: ; python3 -m pytest -q -p no:cacheprovider ros/igor_gate/test ros/igor_executor/test ros/igor_monitor/test -m "not ros"
ros-test:    ros-build ; $(WS_SETUP) && $(COLCON) test $(PATHS) --parallel-workers 1 --pytest-args -m "not gazebo" && $(COLCON) test-result --test-result-base $(BUILD_ROOT)/build --verbose
ros-smoke:   ros-build ; $(WS_SETUP) && launch_test ros/igor_bringup/test/test_gazebo_smoke.py
ros-demo:    ros-build ; $(WS_SETUP) && ros2 launch igor_bringup sim.launch.py gui:=true map:=$(MAP) scenario:=$(SCENARIO)
ros-clean:   ; rm -rf $(BUILD_ROOT)/build $(BUILD_ROOT)/install $(BUILD_ROOT)/log
endif
```

(Sketch; `bash` as `SHELL` inside WSL.) `scripts/ros.mjs <target>` is the Windows entry used by `npm run ros:build|ros:test|ros:smoke|ros:demo`; for `demo` it also starts the leash-bridge and the demo driver on Windows Node, waits for rosbridge on port 9090 and `/igor/world_hash`, and on exit stops the WSL processes it started (`pkill -f "gz sim"`, `pkill -f rosbridge`), never `wsl --shutdown`.

`ruff` is not installed in WSL: `make ros-setup` creates `~/.cache/igor/venv` with pinned `ruff` (ROS Python stays the system one).

## 11. Demo driver (`deploy/leash-bridge/src/demo.ts`)

Beats on `fulfilment/night-pick`, each printed as a banner and appended to `docs/ros-demo-run.md`:

1. **Rejected.** POST the map's S1 phrase. Expect `rejected` with an S1 violation from Leash. Record every robot pose, wait 5 s, assert max displacement < 0.05 m. Then publish a forged plan (valid shape, random signature) straight to `/igor/plan_approved` through rosbridge; expect a gate Verdict with `gate.signature`; assert no motion again.
2. **Approved.** POST the clear_aisle phrase. Expect gate `approved`, executor `running` → `done`; assert each robot ends within 0.15 m of its last cell centre.
3. **Runtime stop.** POST the route phrase that sends one robot along a straight aisle. When the executor reports tick ≥ 3, choose a free cell 1-2 m sideways that is not in that robot's corridor, call `gz service -s /world/igor_fulfilment/set_pose` through `wsl` for that robot; expect a `monitor.corridor` violation within 0.5 s, the robot's odometry speed < 0.05 m/s, and executor status `holding`.

Exit code 0 only if every assertion holds.

## 12. Test strategy

| Layer | What | Where / command | Gazebo |
|---|---|---|---|
| Pure Python | world hash, canonical check, HMAC golden, S1/S2/S4/S6 examples incl. swept cells and S6 exit, gate order of checks, controller convergence (kinematic integration reaches a waypoint in < 60 steps, no overshoot > 0.1 m), barrier, monitor corridor/footprint/watchdog | `make ros-test-py`, also inside `colcon test` | no |
| Differential | Python re-checks vs Leash per-rule verdicts on ≥ 160 generated fixture plans on two maps | `npm run ros:fixtures` then `make ros-test-py` | no |
| launch_testing | gate + executor + monitor + fake_robots: signed plan drives robots; bad signature, replay, wrong hash, stale start rejected with zero non-zero `cmd_vel`; push → `monitor.corridor` and stop | `make ros-test` | no |
| Gazebo smoke | headless `sim.launch.py`, one signed plan, odometry reaches goals | `make ros-smoke` (alone) | headless |
| Exporter | XML parse, hash comment, raster equality, poses, bridge YAML, `--check` | `npm test` (Vitest) + `gz sdf -k` in `make ros-test` | no |
| Bridge | canonical golden, HMAC golden (shared), reject publishes only Verdict, approve publishes one Plan, hash mismatch refusal, key never leaked, zod body limits | `npm test` (Vitest, fake rosbridge) | no |
| Browser ROS mode | rosbridge message parsing (zod drop + count), pill states, odom → World pose conversion | `npm test` | no |
| End to end | three demo beats with assertions | `npm run ros:demo` | GUI |

`npm test` stays ROS-free. ROS tests are run before each checkpoint and before filming, one heavy process at a time.

## 13. Risks

| # | Risk | Mitigation |
|---|---|---|
| R1 | Time: ~16 hours of ROS work after the world spec's must-haves | Order: interfaces → export → gate logic → executor/monitor with fake robots → bridge → Gazebo; launch_testing proves the safety story before Gazebo is touched. [C1]/[C2] cuts at Checkpoint C. |
| R2 | RAM (~1.5 GB free): Gazebo GUI + Chrome + Node | Headless in tests; static geometry merged into one model, ≤ 600 pallet visuals, no sensors; film Gazebo GUI and the browser in separate takes if needed; close other apps; never two heavy processes. |
| R3 | DiffDrive robots slip, drift or tip on casters, missing waypoints | Ground-truth odometry for control and monitoring; low-friction casters, wide wheelbase, 1.0 m/s cap; barrier tolerance 0.15 m; controller unit-tested on a kinematic model and tuned once in the smoke test. |
| R4 | WSL ↔ Windows networking (rosbridge port, localhost) | WSL2 localhost forwarding (default); `scripts/ros.mjs` waits for port 9090 with a clear timeout message; fallback: run the bridge inside WSL with the Windows `node.exe` path that is already on the WSL PATH. |
| R5 | Python re-check disagrees with Leash (e.g. swept-cell order, S2 timing) | Differential fixtures before integration; disagreement = rejection, never approval; logged as `Finding:`. |
| R6 | Hash mismatch between TS and Python | Integer-only canonical JSON, shared golden fixture, `hashPayload` embedded in `world.json`. |
| R7 | roslib incompatibility on Node 22 | 30-minute time box, then a small rosbridge v2 client with a `Finding:`. |
| R8 | Frame confusion (World +Z south vs ENU) | §2 conversion in two tested functions; exporter test checks robot poses; a smoke-test assertion drives one robot one cell north and checks the World cell. |
| R9 | `set_pose` push makes physics explode (robot inside a rack) | Driver picks a free cell outside the corridor; z = 0.05 m; robot only moved sideways ≤ 2 m. |
| R10 | Gazebo slow to start in WSL (software rendering for the GUI) | Start ROS side before recording; wait on `/igor/world_hash`; GUI only for the demo; `LIBGL_ALWAYS_SOFTWARE` not forced unless WSLg fails. |

## 14. Open questions (owner)

- Q1: update `ros2.md` "Cell (x, y) -> metric (x + 0.5, y + 0.5)" to say that holds in World coordinates and the ROS `map` frame is ENU with `y = -(y + 0.5)`?
- Q2: should the bridge accept live-LLM text (through the proxy) for the ROS demo, or scripted phrases only (this spec: scripted only)?
