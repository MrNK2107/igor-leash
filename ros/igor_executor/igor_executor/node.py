"""igor_executor: follows gated plans tick by tick (igor-ros2 requirement 5).

Subscribes only to /igor/plan_gated (published by the gate alone). At 20 Hz it drives each robot
that moves in the current tick towards the tick's cell centre on /igor/robot_<n>/cmd_vel_nav
(the monitor decides what reaches the wheels) and advances when every moving robot is within
0.15 m (tick barrier). Any monitor violation or an engaged e-stop holds the whole plan; it is
dropped and a new gated plan is needed. While idle it publishes nothing on cmd_vel_nav, so a
leashed teleop on the same topic is never overridden.

Lift deck (igor-amr requirement 14.2, rule S9; pure logic in `lift.py`): who carries at each tick
comes from the plan's signed body. A robot that is carrying turns to face its first loaded move
before it raises the deck on /igor/robot_<n>/lift_cmd (std_msgs/Float64, metres; bridged to the
Gazebo JointPositionController by sim.launch.py), a robot that delivered lowers the deck before it
turns, nothing moves while a deck moves, and loaded robots drive at most 0.5 m/s and 0.5 rad/s.
The plan is done only when every deck has settled.

A managed (lifecycle) node (igor-amr requirement 8.1): it builds everything in `configure` and
acts only while `active`. Deactivated mid-plan it publishes zero once and holds the plan, so a
new gated plan is needed after reactivation. `map` and `world_file` are read-only parameters.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import rclpy
from ament_index_python.packages import get_package_share_directory
from geometry_msgs.msg import Twist
from igor_gate.managed import READ_ONLY, Managed
from igor_gate.signing import BodyError, parse_body
from igor_gate.world import cell_center
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.lifecycle import State, TransitionCallbackReturn
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from std_msgs.msg import Float64, String

from igor_interfaces.msg import EStop, Plan, RobotState, Violation

from .controller import (
    Gains,
    GatedTick,
    Pose,
    barrier_ready,
    final_settle_done,
    final_settle_pending,
    tick_targets,
    wrap,
)
from .lift import Deck, deck_settled, lift_step

RATE_HZ = 20.0
STATE_HZ = 10.0
START_TOLERANCE_M = 0.25
# Rules that do not concern motion (a refused reset changes nothing).
IGNORED_RULES = frozenset({'estop.reset'})

LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)
RELIABLE_10 = QoSProfile(depth=10, reliability=ReliabilityPolicy.RELIABLE)


def topic_name(robot_id: str) -> str:
    """'robot-3' -> 'robot_3' (ROS names cannot contain '-')."""
    return robot_id.replace('-', '_')


def yaw_of(q) -> float:  # noqa: ANN001 - geometry_msgs/Quaternion
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


def load_robot_ids(path: Path) -> list[str]:
    doc = json.loads(path.read_text(encoding='utf-8'))
    return [r['id'] for r in doc['robots']]


class Executor(Managed):
    def __init__(self) -> None:
        super().__init__('igor_executor')
        self.declare_parameter('map', 'fulfilment', READ_ONLY)
        self.declare_parameter('world_file', '', READ_ONLY)
        self.status = 'idle'

    def build(self) -> None:
        map_id = self.get_parameter('map').value
        world_file = self.get_parameter('world_file').value
        if not world_file:
            share = Path(get_package_share_directory('igor_gazebo'))
            world_file = str(share / 'worlds' / f'{map_id}.world.json')
        self.robots = load_robot_ids(Path(world_file))
        self.gains = Gains()

        self.poses: dict[str, Pose] = {}
        # Latest (|v|, |w|) per robot, for the final settle; see on_odom.
        self.speeds: dict[str, tuple[float, float]] = {}
        self.odom_seen: dict[str, tuple[float, Pose]] = {}
        self.plan_id = ''
        self.status = 'idle'
        self.ticks: list[GatedTick] = []
        self.tick = 0
        self.cells: dict[str, tuple[int, int]] = {}
        self.starts: dict[str, tuple[int, int]] = {}
        self.settle_since: float | None = None
        self.carrying: list[frozenset[str]] = [frozenset()]
        self.decks: dict[str, Deck] = {r: Deck() for r in self.robots}
        self.cmd_pubs = {
            r: self.create_publisher(Twist, f'/igor/{topic_name(r)}/cmd_vel_nav', 10)
            for r in self.robots
        }
        self.lift_pubs = {
            r: self.create_publisher(Float64, f'/igor/{topic_name(r)}/lift_cmd', LATCHED)
            for r in self.robots
        }
        self.state_pubs = {
            r: self.create_publisher(RobotState, f'/igor/{topic_name(r)}/state', 10)
            for r in self.robots
        }
        self.status_pub = self.create_publisher(String, '/igor/executor_status', LATCHED)
        for r in self.robots:
            self.create_subscription(
                Odometry,
                f'/igor/{topic_name(r)}/odom',
                lambda msg, robot=r: self.on_odom(robot, msg),
                qos_profile_sensor_data,
            )
        self.create_subscription(Plan, '/igor/plan_gated', self.on_plan, LATCHED)
        self.create_subscription(Violation, '/igor/violations', self.on_violation, RELIABLE_10)
        self.create_subscription(EStop, '/igor/estop', self.on_estop, LATCHED)
        self.create_timer(1.0 / RATE_HZ, self.step)
        self.create_timer(1.0 / STATE_HZ, self.publish_states)
        self.create_timer(1.0, self.publish_status)
        self.get_logger().info(f'igor_executor configured for {len(self.robots)} robots')

    def on_activate(self, state: State) -> TransitionCallbackReturn:
        result = super().on_activate(state)
        self.publish_status()
        return result

    def stop_all(self) -> None:
        self.hold('igor_executor deactivated')

    # -- inputs -------------------------------------------------------------------------------

    def on_odom(self, robot: str, msg: Odometry) -> None:
        p = msg.pose.pose
        pose = Pose(p.position.x, p.position.y, yaw_of(p.orientation))
        self.poses[robot] = pose
        # Speed: the odom twist, and the pose delta between messages as a fallback in case the
        # Gazebo odometry bridge leaves the twist empty. The larger of the two counts.
        v = abs(msg.twist.twist.linear.x)
        w = abs(msg.twist.twist.angular.z)
        t = msg.header.stamp.sec + msg.header.stamp.nanosec * 1e-9
        prev = self.odom_seen.get(robot)
        if prev is not None and t - prev[0] > 1e-3:
            dt = t - prev[0]
            v = max(v, math.hypot(pose.x - prev[1].x, pose.y - prev[1].y) / dt)
            w = max(w, abs(wrap(pose.yaw - prev[1].yaw)) / dt)
        self.odom_seen[robot] = (t, pose)
        self.speeds[robot] = (v, w)

    def on_plan(self, msg: Plan) -> None:
        if not self.acting:
            return  # a plan gated while inactive is never run (a new one is needed)
        if msg.plan_id == self.plan_id:
            return
        if self.status == 'running':
            self.get_logger().warning(f'ignoring gated plan {msg.plan_id}: still running')
            return
        starts = dict(zip(msg.robots, zip(msg.start_x, msg.start_y, strict=True), strict=True))
        # A latched plan from before a restart (or any plan the robots are not at the start of)
        # is never executed.
        for robot in self.robots:
            pose = self.poses.get(robot)
            start = starts.get(robot)
            if pose is None or start is None:
                self.get_logger().warning(f'ignoring gated plan {msg.plan_id}: no pose for {robot}')
                return
            cx, cy = start[0] + 0.5, -(start[1] + 0.5)
            if math.hypot(pose.x - cx, pose.y - cy) > START_TOLERANCE_M:
                self.get_logger().warning(
                    f'ignoring gated plan {msg.plan_id}: {robot} is not at its start cell'
                )
                return
        try:
            carrying = parse_body(msg.canonical).timeline().carrying()
        except BodyError as exc:  # the gate parsed it; if this ever fails, never run it
            self.get_logger().error(f'ignoring gated plan {msg.plan_id}: {exc}')
            return
        if len(carrying) != len(msg.steps) + 1:
            self.get_logger().error(f'ignoring gated plan {msg.plan_id}: body and steps differ')
            return
        self.carrying = carrying
        self.plan_id = msg.plan_id
        self.cells = {r: (int(x), int(y)) for r, (x, y) in starts.items()}
        self.starts = dict(self.cells)
        self.ticks = [
            GatedTick({m.robot: (int(m.to_x), int(m.to_y)) for m in step.moves})
            for step in msg.steps
        ]
        self.tick = 0
        self.settle_since = None
        self.set_status('running' if self.ticks else 'done')
        self.get_logger().info(f'running plan {msg.plan_id}: {len(self.ticks)} ticks')

    def on_violation(self, msg: Violation) -> None:
        if msg.rule in IGNORED_RULES:
            return
        self.hold(f'{msg.rule}: {msg.message}')

    def on_estop(self, msg: EStop) -> None:
        if msg.engaged:
            self.hold(f'e-stop: {msg.reason}')

    # -- control ------------------------------------------------------------------------------

    def hold(self, why: str) -> None:
        if self.status != 'running':
            return
        self.publish_zero()
        self.ticks = []
        self.set_status('holding')
        self.get_logger().warning(f'holding plan {self.plan_id} at tick {self.tick}: {why}')

    def publish_zero(self) -> None:
        for pub in self.cmd_pubs.values():
            pub.publish(Twist())

    def step(self) -> None:
        if not self.acting or self.status != 'running':
            return
        tick = self.ticks[self.tick]
        targets = tick_targets(tick, self.cells)
        # Who carries now: at the start of this tick, or after the last one while settling.
        loaded = self.carrying[len(self.ticks) if self.settle_since is not None else self.tick]
        if self.settle_since is not None:
            # Final settle: every robot that moved during the plan, onto its last cell centre.
            final = {**self.cells, **tick.moves}
            targets = {r: cell_center(c) for r, c in final.items() if c != self.starts.get(r)}
        now = self.get_clock().now().nanoseconds * 1e-9
        for robot in self.robots:
            out = lift_step(
                pose=self.poses.get(robot),
                target=targets.get(robot),
                loaded=robot in loaded,
                deck=self.decks[robot],
                now=now,
                gains=self.gains,
            )
            self.decks[robot] = out.deck
            if out.command_deck is not None:
                self.lift_pubs[robot].publish(Float64(data=out.command_deck))
                self.get_logger().info(f'{robot}: {out.phase} deck ({out.command_deck:.2f} m)')
            twist = Twist()
            twist.linear.x = out.v
            twist.angular.z = out.w
            self.cmd_pubs[robot].publish(twist)
        ready = barrier_ready(targets, self.poses, self.gains.barrier_tolerance)
        last = self.tick == len(self.ticks) - 1
        if last and (ready or self.settle_since is not None):
            # Once settling has begun, `settled` runs every step so its hard cap can end a robot
            # that never gets within the barrier tolerance.
            if not (
                self.settled(targets)
                and all(deck_settled(self.decks[r], r in loaded, now) for r in self.robots)
            ):
                return  # keep driving onto the final cell centres, decks settling
        elif not ready:
            return
        self.cells.update(tick.moves)
        self.tick += 1
        if self.tick >= len(self.ticks):
            self.finish()
        else:
            self.publish_status()

    def settled(self, targets: dict[str, tuple[float, float]]) -> bool:
        """Final settle over: robots near their centres and stopped, or the hard cap passed."""
        now = self.get_clock().now().nanoseconds * 1e-9
        if self.settle_since is None:
            self.settle_since = now
            return False  # the next steps drive every robot that moved onto its final centre
        elapsed = now - self.settle_since
        dists = {
            r: math.hypot(tx - p.x, ty - p.y)
            for r, (tx, ty) in targets.items()
            if (p := self.poses.get(r)) is not None
        }
        for r in targets.keys() - dists.keys():
            dists[r] = math.inf  # no odometry yet
        if not final_settle_done(dists, self.speeds, elapsed, self.gains):
            return False
        pending = final_settle_pending(dists, self.speeds, elapsed, self.gains)
        if pending:
            late = ', '.join(f'{r} {dists[r]:.3f} m' for r in sorted(pending))
            self.get_logger().warning(
                f'final settle gave up after {elapsed:.1f} s sim, still not settled: {late}'
            )
        return True

    def finish(self) -> None:
        # Settle on the last waypoints before reporting done (zero is sent by the monitor's
        # command timeout as well).
        self.publish_zero()
        self.set_status('done')
        self.get_logger().info(f'plan {self.plan_id} done')

    # -- outputs ------------------------------------------------------------------------------

    def set_status(self, status: str) -> None:
        self.status = status
        self.publish_status()

    def publish_status(self) -> None:
        if not self.acting:
            return
        msg = String()
        msg.data = json.dumps(
            {'status': self.status, 'plan_id': self.plan_id, 'tick': self.tick}, sort_keys=True
        )
        self.status_pub.publish(msg)

    def publish_states(self) -> None:
        if not self.acting:
            return
        state_of = {'running': 'following', 'holding': 'holding'}.get(self.status, 'idle')
        for robot in self.robots:
            pose = self.poses.get(robot)
            if pose is None:
                continue
            msg = RobotState()
            msg.robot = robot
            msg.x, msg.y, msg.yaw = pose.x, pose.y, pose.yaw
            msg.cell_x, msg.cell_y = math.floor(pose.x), math.floor(-pose.y)
            msg.tick = self.tick
            msg.status = state_of
            msg.plan_id = self.plan_id
            self.state_pubs[robot].publish(msg)


def main() -> None:
    rclpy.init()
    node = Executor()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
