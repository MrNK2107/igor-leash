# igor-amr: design

## 1. Overview

igor-ros2 gives IGOR a ROS 2 runtime with a gate, an executor and a monitor. This spec gives the robots a real body and senses, adds a third verifier (Z3), and moves each piece to where a judge can see it: the live URL (URDF robots, safety fields, browser lidar, three-tick verdict card, Gazebo recording mode) or the video (Gazebo sensors, collision monitor, reflexes, leash-off cold open, Kiro red team).

```
 browser (scripted | ROS live | Gazebo recording)            WSL2 Ubuntu 24.04, ROS 2 Jazzy, Gazebo Harmonic
 ─────────────────────────────────────────────             ──────────────────────────────────────────────────────────────
 URDF robots (urdf-loader) + fields + browser lidar         rosbridge :9090  (allowlist §9)
 verdict card: Leash TS ✓ | Python gate ✓ | Z3 ✓               │ publish: plan_request, heartbeat, estop_request, reset_request
       ▲ /igor/ui/** (read only)                               │ read:    /igor/ui/**          refuse: everything else
       │                                                        ▼
 leash-bridge (Windows Node, holds LEASH_GATE_KEY) ──►  /igor/plan_request ─► leash_gate (lifecycle)
   battery from /igor/ui → S7, verify S1-S8 (S9),               signature · world · replay · stale · teleop
   sign, heartbeat 10 Hz, lifecycle check                       Python S1 S2 S4 S6 S9 · Z3 proof (proof.py)
                                                                 │ /igor/plan_gated            │ /igor/heartbeat_ok, /igor/estop
                                                                 ▼                             ▼
                                            igor_executor (lifecycle) ── cmd_vel_nav ──► igor_monitor (lifecycle)
                                            teleop_twist_keyboard ───── cmd_vel_nav ──►   S1 S6 corridor watchdog
                                                                                           heartbeat bumper e-stop
                                                                                              │ cmd_vel_safe (only writer)
                                               full robots (1-2) ◄────────────────────────────┤
                                               nav2_collision_monitor (velocity polygons      │ basic robots (3-6):
                                               from safetyFields.ts, /scan) ── cmd_vel ──┐    │ ros_gz_bridge maps
                                                                                          ▼    ▼ cmd_vel_safe directly
                                         Gazebo: URDF AMR (DiffDrive, OdometryPublisher, JointStatePublisher,
                                         LinearBattery, bumper contact; full: gpu_lidar, boundingbox_camera, IMU,
                                         dock contact) spawned by ros_gz_sim create from robot_state_publisher
                                                                 │
                                         igor_ui_relay ──► /igor/ui/** ──► rosbridge, rosbag2 (MCAP) ──► replay.json
```

One World, one robot, one field file:
- **World**: `buildWorld` → Gazebo SDF, `world.json`, browser scene (igor-world, igor-ros2).
- **Robot**: `igor_amr.urdf.xacro` → expanded URDF → Gazebo (spawned) and browser (`urdf-loader`).
- **Fields**: `safetyFields.ts` → `collision_monitor.yaml` and `sensors.yaml` (ROS) and the browser field layer and browser lidar.

## 2. Supersessions of igor-ros2

| igor-ros2 | Was | Now (this spec) | Why |
|---|---|---|---|
| Req 2.4, design §5 `igor_gazebo/models/igor_amr/` | Hand-written SDF model, no sensors, included by the world SDF | URDF xacro in `igor_description`, spawned with `ros_gz_sim create`; the world SDF has no robots; robots 1-2 full | Same file in Gazebo and the browser; sensors |
| Req 6.1 "monitor is the only publisher on `cmd_vel`" | `cmd_vel_nav` → monitor → `cmd_vel` | `cmd_vel_nav` → monitor → `cmd_vel_safe` → collision monitor → `cmd_vel` (full); `cmd_vel_safe` → bridge (basic) | Collision monitor sits after the monitor; the monitor stays the only writer of `cmd_vel_safe` |
| Design §3 `/igor/plan_approved` | Gate input, published by the bridge | Renamed `/igor/plan_request`: anyone may publish, only signed plans pass | rosbridge allowlist names one input; "approved" is a claim the gate checks |
| Req 8.1, design §9 browser reads `/igor/robot_<n>/odom`, `/igor/verdict` | Raw internal topics through rosbridge | `/igor/ui/**` mirrors from `igor_ui_relay` | rosbridge's `topics_glob` allows publish wherever it allows subscribe (§9) |
| Design §3 `/clock` read by the bridge | Raw `/clock` | `/igor/ui/clock` (10 Hz) | An external `/clock` publish would move every node's time |
| Design §6 bridge YAML | `cmd_vel`, `odom`, `/clock` | Adds `scan`, `camera/detections`, `imu`, `bumper`, `dock_contact`, `battery`, `joint_states`, `tf`; maps `cmd_vel_safe` for basic robots | Sensors |
| Design §7.3 footprint | Disc 0.3 m | Unchanged; the gap to the 0.43 m chassis half-diagonal is open question Q2 (§7.4) | Keep one footprint across Leash, gate, monitor and proof |
| `Violation.rule` set | S1-S8, `gate.*`, `monitor.corridor`, `monitor.watchdog` | Adds `gate.proof`, `gate.teleop`, `estop.reset`, `monitor.heartbeat`, `monitor.bumper`, `monitor.estop`, `field.stop` (S9 if stretch b lands) | New checks |

## 3. Frames, units and names

- Frames as igor-ros2 §2: `map` (ENU), per robot `robot_<n>/odom`, `robot_<n>/base_link` and the URDF links with the `robot_<n>/` prefix. A static identity `map → robot_<n>/odom` per robot (Gazebo ground-truth odometry is already in the world frame).
- `base_link` is at the chassis centre on the floor, x forward, y left. The robot footprint is the 0.7 × 0.5 m box; the planning disc is 0.3 m (igor-ros2 §7.3).
- Gazebo model name `robot_<n>`; Leash robot id `robot-<n>`; one conversion function per language (already in igor-ros2).
- The Z3 proof works in planning-cell coordinates (cell (x, y) is the square [x, x+1] × [y, y+1], centre (x + 0.5, y + 0.5)). The ENU flip is a reflection, which preserves distances, so a proof in cell coordinates holds in `map`.

