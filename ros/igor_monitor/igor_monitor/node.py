"""igor_monitor: the runtime leash and the only writer of /igor/robot_<n>/cmd_vel_safe
(igor-ros2 requirement 6, igor-amr requirement 6 and design 8.3).

For every robot it forwards /igor/robot_<n>/cmd_vel_nav (executor or leashed teleop) to
cmd_vel_safe only while `logic.assess` finds the robot safe, and publishes zero at 20 Hz
otherwise. Unsafe means: e-stop engaged, bumper contact, heartbeat lost while a plan runs,
odometry older than 0.5 s, the 0.3 m footprint on a no-go cell or on a human cell outside the
corridor, or the centre more than 0.35 m from the corridor (the cells the gated plan sweeps,
from the moment the gate publishes it; the current cell when none runs). A stop publishes one
Violation on /igor/violations and latches: monitor stops until the next gated plan, e-stop and
bumper until a verified reset from the gate (/igor/reset) while the footprint is clear. The
e-stop engages directly from /igor/estop_request, so a dead gate cannot block a stop.

A managed (lifecycle) node (igor-amr requirement 8.1). `configure` builds everything; only while
`active` does it publish cmd_vel_safe, lights and violations. Inputs are still recorded while
inactive (an e-stop or bumper latched then still holds after activation). Deactivating
publishes zero to every robot once, so no wheel keeps a stale command. The safety numbers of
`logic.SAFETY_PARAMETERS` plus `map`, `world_file` and `teleop_robot` are read-only parameters;
`configure` fails if a launch override changes one.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import rclpy
from ament_index_python.packages import get_package_share_directory
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from ros_gz_interfaces.msg import Contacts
from sensor_msgs.msg import BatteryState
from std_msgs.msg import String, UInt64

from igor_interfaces.msg import EStop, LightState, Plan, ResetRequest, Violation

from .lights import light_state
from .logic import (
    COMMAND_TIMEOUT_S,
    SAFETY_PARAMETERS,
    Assessment,
    Latch,
    Pose,
    assess,
    corridor,
    monitor_world,
    plan_corridors,
    safety_parameter_errors,
    teleop_command,
    to_cell,
)
from .managed import READ_ONLY, Managed

RATE_HZ = 20.0
LIGHT_HZ = 2.0
MOVING_MPS = 0.05
START_TOLERANCE_M = 0.25
LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)
RELIABLE_10 = QoSProfile(depth=10, reliability=ReliabilityPolicy.RELIABLE)


def yaw_of(q) -> float:  # noqa: ANN001 - geometry_msgs/Quaternion
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


class RobotWatch:
    def __init__(self, robot: str) -> None:
        self.robot = robot
        self.name = robot.replace('-', '_')
        self.pose: Pose | None = None
        self.speed = 0.0
        self.odom_at: float | None = None
        self.cmd = (0.0, 0.0)
        self.cmd_at = -math.inf
        self.rest: tuple[int, int] | None = None
        self.latch = Latch()
        self.teleop_blocked = False
        self.battery: list[tuple[float, float]] = []  # (time, percentage 0-1)
        self.slowed = False
        self.field_stop = False


class Monitor(Managed):
    def __init__(self) -> None:
        super().__init__('igor_monitor')
        self.declare_parameter('map', 'fulfilment', READ_ONLY)
        self.declare_parameter('world_file', '', READ_ONLY)
        self.declare_parameter('teleop_robot', '', READ_ONLY)
        for name, value in SAFETY_PARAMETERS.items():
            self.declare_parameter(name, value, READ_ONLY)

    def build(self) -> None:
        errors = safety_parameter_errors(
            {name: self.get_parameter(name).value for name in SAFETY_PARAMETERS}
        )
        if errors:
            raise ValueError(' '.join(errors))
        map_id = self.get_parameter('map').value
        world_file = self.get_parameter('world_file').value
        self.teleop = self.get_parameter('teleop_robot').value or None
        if not world_file:
            share = Path(get_package_share_directory('igor_gazebo'))
            world_file = str(share / 'worlds' / f'{map_id}.world.json')
        doc = json.loads(Path(world_file).read_text(encoding='utf-8'))
        self.world = monitor_world(doc)
        self.robots = {r['id']: RobotWatch(r['id']) for r in doc['robots']}
        if self.teleop is not None and self.teleop.replace('_', '-') not in self.robots:
            raise ValueError(f'teleop_robot {self.teleop} is not a robot of this world')

        self.estop = False
        self.estop_reason = ''
        self.heartbeat_at: float | None = None
        self.gated: Plan | None = None
        self.corridors: dict[str, frozenset[tuple[int, int]]] | None = None
        self.executor_status = 'idle'

        self.safe_pubs = {}
        self.light_pubs = {}
        self.lights: dict[str, str] = {}
        for robot, watch in self.robots.items():
            ns = f'/igor/{watch.name}'
            self.safe_pubs[robot] = self.create_publisher(Twist, f'{ns}/cmd_vel_safe', 10)
            self.light_pubs[robot] = self.create_publisher(LightState, f'{ns}/light', LATCHED)
            self.create_subscription(
                Twist, f'{ns}/cmd_vel_nav', lambda m, r=robot: self.on_cmd(r, m), 10
            )
            self.create_subscription(
                Odometry,
                f'{ns}/odom',
                lambda m, r=robot: self.on_odom(r, m),
                qos_profile_sensor_data,
            )
            self.create_subscription(
                Contacts, f'{ns}/bumper', lambda m, r=robot: self.on_bumper(r, m), 10
            )
            self.create_subscription(
                BatteryState,
                f'{ns}/battery',
                lambda m, r=robot: self.on_battery(r, m),
                qos_profile_sensor_data,
            )
            self._collision_state(robot, f'{ns}/collision_monitor_state')
        self.violation_pub = self.create_publisher(Violation, '/igor/violations', RELIABLE_10)
        self.create_subscription(Plan, '/igor/plan_gated', self.on_gated, LATCHED)
        self.create_subscription(String, '/igor/executor_status', self.on_status, LATCHED)
        self.create_subscription(EStop, '/igor/estop_request', self.on_estop, RELIABLE_10)
        self.create_subscription(EStop, '/igor/estop', self.on_estop, LATCHED)
        self.create_subscription(ResetRequest, '/igor/reset', self.on_reset, RELIABLE_10)
        self.create_subscription(UInt64, '/igor/heartbeat_ok', self.on_heartbeat, RELIABLE_10)
        self.create_timer(1.0 / RATE_HZ, self.tick)
        self.create_timer(1.0 / LIGHT_HZ, self.publish_lights)
        self.get_logger().info(
            f'igor_monitor configured for {len(self.robots)} robots'
            + (f', teleop {self.teleop}' if self.teleop else '')
        )

    def stop_all(self) -> None:
        """Zero on every cmd_vel_safe before the monitor stops publishing."""
        for pub in self.safe_pubs.values():
            pub.publish(Twist())

    def _collision_state(self, robot: str, topic: str) -> None:
        try:
            from nav2_msgs.msg import CollisionMonitorState
        except ImportError:  # the collision monitor is optional (full robots only)
            return

        def on_state(msg: CollisionMonitorState) -> None:
            watch = self.robots[robot]
            watch.field_stop = msg.action_type == CollisionMonitorState.STOP
            watch.slowed = msg.action_type == CollisionMonitorState.SLOWDOWN

        self.create_subscription(CollisionMonitorState, topic, on_state, 10)

    def now_s(self) -> float:
        return self.get_clock().now().nanoseconds * 1e-9

    # -- inputs -------------------------------------------------------------------------------

    def on_cmd(self, robot: str, msg: Twist) -> None:
        w = self.robots[robot]
        w.cmd = (msg.linear.x, msg.angular.z)
        w.cmd_at = self.now_s()
        self.evaluate(robot)

    def on_odom(self, robot: str, msg: Odometry) -> None:
        w = self.robots[robot]
        p = msg.pose.pose
        w.pose = Pose(p.position.x, p.position.y, yaw_of(p.orientation))
        t = msg.twist.twist.linear
        w.speed = math.hypot(t.x, t.y)
        w.odom_at = self.now_s()
        if w.rest is None:
            w.rest = to_cell(w.pose.x, w.pose.y)
        self.evaluate(robot)

    def on_bumper(self, robot: str, msg: Contacts) -> None:
        if len(msg.contacts) > 0 and not self.robots[robot].latch.bumper:
            self.robots[robot].latch.bumper = True
            self.evaluate(robot)

    def on_battery(self, robot: str, msg: BatteryState) -> None:
        if math.isfinite(msg.percentage):
            hist = self.robots[robot].battery
            now = self.now_s()
            hist.append((now, msg.percentage))
            while hist and now - hist[0][0] > 2.5:
                hist.pop(0)

    def on_heartbeat(self, _msg: UInt64) -> None:
        self.heartbeat_at = self.now_s()

    def on_estop(self, msg: EStop) -> None:
        if msg.engaged and not self.estop:
            self.estop = True
            self.estop_reason = msg.reason
            for robot in self.robots:
                self.evaluate(robot)

    def on_gated(self, msg: Plan) -> None:
        if self.gated is not None and msg.plan_id == self.gated.plan_id:
            return
        starts = {
            r: (int(x), int(y))
            for r, x, y in zip(msg.robots, msg.start_x, msg.start_y, strict=True)
        }
        # A latched plan from before a restart (robots elsewhere) never becomes a corridor.
        for robot, w in self.robots.items():
            start = starts.get(robot)
            if w.pose is None or start is None:
                self.get_logger().warning(f'ignoring gated plan {msg.plan_id}: no pose for {robot}')
                return
            cx, cy = start[0] + 0.5, -(start[1] + 0.5)
            if math.hypot(w.pose.x - cx, w.pose.y - cy) > START_TOLERANCE_M:
                self.get_logger().warning(
                    f'ignoring gated plan {msg.plan_id}: {robot} is not at its start cell'
                )
                return
        self.gated = msg
        ticks = [[(m.robot, (int(m.to_x), int(m.to_y))) for m in s.moves] for s in msg.steps]
        self.corridors = plan_corridors(msg.robots, starts, ticks)
        # A new gated plan clears the monitor's own stops (the gate checked the start poses).
        for w in self.robots.values():
            w.latch.on_gated_plan()

    def on_status(self, msg: String) -> None:
        try:
            doc = json.loads(msg.data)
        except ValueError:
            return
        self.executor_status = str(doc.get('status', ''))
        plan_id = str(doc.get('plan_id', ''))
        ended = self.executor_status in ('done', 'holding')
        if ended and self.gated is not None and plan_id == self.gated.plan_id and self.corridors:
            # The plan ended: every robot rests where it is.
            for w in self.robots.values():
                if w.pose is not None:
                    w.rest = to_cell(w.pose.x, w.pose.y)
            self.corridors = None

    def on_reset(self, msg: ResetRequest) -> None:
        if not self.acting:
            return
        targets = list(self.robots) if msg.target == 'fleet' else [msg.target.replace('_', '-')]
        for robot in targets:
            w = self.robots.get(robot)
            if w is None:
                continue
            refusal = w.latch.on_reset(w.pose, robot, self.world)
            if not refusal.ok:
                self.publish_violation(robot, refusal)
        if msg.target == 'fleet':
            self.estop = False
        self.get_logger().info(f'reset {msg.target}: {msg.reason}')

    # -- decisions ----------------------------------------------------------------------------

    def active(self) -> bool:
        return self.executor_status == 'running' or self.teleop is not None

    def evaluate(self, robot: str) -> tuple[float, float]:
        """Decide one robot now; publish its cmd_vel_safe; latch and report a new stop."""
        if not self.acting:
            return (0.0, 0.0)  # inactive: publishes nothing (stop_all sent zero on the way out)
        w = self.robots[robot]
        now = self.now_s()
        is_teleop = self.teleop is not None and robot == self.teleop.replace('_', '-')
        cells = None if self.corridors is None else self.corridors.get(robot)
        rest = w.rest if w.rest is not None else (0, 0)
        found = assess(
            pose=w.pose,
            robot=robot,
            corridor_cells=corridor(cells, rest),
            world=self.world,
            odom_age_s=None if w.odom_at is None else now - w.odom_at,
            estop=self.estop,
            bumper=w.latch.bumper,
            heartbeat_age_s=None if self.heartbeat_at is None else now - self.heartbeat_at,
            active=self.active(),
            teleop=is_teleop,
        )
        v, wz = w.cmd if now - w.cmd_at <= COMMAND_TIMEOUT_S else (0.0, 0.0)
        if found.ok and is_teleop and w.pose is not None:
            # The envelope zeroes a manual command that would reach a zone within 0.25 s. It is
            # not latched, so the operator can back away; it is reported once per approach.
            envelope = teleop_command(w.pose, v, wz, robot, self.world)
            v, wz = envelope.v, envelope.w
            if envelope.stop.ok:
                w.teleop_blocked = False
            elif not w.teleop_blocked:
                w.teleop_blocked = True
                self.publish_violation(robot, envelope.stop)
        if not found.ok and w.odom_at is None and found.rule == 'monitor.watchdog':
            # Never seen: hold it at zero without reporting (it is not there yet).
            v, wz = 0.0, 0.0
        else:
            new_stop = w.latch.observe(found)
            if new_stop is not None:
                self.publish_violation(robot, new_stop)
            if w.latch.stopped:
                v, wz = 0.0, 0.0
        twist = Twist()
        twist.linear.x = float(v)
        twist.angular.z = float(wz)
        self.safe_pubs[robot].publish(twist)
        return (v, wz)

    def publish_violation(self, robot: str, found: Assessment) -> None:
        msg = Violation()
        msg.rule = found.rule or ''
        msg.message = found.message
        msg.step = -1
        msg.subject = robot
        self.violation_pub.publish(msg)
        self.get_logger().warning(f'{found.rule}: {found.message}')

    def tick(self) -> None:
        for robot in self.robots:
            self.evaluate(robot)

    def publish_lights(self) -> None:
        if not self.acting:
            return
        holding = self.executor_status == 'holding'
        for robot, w in self.robots.items():
            charging = False
            if w.pose is not None and to_cell(w.pose.x, w.pose.y) in self.world.chargers:
                hist = [p for t, p in w.battery if self.now_s() - t <= 2.0]
                charging = len(hist) >= 2 and hist[-1] > hist[0]
            state = light_state(
                stopped=w.latch.stopped or self.estop or w.latch.bumper or w.field_stop,
                holding=holding,
                slowed=w.slowed,
                moving=w.speed > MOVING_MPS,
                charging=charging,
            )
            if self.lights.get(robot) == state:
                continue
            self.lights[robot] = state
            msg = LightState()
            msg.robot = w.name
            msg.state = state
            msg.stamp = self.get_clock().now().to_msg()
            self.light_pubs[robot].publish(msg)


def main() -> None:
    rclpy.init()
    node = Monitor()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