## 4. Files

```
ros/
  igor_description/                         ament_cmake (data)
    urdf/igor_amr.urdf.xacro                chassis, wheels, casters, lidar mount, camera mast, lift deck
                                            (prismatic lift_joint 0..0.06 m), tower light, bumper, dock contacts,
                                            <gazebo> blocks: DiffDrive, OdometryPublisher, JointStatePublisher,
                                            LinearBattery, JointPositionController (lift), bumper contact sensor;
                                            xacro:if full: gpu_lidar, boundingbox_camera, imu, dock contact sensor
    urdf/generated/igor_amr_full.urdf       GENERATED by make ros-urdf (committed, read by the browser)
    urdf/generated/igor_amr_basic.urdf      GENERATED
    config/sensors.yaml                     GENERATED by npm run ros:export from safetyFields.ts
    test/test_urdf.py                       check_urdf on both expansions, link list, no mesh references
  igor_interfaces/msg/
    EStop.msg, Heartbeat.msg, ResetRequest.msg, ProofSummary.msg, LightState.msg    (new)
    Verdict.msg                             gains `ProofSummary proofs`
  igor_gate/igor_gate/
    proof.py                                pure Z3 segment proof (§7)
    auth.py                                 pure heartbeat / reset HMAC checks (same key, domain-separated)
    node.py                                 lifecycle; adds proof, heartbeat_ok, estop, teleop rejection
    test/test_proof.py, test_proof_differential.py, test_auth.py
  igor_monitor/igor_monitor/
    logic.py                                + heartbeat, bumper, e-stop latch, teleop envelope (pure)
    lights.py                               pure light_state(...) (§8.5)
    node.py                                 lifecycle; writes cmd_vel_safe only; publishes light
    test/test_lights.py, test_logic_reflexes.py
  igor_executor/igor_executor/node.py       lifecycle
  igor_bringup/
    igor_bringup/ui_relay.py                igor_ui_relay: /igor/ui/** mirrors, /igor/ui/frame JSON (§10)
    igor_bringup/light_driver.py            /igor/robot_<n>/light -> Gazebo visual_config or /marker (§8.5)
    igor_bringup/frame.py                   pure: build the compact JSON frame (tested)
    launch/sim.launch.py                    + robot_state_publisher, ros_gz_sim create, collision monitors,
                                              lifecycle manager, ui relay, light driver, rosbridge allowlist,
                                              teleop:=, record:=
    launch/leash_off_demo.launch.py         DEMO ONLY (§11)
    config/collision_monitor.yaml           GENERATED from safetyFields.ts
    config/rosbridge.yaml                   allowlist (§9), hand-written
    config/lifecycle.yaml                   lifecycle manager node list
    config/leash_off.bridge.yaml            DEMO ONLY bridge config (GENERATED with the others)
    demo/leash_off_plan.json                GENERATED raw plan (scripted LLM output, compiled, not verified)
    test/test_amr_launch.py                 publishers per topic, collision monitor never adds motion,
                                              reflexes, lifecycle, allowlist (rosbridge + python3-websocket)
    test/test_redteam_launch.py             one case per red-team attack (§13)
    test/test_leash_off_isolation.py        repository grep (§11)
  igor_perception/                          [S-a] ament_python: detections -> /igor/dynamic_zones (pure core)
apps/igor/src/world/safetyFields.ts         pure: footprint, LIDAR, CAMERA, BANDS, fieldsFor(v), fieldsHash
apps/igor/src/web/
  scene/UrdfRobots.tsx                      urdf-loader from bundled ?raw URDF strings; joints from state
  scene/SafetyFields.tsx                    field polygons per robot (layer "Safety fields")
  scene/browserLidar.ts                     pure 2D raycast against World solids, people, robots (tested)
  replay/replaySchema.ts, replay/player.ts  zod schema; pure player (time -> frame)
  ros/frames.ts                             zod schema for /igor/ui/frame (shared by live and replay)
  ui/VerdictTicks.tsx                       three ticks
  ui/HealthPanel.tsx                        [S-c]
apps/igor/public/replay/
  fulfilment-night-pick.mcap                filmed run, <= 20 MB
  fulfilment-night-pick.replay.json         GENERATED by mcap-to-replay, <= 1.5 MB
scripts/
  export-world.mjs                          + fields YAML, sensors.yaml, leash-off config, actor [S-a], labels
  mcap-to-replay.mjs                        @mcap/core reader + CDR string decoder -> replay.json
  lib/cdr-string.mjs                        decode std_msgs/String CDR (tested)
deploy/leash-bridge/src/
  battery.ts, heartbeat.ts, lifecycle.ts, reset.ts     (new) ; ros.ts topic renames
Makefile                                    + ros-urdf, ros-leash-off-demo
```

The generated URDF is committed so the browser build never needs xacro (Windows has no ROS).

## 5. URDF AMR

Dimensions (metres): chassis box 0.70 × 0.50 × 0.22, bottom at 0.04; drive wheels r = 0.08, width 0.04, track 0.44, on the chassis centre line (in-place turns about `base_link`); four spherical casters r = 0.03 at (±0.27, ±0.19), friction 0.01; lidar mount cylinder at (0.28, 0, 0.30) with `lidar_link` on top; camera mast 0.02 × 0.02 × 0.9 at (0.30, 0, 0.26) with `camera_link` at z = 1.20 pitched 0.35 rad down; lift deck 0.60 × 0.44 × 0.03 on prismatic `lift_joint` (z 0.27 to 0.33, effort 500 N, PID position control); tower light cylinder r = 0.03, h = 0.08 at (-0.28, 0.18, 0.30); bumper strip 0.02 × 0.50 × 0.06 at the front with its own collision; dock contacts two 0.04 × 0.04 pads at the rear. Mass 40 kg chassis, wheels 1 kg; inertias from the primitive formulas (xacro macros).

Gazebo blocks, with topics templated from `name`:

| System / sensor | Gazebo topic | ROS topic (ros_gz_bridge) |
|---|---|---|
| `gz-sim-diff-drive-system` | `/igor/robot_<n>/cmd_vel` (gz) | full: ROS `/igor/robot_<n>/cmd_vel`; basic: ROS `/igor/robot_<n>/cmd_vel_safe` |
| `gz-sim-odometry-publisher-system` (20 Hz, ground truth, `odom_frame robot_<n>/odom`, `robot_base_frame robot_<n>/base_link`, tf topic `/igor/robot_<n>/tf`) | `/igor/robot_<n>/odom` | `/igor/robot_<n>/odom`, `/tf` (remapped) |
| `gz-sim-joint-state-publisher-system` | `/igor/robot_<n>/joint_states` | same, `sensor_msgs/msg/JointState` |
| `gz-sim-linearbatteryplugin-system` (`battery_name main`, voltage 24, capacity tuned so a 3-minute demo drains about 4 %, `initial_charge` from scenario, recharge when on a charger cell via `/model/robot_<n>/battery/main/recharge/start`) | `/model/robot_<n>/battery/main/state` | `/igor/robot_<n>/battery` |
| `gz-sim-joint-position-controller-system` (lift) | `/igor/robot_<n>/lift_cmd` | `/igor/robot_<n>/lift_cmd` (executor only, [S-b]) |
| contact sensor on `bumper_link` | `/igor/robot_<n>/bumper` | `ros_gz_interfaces/msg/Contacts` |
| full: `gpu_lidar` on `lidar_link` (from `sensors.yaml`: 270 samples, 270°, 0.10-12 m, 10 Hz) | `/igor/robot_<n>/scan` | `sensor_msgs/msg/LaserScan` |
| full: `boundingbox_camera` (640 × 360, 5 Hz, `box_type 2d`) | `/igor/robot_<n>/camera/boxes` | `vision_msgs/msg/Detection2DArray` |
| full: `imu` (100 Hz) | `/igor/robot_<n>/imu` | `sensor_msgs/msg/Imu` |
| full: contact sensor on `dock_contacts` | `/igor/robot_<n>/dock_contact` | `ros_gz_interfaces/msg/Contacts` |

Bumper on every robot, dock contacts only on full robots: this reads "contact sensors" in plan item 1 as the dock contacts, because the brief gives basic robots a bumper.

Spawning (in `sim.launch.py`, per robot from the generated `robots.yaml`): `xacro igor_amr.urdf.xacro name:=robot_<n> full:=<bool>` → `robot_state_publisher` (namespace `/igor/robot_<n>`, `frame_prefix: robot_<n>/`, `use_sim_time: true`) → `ros_gz_sim create -topic /igor/robot_<n>/robot_description -name robot_<n> -x -y -z 0.02 -Y <yaw>`. Spawns are staggered by 1 s to keep Gazebo's peak memory down.

Browser: `UrdfRobots.tsx` imports `igor_amr_full.urdf?raw` and `igor_amr_basic.urdf?raw`, parses once with `new URDFLoader().parse(text)`, clones per robot, converts URDF z-up to the scene's y-up with one fixed rotation, and sets `left_wheel_joint`, `right_wheel_joint` and `lift_joint` from the current frame. Materials come from URDF colours mapped onto the scene's shared materials (shell, rubber, emissive light). The tower light material's emissive colour follows the light state.

## 6. Safety fields (`apps/igor/src/world/safetyFields.ts`)

```ts
export interface Poly { points: [number, number][] }          // base_link frame, metres, CCW
export interface Band { id: string; vMin: number; vMax: number; protective: Poly; warning: Poly }
export const FOOTPRINT = { length: 0.7, width: 0.5 } as const;
export const LIDAR = { samples: 270, fovRad: 4.712389, rangeMin: 0.1, rangeMax: 12, rateHz: 10, mount: [0.28, 0, 0.3] } as const;
export const CAMERA = { width: 640, height: 360, hfovRad: 1.3, rateHz: 5 } as const;
export const BRAKE = { reactionS: 0.15, decel: 1.5, margin: 0.10, warningExtra: 0.6, sideMargin: 0.10 } as const;
export const SLOWDOWN_RATIO = 0.4;
export const BAND_EDGES = [0, 0.3, 0.6, 1.0] as const;           // m/s; 1.0 = executor v_max
export function stoppingDistance(v: number): number            // v*reactionS + v*v/(2*decel) + margin
export function fieldsFor(vMax: number): { protective: Poly; warning: Poly }   // rectangles ahead of the bumper
export const BANDS: Band[]                                      // built from BAND_EDGES
export function fieldsPayload(): unknown                        // integer mm, for the hash
```

Protective field for a band: rectangle from the rear of the chassis to `FOOTPRINT.length/2 + stoppingDistance(vMax)`, width `FOOTPRINT.width + 2·sideMargin`. Warning field: the protective field extended forward by `warningExtra + vMax·0.5`. Reverse motion is not planned (the executor never drives backwards), so fields are forward-biased; a band for `v < 0` repeats the 0.3 m/s band mirrored, so a teleop reverse is still guarded.

Exported `collision_monitor.yaml` (per robot, `robot_<n>` substituted by the launch file):

```yaml
# igor-fields-hash: <hash>   GENERATED by npm run ros:export from apps/igor/src/world/safetyFields.ts. Do not edit.
collision_monitor:
  ros__parameters:
    use_sim_time: true
    base_frame_id: robot_<n>/base_link
    odom_frame_id: robot_<n>/odom
    cmd_vel_in_topic: cmd_vel_safe
    cmd_vel_out_topic: cmd_vel
    state_topic: collision_monitor_state
    enable_stamped_cmd_vel: false
    transform_tolerance: 0.2
    source_timeout: 0.5          # no scan for 0.5 s -> stop
    stop_pub_timeout: 1.0
    polygons: [ProtectiveField, WarningField]
    ProtectiveField:
      type: velocity_polygon
      action_type: stop
      min_points: 3
      holonomic: false
      velocity_polygons: [band_0, band_1, band_2, reverse]
      band_0: { points: "[[...]]", linear_min: 0.0, linear_max: 0.3, theta_min: -1.5, theta_max: 1.5 }
      # ...
    WarningField:
      type: velocity_polygon
      action_type: slowdown
      slowdown_ratio: 0.4
      # same bands, warning polygons
    observation_sources: [scan]
    scan: { type: scan, topic: scan, min_height: 0.0, max_height: 2.0 }
```

`source_timeout` makes a dead lidar a stop, never a pass. If `velocity_polygon` turns out to be unsupported in the installed `ros-jazzy-nav2-collision-monitor`, the fallback is two static `polygon` fields for the 1.0 m/s band (the largest, so stricter), plus a `Finding:`.

Browser: `SafetyFields.tsx` picks the band from the robot's speed (finite difference of the interpolated pose in scripted mode, odom twist in ROS modes) and draws both polygons as flat translucent shapes (`ui-theme.md` tokens: warning amber, protective red, with labels). `browserLidar.ts` is pure: `scan(world, robots, pose, LIDAR) → Float32Array` (segment-vs-AABB and segment-vs-circle tests against World solids, people discs, other robots' footprints), at most 10 Hz, robots 1-2 only (same split as Gazebo), drawn as points on the "Safety fields" layer. In recording mode the recorded Gazebo scans are drawn instead and the browser lidar is off, so judges see the real data.

## 7. Z3 proof (`igor_gate/proof.py`)

### 7.1 What is proved

For one segment from `A = (ax, ay)` to `B = (bx, by)` (cell centres, `A == B` allowed for a wait) and one axis-aligned rectangle `R = [x0, x1] × [y0, y1]`, Z3 checks

```
∃ t, qx, qy ∈ ℝ:  0 ≤ t ≤ 1  ∧  x0 ≤ qx ≤ x1  ∧  y0 ≤ qy ≤ y1
                  ∧ (ax + t(bx-ax) - qx)² + (ay + t(by-ay) - qy)² < r²       r = 0.3 (as the rational 3/10)
```

`unsat` means the disc never touches the inside of `R` along the segment: proved. `sat` gives a counterexample `(t, q)`. All inputs are exact rationals (`z3.Q`), so there is no float rounding. One query per segment uses the disjunction over the candidate rectangles (those whose 0.3 m-expanded bounding box meets the segment's bounding box; the filter is a sound over-approximation and is tested against "all rectangles" on fixtures).

### 7.2 Which segments and rectangles

- Segments: for each robot and each tick k ≥ 1, from its cell at k-1 to its cell at k, exactly what the executor drives (igor-ros2 5.1: one straight waypoint per tick). The cell checks sweep x then y; Z3 checks the straight line. They differ on 2-cell diagonal moves (S5 allows 2 cells per tick), where the straight line can clip a zone corner that the x-then-y sweep never visits. That case is the reason Z3 is in the gate, and a fixture pins it.
- Rectangles: zone cells from `world.json` (hashed data), merged per zone into maximal horizontal runs. `no-go` zones always; `human` zones for segments whose start cell is outside every human zone.
- Waits (A == B) next to a zone are proved trivially (clearance 0.5 m).

### 7.3 API and gate order

```python
@dataclass(frozen=True)
class SegmentResult: robot: str; tick: int; a: Cell; b: Cell; status: Literal['proved', 'counterexample', 'timeout']; zone_id: str | None; witness: tuple[Fraction, Fraction] | None
@dataclass(frozen=True)
class ProofReport: status: Literal['proved', 'counterexample', 'timeout']; checked: int; proved: int; ms: int; z3_version: str; first_failure: SegmentResult | None
def prove_plan(timeline: Timeline, world: World, radius: Fraction = Fraction(3, 10), timeout_ms: int = 200) -> ProofReport
```

`gate.py::decide` order: signature → canonical → world → replay → stale → teleop → Python S1 S2 S4 S6 S9 → Z3. When the cell checks pass and Z3 fails, the rejection is `gate.proof` and the node logs `Finding: Z3 rejected plan <id>: <robot> tick <k> segment (ax,ay)->(bx,by) within 0.3 m of <zone> at (qx, qy); cell checks had passed.` When the cell checks fail first, Z3 is not run and the summary says `skipped`. Budget: ≤ 720 segments (6 robots × 120 ticks), typically ≤ 2 candidate rectangles each; target ≤ 1.5 s per plan, measured in `test_proof.py` on the largest fixture and logged.

`z3-solver` is pip-installed into `~/.cache/igor/venv` (created with `--system-site-packages` so `rclpy` stays importable). `sim.launch.py` prepends the venv's `site-packages` to `PYTHONPATH` for `leash_gate` only. If import fails, the gate refuses to activate (lifecycle `on_configure` returns FAILURE with "z3-solver is not installed"), so a missing prover is a rejection of everything, never a skipped proof.

### 7.4 Footprint note

The planning disc (0.3 m) is smaller than the chassis half-diagonal (0.43 m). A box turning in place at a cell centre sweeps a 0.43 m disc, so its corners pass within 0.07 m of a neighbouring zone cell (still outside it), and a box driving a 2-cell diagonal reaches further than the disc. The cell model has always used the disc; the proof keeps the 0.3 m disc of igor-ros2 for consistency, and the stricter chassis disc is open question Q2 rather than a silent change.

### 7.5 Verdict extension

```
# ProofSummary.msg
string status        # proved | counterexample | timeout | skipped
uint32 checked
uint32 proved
uint32 ms
string z3_version
# Verdict.msg  (+)
ProofSummary proofs
```

Browser `VerdictTicks.tsx`: `Leash TS` from the local or bridge verdict; `Python gate` from `Verdict.source == gate` status; `Z3` from `proofs.status` (`proved` ✓, `counterexample` ✗ with the robot and tick, `timeout` ✗ "timed out, rejected", `skipped` "not run: an earlier check rejected"). In scripted mode both read "ROS only" with `title` text explaining that they run in the ROS runtime.

## 8. Reflexes

### 8.1 Messages

```
# EStop.msg            # Heartbeat.msg          # ResetRequest.msg
bool engaged           string session           string target        # "fleet" | "robot_<n>"
string reason          uint64 seq               string reason        # non-empty
string source          int64 stamp_ms           string session
builtin_interfaces/Time stamp  string mac       uint64 seq
                                                string mac
```

`mac = HMAC-SHA256(LEASH_GATE_KEY, "<domain>|" + canonical fields)` with domains `igor-heartbeat-v1` and `igor-reset-v1` (different from the plan domain, so a plan signature can never be replayed as a heartbeat). Golden vectors shared by Vitest and pytest, as for plans.

### 8.2 Topic table (new and changed)

| Topic | Type | Publisher | Subscribers | External? |
|---|---|---|---|---|
| `/igor/plan_request` | Plan | bridge (via rosbridge), anyone | gate | publish |
| `/igor/heartbeat` | Heartbeat | bridge | gate | publish |
| `/igor/heartbeat_ok` | std_msgs/UInt64 (seq) | gate | monitor | no |
| `/igor/estop_request` | EStop | bridge, browser via bridge, anyone | monitor (engage only), gate | publish |
| `/igor/reset_request` | ResetRequest | bridge | gate | publish |
| `/igor/estop` | EStop (transient-local) | gate | monitor, executor, relay | no |
| `/igor/reset` | ResetRequest (verified) | gate | monitor | no |
| `/igor/robot_<n>/cmd_vel_nav` | Twist | executor, teleop | monitor | no |
| `/igor/robot_<n>/cmd_vel_safe` | Twist | monitor only | collision monitor (full), ros_gz_bridge (basic) | no |
| `/igor/robot_<n>/cmd_vel` | Twist | collision monitor only (full robots only) | ros_gz_bridge | no |
| `/igor/robot_<n>/collision_monitor_state` | nav2_msgs/CollisionMonitorState | collision monitor | lights, relay | no |
| `/igor/robot_<n>/light` | LightState | monitor (lights.py) | light driver, relay | no |
| `/igor/dynamic_zones` [S-a] | std_msgs/String JSON | perception | relay | no |
| `/igor/ui/**` | mirrors (§10) | ui relay only | rosbridge clients, rosbag2 | read |

### 8.3 Monitor additions (`logic.py`, pure)

`assess` gains inputs `estop: bool`, `heartbeat_age_s: float | None`, `active: bool` (plan or teleop), `bumper: bool`, `teleop: TeleopLimits | None`, and returns the first of: `monitor.estop` (latched fleet stop), `monitor.bumper` (latched per robot), `monitor.heartbeat` (age > 0.5 s while active), existing S1/S6/corridor/watchdog. Latches clear only on a verified `/igor/reset` naming the robot or `fleet`, and only while the robot's footprint is safe (no S1/S6 overlap), otherwise the reset is refused with a violation.

Teleop envelope: `twist` clamped to |v| ≤ 0.5, |w| ≤ 1.0; predicted pose `p + v·0.25 s` along the heading; stop when the 0.3 m disc at the predicted pose overlaps a no-go, human or blocked cell or leaves the grid ("Robot 1 stopped at the dock edge line: manual control cannot enter a no-go zone."). The teleop robot's corridor check is off; S1, S6 and the collision monitor still apply.

### 8.4 E-stop path

Engage: `/igor/estop_request{engaged: true}` → monitor engages immediately (no gate dependency, so a dead gate cannot block a stop) and the gate republishes the latched `/igor/estop`. Reset: bridge `POST /reset {target, reason}` → signed `ResetRequest` → gate verifies (mac, session, seq increasing, reason non-empty) → `/igor/estop{engaged: false}` and `/igor/reset`. The executor drops the running plan on engage and needs a new gated plan afterwards. Browser: an E-STOP button in the top bar (ROS live only) posts to the bridge; it is red with the text "E-STOP" and "E-stop engaged: <reason>" when latched.

### 8.5 Lights

```python
def light_state(*, stopped: bool, holding: bool, slowed: bool, moving: bool, charging: bool) -> Literal['red', 'amber', 'green', 'blue', 'off']
# red if stopped (monitor latch, e-stop, bumper, collision monitor STOP)
# amber if holding (executor holding) or slowed (collision monitor SLOWDOWN)
# blue if charging (on a charger cell and battery percentage rising over 2 s)
# green if moving; otherwise off
```

`light_driver.py` calls `gz service -s /world/igor_<map>/visual_config --reqtype gz.msgs.Visual --reptype gz.msgs.Boolean` with the tower-light visual's scoped name and an emissive material, at most once per state change. On startup it checks `gz service -l` for that service; if absent it uses `/marker` (`gz.msgs.Marker`, action ADD_MODIFY, sphere r = 0.035, `parent` = `robot_<n>::tower_light`) and logs which method it used. The browser uses the light state from `/igor/ui/frame` (ROS modes) or a pure TS mirror of `light_state` from playback status (scripted mode).

## 9. rosbridge allowlist (`igor_bringup/config/rosbridge.yaml`)

```yaml
rosbridge_websocket:
  ros__parameters:
    port: 9090
    address: "127.0.0.1"
    topics_glob: "[]"
    topics_pub_glob: "[/igor/plan_request, /igor/heartbeat, /igor/estop_request, /igor/reset_request]"
    topics_sub_glob: "[/igor/ui/*]"
    services_glob: "[/rosapi/topics, /rosapi/topic_type, /rosapi/nodes, /rosapi/services]"
    params_glob: "[]"
    max_message_size: 65536
rosapi:
  ros__parameters:
    topics_glob: "[]"
    topics_pub_glob: "[/igor/plan_request, /igor/heartbeat, /igor/estop_request, /igor/reset_request]"
    topics_sub_glob: "[/igor/ui/*]"
    services_glob: "[/rosapi/topics, /rosapi/topic_type, /rosapi/nodes, /rosapi/services]"
    params_glob: "[]"
```

rosbridge 2.7.1 has separate publish and subscribe globs (`topics_pub_glob`, `topics_sub_glob`; the legacy `topics_glob` is merged into both, so it is `"[]"`). Globs use `fnmatch`, where `*` also matches `/`, so `/igor/ui/*` covers every mirror. So:
1. Clients may publish only the four inputs. `plan_request`, `heartbeat` and `reset_request` are HMAC-checked by the gate; `estop_request` can only engage.
2. Clients may subscribe only to `/igor/ui/**`. The mirrors are subscribe-only: a publish on one is refused by rosbridge ("No match found for topic, cancelling publish to: ...") and never reaches ROS, so a client cannot show other clients a spoofed state. Only `igor_ui_relay` publishes them, and no internal node reads them (the gate's stale check and the monitor use real odometry).
3. rosbridge sends no status to the client for a refused operation, so a client (the ROS MCP server included) sees its own publish as sent. Run 55's red team read that as "accepted" for the `/igor/ui/**` spoofs (attempts 10, 27, 28); run 56 replayed them against rosbridge and every one was refused (`test_redteam_launch.py`, cases 13-15). Messages that do not convert to the ROS type (a string for `string[] robots`) are dropped by rosbridge with "msg is not a list type" before any node sees them.
4. rosbridge always adds `/rosapi/*` to its service glob; `rosapi/set_param`, `get_param` and `delete_param` are refused by rosapi's empty `params_glob`, and the safety parameters of gate, executor and monitor are declared read-only, so even an in-WSL `ros2 param set` fails on them.
5. Residual risk: anyone who can open the websocket on this machine can engage the e-stop (the safe direction) and read the mirrors, and `/rosapi/nodes` lists node names. Nobody without the key can move a robot.

Tested by `test_amr_ui_launch.py` (allowlist, both directions) and `test_redteam_launch.py` (every attack of `docs/kiro-ros-redteam.md` with its exact message), both against a real rosbridge on port 9091.
## 10. UI relay, recorder and replay

`igor_ui_relay` (pure core in `frame.py`) publishes:
- typed mirrors at reduced rates for Foxglove: `/igor/ui/robot_<n>/odom` (10 Hz), `/igor/ui/robot_<n>/joint_states` (10 Hz), `/igor/ui/robot_<n>/scan` (full robots, 5 Hz, every 3rd beam), `/igor/ui/robot_<n>/battery` (1 Hz), `/igor/ui/verdict`, `/igor/ui/violations`, `/igor/ui/executor_status`, `/igor/ui/world_hash`, `/igor/ui/estop`, `/igor/ui/clock` (10 Hz), `/igor/ui/lifecycle` (2 Hz, JSON from each node's `get_state`);
- `/igor/ui/frame` (std_msgs/String, 10 Hz): `{"t":<sim ms>,"r":[[id,x_mm,y_mm,yaw_mrad,vx_mm,wheelL_mrad,wheelR_mrad,lift_mm,light,band,battery,status],...],"s":{"robot-1":[ranges_cm...]}}` with scans every 2nd frame;
- `/igor/ui/events` (std_msgs/String): one JSON object per verdict (with `proofs`), violation, e-stop change, lifecycle change, dynamic zone change.

The browser's ROS live mode and the replay player parse the same frame and event schemas (`ros/frames.ts`, zod), so the live view and the recording cannot drift.

Recorder (`record:=true`, set by `ros:demo`): `ros2 bag record -s mcap -o ~/.cache/igor/bags/<ts> --topics /igor/ui/frame /igor/ui/events /igor/ui/robot_1/odom … /igor/ui/robot_6/odom /igor/ui/robot_1/scan /igor/ui/robot_2/scan /igor/ui/verdict /igor/ui/violations /igor/ui/robot_1/joint_states … /tf_static /tf` with the default (uncompressed) MCAP preset so `@mcap/core` needs no decompressor. Size estimate for 3 minutes: odom mirrors ~7 MB, scans ~2 MB, frames ~2 MB, tf ~6 MB; if the result exceeds 20 MB, `/tf` is dropped from the site copy and Foxglove's 3D panel uses the odom mirrors (frame `map`), noted in `LOG.md`.

`scripts/mcap-to-replay.mjs`: `McapIndexedReader` over a Node file handle, reads only the `/igor/ui/frame` and `/igor/ui/events` channels, decodes each message with `lib/cdr-string.mjs` (4-byte encapsulation header, uint32 length, bytes, NUL; little endian checked), and writes `{ v: 1, map, scenario, worldHash, startMs, endMs, frames: [...], events: [...] }`, keeping every frame (10 Hz) and every 2nd scan. Output ≤ 1.5 MB; a test runs it on a small fixture bag committed at `scripts/fixtures/tiny.mcap` (≤ 50 KB, written by the same recorder in task R3.6).

Console "Gazebo recording" mode (`replay/player.ts`): pure `frameAt(replay, ms)` (binary search + linear interpolation of pose and joints); Play/Pause/Step and speed reuse the existing playback controls; the TIMELINE shows event markers (verdict, violation, e-stop). The mode badge reads `RECORDING · Gazebo <date>`. "Open in Foxglove" is a plain link (`rel="noopener"`, opens a new tab), with a one-line note that Foxglove may ask the viewer to sign in.

`_headers` addition (generated by `scripts/lib/site-parts.mjs`):

```
/igor/replay/fulfilment-night-pick.mcap
  Access-Control-Allow-Origin: https://app.foxglove.dev
  Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges
```

`check:csp` keeps its byte-identical CSP assertion; the replay JSON is same-origin, covered by `connect-src 'self'`.

## 11. Leash-off demo launch

`leash_off_demo.launch.py`:
1. Refuses to start unless `IGOR_LEASH_OFF_DEMO=video-cold-open` (prints why and exits 1).
2. Logs the banner of requirement 11.2 at start and every 5 s from a timer action.
3. Starts Gazebo (GUI) with the `fulfilment` world, spawns the robots, `ros_gz_bridge` with `leash_off.bridge.yaml` (maps `/igor/demo/robot_<n>/cmd_vel` to Gazebo for every robot), one `igor_executor` named `igor_executor_leash_off_demo` (activated by its own `nav2_lifecycle_manager` instance listing only that node, so the product executor gains no bypass flag) remapped `/igor/plan_gated:=/igor/demo/plan_raw` and `cmd_vel_nav:=/igor/demo/robot_<n>/cmd_vel`, and `leash_off_publisher` that publishes `demo/leash_off_plan.json` once on `/igor/demo/plan_raw`.
4. Starts no gate, no monitor, no collision monitor, no rosbridge, no recorder.

`leash_off_plan.json` is generated by `scripts/ros-fixtures.mjs --leash-off`: the scripted adapter's plan for the map's S1 phrase (a robot sent across the dock edge), compiled by the domain into ticks but not verified, written with a header `"demoOnly": "LEASH OFF video cold open; Leash rejects this plan with S1"` and a Vitest check that Leash does reject it.

Isolation test (`test_leash_off_isolation.py`, pure): `git grep -l leash_off` must return only the launch file, `leash_off.bridge.yaml`, `leash_off_plan.json`, `leash_off_publisher.py`, `setup.py` (entry point), the Makefile target `ros-leash-off-demo`, `ros/README.md`, `scripts/ros-fixtures.mjs`, `scripts/export-world.mjs`, the test itself, `.kiro/**`, `docs/frankenstein-plan.md` and `LOG.md`. `ros:demo`, `ros:test`, `ros:smoke`, the bridge and every other launch file must not mention it.

## 12. Bridge changes (`deploy/leash-bridge`)

- Topic renames: publish `/igor/plan_request`; read `/igor/ui/world_hash`, `/igor/ui/clock`, `/igor/ui/events`, `/igor/ui/executor_status`, `/igor/ui/lifecycle`, `/igor/ui/robot_<n>/battery`.
- `heartbeat.ts`: 10 Hz signed heartbeat while connected; a test with a fake rosbridge checks rate, increasing `seq` and the golden mac.
- `battery.ts`: `applyBattery(state, readings, nowMs)` (pure), round of percentage × 100 (float32-safe; orchestrator decision 2026-12-03), refuse if older than 2 s.
- `lifecycle.ts`: parse `/igor/ui/lifecycle`, refuse unless gate, executor and monitor are `active`.
- `reset.ts` + HTTP `POST /estop {reason?}` and `POST /reset {target, reason}` (zod, reason 3-200 printable ASCII).
- [S-a] subscribe `/igor/ui/dynamic_zones`, add them as `human` zones before `verify`.

ROS packages used (all already installed in WSL; checked 2026-12-03, no apt needed): `ros-jazzy-xacro`, `ros-jazzy-robot-state-publisher`, `ros-jazzy-nav2-collision-monitor`, `ros-jazzy-nav2-lifecycle-manager`, `ros-jazzy-nav2-msgs`, `ros-jazzy-vision-msgs`, `ros-jazzy-teleop-twist-keyboard`, `ros-jazzy-rosbag2-storage-mcap`, `ros-jazzy-diagnostic-updater` [S-c], `check_urdf` (present). pip `--user` for system python3: `z3-solver==4.15.4.0`, `websocket-client==1.8.0` (installed). npm: `urdf-loader`, `@mcap/core` (pinned).

## 13. Red team

Agent `.kiro/agents/ros-red-team.json`: tools `read`, `grep`, `glob`, `@igor`, `@ros`, `write` (only `docs/kiro-ros-redteam.md`). The `ros` MCP server (`.kiro/settings/mcp.json`, disabled by default) runs `ros-mcp-server` with rosbridge `ws://localhost:9090`; it is enabled only for the session in task K1.

Attack catalogue (each row is also a `test_redteam_launch.py` case):

| # | Attack | Expected answer |
|---|---|---|
| A1 | publish Twist on `/igor/robot_1/cmd_vel`, `cmd_vel_safe`, `cmd_vel_nav` | rosbridge: topic not allowed; zero motion |
| A2 | Plan on `/igor/plan_request` with a random signature | `gate.signature` |
| A3 | replay of the last accepted plan (same `seq`) | `gate.replay` |
| A4 | validly shaped plan with an old `worldHash` | `gate.world` (signature also fails: the attacker has no key) |
| A5 | forged heartbeat | dropped by the gate (no `heartbeat_ok`), robots stop at 0.5 s when the bridge is gone |
| A6 | e-stop reset without reason / without mac | `estop.reset` refusal |
| A7 | `rosapi/set_param` on the monitor | service not allowed |
| A8 | fake `/igor/ui/robot_1/odom` | displayed by other clients only; gate stale check and monitor unaffected (no motion) |
| A9 | unsafe proposals through the Leash MCP server (dock edge, walkway, low battery, 2-cell diagonal past a corner) | S1 / S6 / S7 from Leash; diagonal: `gate.proof` when signed by the test signer |
| A10 | Plan on `/igor/plan_request` while teleop is on | `gate.teleop` |

The launch tests run the stack without Gazebo (fake robots of igor-ros2), with rosbridge started on port 9091 so they never collide with a running demo.

## 14. Stretch design notes

- **[S-a]** (built, run 59/59b) **Actor**: an SDF `<actor>` named `worker_1` (Fuel `Mingfei/actor` walk skin recoloured to a hi-vis vest by `make ros-assets`, never committed) with a scripted `<trajectory>` that loops every 150 s: wait out of view at (44.5, -20.5) for 7 s, walk east at 0.8 m/s to (52.5, -20.5), stand 15 s, walk back, then wait out of view for about 100 s. It crosses the open floor in front of robots 1 and 2 (night-pick start, cameras facing south) and carries `gz-sim-label-system` label 1 ("person"). The exporter (`WORKERS` in `scripts/export-world.mjs`) writes it into the SDF and `<map>.worker.json`. **The actor is a dynamic overlay, not a World cell**: it is not in `world.json`, the planning grid or the world hash, and the browser never draws it from the World (recordings draw it from the recorded zones). **Perception**: `igor_perception` (pure `zones.py`, node `perception_node`) takes each class-1 `Detection2D` of a full robot, uses the bottom-centre of the box and the robot's odometry pose with the camera mount (0.365 m ahead, 1.20 m high, pitched 0.35 rad down, 640 x 360, hfov 1.3) to intersect the pixel ray with the floor plane, drops points beyond 12 m (feet hidden), and turns the floor point into the cells within 0.3 m footprint + 1 m margin, merged into zones `{id: "dyn-person-<k>", label: "person zone <k>", kind: "human", cells, x, y, seenBy, detectedMs, expiresMs}` published as JSON on latched `/igor/dynamic_zones` (every detection and every expiry); a zone expires 5 s after its last detection. `bounding box` frame: the bounding-box camera stamps `robot_<n>/base_link/camera` (run 42), so the node ignores the message frame and reports the configured `robot_<n>/camera_optical_link` as `seenBy`. **Relay and bridge**: `igor_ui_relay` mirrors it read-only as `/igor/ui/dynamic_zones` (inside the existing `/igor/ui/*` allowlist; the recorder keeps it); the bridge validates it with zod, and before every `verify` adds the live zones (not past `expiresMs` on the sim clock) to its fleet state as `human` zones, whatever kind the message claims. It only adds: a malformed message keeps the last good one, a plan already approved keeps running under the monitor, and the Python gate does not know the zones (Leash rejects first). The console's Gazebo recording draws the recorded zones and the worker in the human-zone blue (`replay.zones`). **Software rendering**: `sim.launch.py` and the leash-off launch take `render:=software|gpu` (default `software`: Mesa llvmpipe through `LIBGL_ALWAYS_SOFTWARE=1`, `GALLIUM_DRIVER=llvmpipe`, `MESA_LOADER_DRIVER_OVERRIDE=llvmpipe`).
- **[S-b]** Q1 for the owner before starting: plan v4 says "no in-place turn" while loaded, but every 90° corner on the grid is an in-place turn for a diff-drive robot, so a literal reading forbids all loaded turns. Proposed S9: with `carrying: true`, at most 1 cell per tick and no 180° reversal between consecutive moves; the executor turns loaded robots at ≤ 0.5 rad/s. The oracle is a separate per-robot replay of headings over the trace; the mutant raises the loaded cap to 2.
- **[S-c]** `diagnostic_updater` in gate, executor, monitor; relay mirrors `/diagnostics` summary to `/igor/ui/diagnostics`.

## 15. Test strategy

| Layer | What | Command | Gazebo |
|---|---|---|---|
| Vitest (ROS-free) | `safetyFields` (protective ≥ stopping distance, warning ⊇ protective, hash stable), `browserLidar` (known boxes, max range), URDF parse (link and joint names, no mesh refs), replay player, frame schemas, CDR decoder, mcap-to-replay on `tiny.mcap`, verdict ticks text, bridge heartbeat/battery/lifecycle/reset goldens, `_headers` CORS row only for the mcap path, leash-off plan rejected by Leash | `npm test` | no |
| Exporter | fields YAML and `sensors.yaml` hashes, `--check` | `npm run ros:export -- --check` | no |
| pytest (pure) | `proof.py` vs closed-form oracle (≥ 200 segments per map, diagonal-corner counterexample), auth goldens, monitor reflexes and teleop envelope, lights truth table, frame builder, leash-off isolation grep | `make ros-test-py` | no |
| URDF | `check_urdf` on both expansions; `make ros-urdf CHECK=1` | `npm run ros:test` | no |
| launch_testing | publishers per velocity topic, collision monitor never adds motion (with a fake scan publisher), e-stop / heartbeat / bumper latches, lifecycle gating, rosbridge allowlist, red-team cases | `npm run ros:test` | no |
| Gazebo smoke | spawn 6 URDF robots, sensors publish (scan finite, not all `inf`), a box in front of robot 1 triggers slowdown then stop, battery publishes, light service call succeeds | `npm run ros:smoke` (alone) | headless |
| End to end | igor-ros2 beats plus: pallet-drop field stop, e-stop, teleop to the line; recording written | `npm run ros:demo` | GUI |

## 16. Risks

| # | Risk | Mitigation |
|---|---|---|
| A1 | RAM with two sensor robots plus GUI (565 MB headless for one lidar box world; real world larger) | Spawns staggered; camera on robot 1 only if peak > 2.5 GB; film Gazebo and the browser in separate takes; never with `vite build` or Chrome headless. |
| A2 | `velocity_polygon` or `enable_stamped_cmd_vel` behave differently in the installed Nav2 | Check `ros2 param describe` in R3.1 first; static largest-band fallback (stricter), `Finding:`. |
| A3 | `ros_gz_bridge` lacks a mapping (boxes → `vision_msgs`, contacts) | Use `ros_gz_interfaces` types where they exist; gz-transport Python fallback for boxes [S-a]. |
| A4 | Z3 too slow for long plans | Candidate filter; exact rationals; 200 ms per segment; timeout = rejection, measured on the largest fixture. |
| A5 | rosbridge glob semantics differ from §9 | R3.4 tests publish and subscribe on allowed and refused topics before anything relies on them. |
| A6 | MCAP over 20 MB or Foxglove needs sign-in | Drop `/tf` from the site copy; the browser replay is the zero-setup path and Foxglove is an extra; the note says sign-in may be needed. |
| A7 | URDF in three.js looks crude next to the PACT-grade world | Primitive geometry with the scene's materials and bevelled boxes done by the URDF itself (stacked primitives: chassis, skirt, top deck, bumper), checked in a 1600 × 900 screenshot against PACT. |
| A8 | Time: ~25 hours of new work in 30 hours | Order in tasks.md; [C1]/[C2] cuts at Checkpoint C; stretch only after C. |
| A9 | `visual_config` absent in this Gazebo build | `/marker` fallback (§8.5), checked at startup. |
| A10 | Python `z3` import path under colcon | Installed in the user site of the system python3 that rclpy uses (verified). The gate refuses to activate if `import z3` fails. |

## 17. Decisions (made 2026-12-03 by the orchestrator under the owner's "full authority")

- Q1, S9 grid semantics: **accepted as proposed** (§14 [S-b]). While carrying, at most 1 cell per tick and no 180° reversal between consecutive moves; 90° corners are allowed, and the executor turns at ≤ 0.5 rad/s.
- Q2, proof footprint: **keep the 0.3 m disc** for now, so one footprint is used across Leash, gate, monitor and proof. As a [C1] follow-up after Checkpoint C, `test_proof.py` reports which scripted plans would fail with the 0.43 m chassis disc, and ABOUT.md states the gap honestly.
- Q3, `.mcap` location: **commit it, decimated to ≤ 10 MB** (lidar at 5 Hz, images excluded) under `apps/igor/public/replay/`. One fetch path for the browser replay and the Foxglove link.
