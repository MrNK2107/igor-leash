"""Test-side ROS node for the launch tests: watches every fleet topic, signs and sends plans,
heartbeats and resets with the test key (igor_gate.testing). Needs rclpy (launch tests only).

The heartbeat is sent from its own thread, not from a timer on the probe's executor: that
executor also handles every robot's odometry and cmd_vel_safe (hundreds of messages a second),
and on a loaded machine a timer queued behind them could miss the monitor's 0.5 s dead-man
window, so the monitor would (correctly) stop a robot for a reason the test is not about
(Kiro run 56, the lifecycle and teleop launch-test flakes).
"""

from __future__ import annotations

import json
import math
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import rclpy
from geometry_msgs.msg import Point, Twist
from igor_gate.gate import PlanData
from igor_gate.testing import TEST_KEY, TEST_SESSION, body, heartbeat_mac, reset_mac, signed_plan
from igor_gate.world import World, load_world
from nav_msgs.msg import Odometry
from rclpy.executors import SingleThreadedExecutor
from rclpy.node import Node
from rclpy.parameter import Parameter
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from std_msgs.msg import String, UInt64

from igor_interfaces.msg import (
    EStop,
    Heartbeat,
    LightState,
    Plan,
    PlanStep,
    ResetRequest,
    RobotMove,
    Verdict,
)
from igor_interfaces.msg import Violation as ViolationMsg

LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)
RELIABLE_10 = QoSProfile(depth=10, reliability=ReliabilityPolicy.RELIABLE)


def installed_world(map_id: str = 'fulfilment') -> World:
    from ament_index_python.packages import get_package_share_directory

    share = Path(get_package_share_directory('igor_gazebo'))
    return load_world(share / 'worlds' / f'{map_id}.world.json')


def plan_msg(p: PlanData) -> Plan:
    msg = Plan()
    msg.plan_id, msg.map_id, msg.scenario_id = p.plan_id, p.map_id, p.scenario_id
    msg.world_hash, msg.session, msg.seq, msg.issued_at = (
        p.world_hash,
        p.session,
        p.seq,
        p.issued_at,
    )
    msg.robots = list(p.robots)
    msg.start_x, msg.start_y = list(p.start_x), list(p.start_y)
    for tick, moves in p.steps:
        step = PlanStep()
        step.tick = tick
        for m in moves:
            rm = RobotMove()
            rm.robot, rm.to_x, rm.to_y = m.robot, m.to_x, m.to_y
            rm.has_goal, rm.goal_x, rm.goal_y = m.has_goal, m.goal_x, m.goal_y
            step.moves.append(rm)
        msg.steps.append(step)
    msg.summary, msg.canonical, msg.signature = p.summary, p.canonical, p.signature
    return msg


@dataclass
class Log:
    verdicts: list[Verdict] = field(default_factory=list)
    violations: list[tuple[float, ViolationMsg]] = field(default_factory=list)
    status: dict = field(default_factory=dict)
    statuses: list[dict] = field(default_factory=list)
    nonzero_nav: list[tuple[float, str]] = field(default_factory=list)
    safe: dict[str, list[tuple[float, float, float]]] = field(default_factory=dict)
    odom: dict[str, tuple[float, float, float, float]] = field(default_factory=dict)  # x y v t
    world_hash: str = ''
    heartbeat_ok: list[float] = field(default_factory=list)  # monotonic receive times
    lights: dict[str, str] = field(default_factory=dict)


class FleetProbe(Node):
    def __init__(self, world: World, *, sim_time: bool = False) -> None:
        # With Gazebo (sim_time) the gate judges plan and heartbeat stamps on simulation time,
        # so the probe must sign with the same clock.
        overrides = [Parameter('use_sim_time', value=True)] if sim_time else []
        super().__init__('fleet_probe', parameter_overrides=overrides)
        self.world = world
        self.log = Log()
        self.lock = threading.RLock()  # re-entrant: wait() predicates may read through helpers
        self.seq = 0
        self.heartbeat_seq = 0
        self.reset_seq = 0
        self.heartbeats_on = False
        self.plan_pub = self.create_publisher(Plan, '/igor/plan_request', 10)
        self.hb_pub = self.create_publisher(Heartbeat, '/igor/heartbeat', 10)
        self.estop_pub = self.create_publisher(EStop, '/igor/estop_request', 10)
        self.reset_pub = self.create_publisher(ResetRequest, '/igor/reset_request', 10)
        self.nav_pubs = {}
        self.pose_pubs = {}
        self.create_subscription(Verdict, '/igor/verdict', self._verdict, RELIABLE_10)
        self.create_subscription(ViolationMsg, '/igor/violations', self._violation, RELIABLE_10)
        self.create_subscription(String, '/igor/executor_status', self._status, LATCHED)
        self.create_subscription(String, '/igor/world_hash', self._hash, LATCHED)
        self.create_subscription(UInt64, '/igor/heartbeat_ok', self._heartbeat_ok, RELIABLE_10)
        for r in world.robots:
            name = r.id.replace('-', '_')
            self.nav_pubs[r.id] = self.create_publisher(Twist, f'/igor/{name}/cmd_vel_nav', 10)
            self.pose_pubs[r.id] = self.create_publisher(Point, f'/igor/{name}/fake_set_pose', 10)
            self.create_subscription(
                Twist, f'/igor/{name}/cmd_vel_nav', lambda m, rid=r.id: self._nav(rid, m), 50
            )
            self.create_subscription(
                Twist, f'/igor/{name}/cmd_vel_safe', lambda m, rid=r.id: self._safe(rid, m), 50
            )
            self.create_subscription(
                Odometry,
                f'/igor/{name}/odom',
                lambda m, rid=r.id: self._odom(rid, m),
                qos_profile_sensor_data,
            )
            self.create_subscription(
                LightState, f'/igor/{name}/light', lambda m, rid=r.id: self._light(rid, m), LATCHED
            )
        self._stop = threading.Event()
        self._beat = threading.Thread(target=self._heartbeat_loop, daemon=True)
        self._beat.start()
        self._exec = SingleThreadedExecutor()
        self._exec.add_node(self)
        self._spin = threading.Thread(target=self._exec.spin, daemon=True)
        self._spin.start()

    def close(self) -> None:
        self._stop.set()
        self._beat.join(timeout=1.0)
        self._exec.shutdown()
        self.destroy_node()

    # -- recording ----------------------------------------------------------------------------

    def _verdict(self, m: Verdict) -> None:
        with self.lock:
            self.log.verdicts.append(m)

    def _violation(self, m: ViolationMsg) -> None:
        with self.lock:
            self.log.violations.append((time.monotonic(), m))

    def _status(self, m: String) -> None:
        doc = json.loads(m.data)
        with self.lock:
            self.log.status = doc
            self.log.statuses.append(doc)

    def _hash(self, m: String) -> None:
        self.log.world_hash = m.data

    def _heartbeat_ok(self, _m: UInt64) -> None:
        with self.lock:
            self.log.heartbeat_ok.append(time.monotonic())

    def _light(self, robot: str, m: LightState) -> None:
        with self.lock:
            self.log.lights[robot] = m.state

    def _nav(self, robot: str, m: Twist) -> None:
        if abs(m.linear.x) > 1e-9 or abs(m.angular.z) > 1e-9:
            with self.lock:
                self.log.nonzero_nav.append((time.monotonic(), robot))

    def _safe(self, robot: str, m: Twist) -> None:
        with self.lock:
            self.log.safe.setdefault(robot, []).append((time.monotonic(), m.linear.x, m.angular.z))

    def _odom(self, robot: str, m: Odometry) -> None:
        p = m.pose.pose.position
        v = math.hypot(m.twist.twist.linear.x, m.twist.twist.linear.y)
        with self.lock:
            self.log.odom[robot] = (p.x, p.y, v, time.monotonic())

    # -- helpers ------------------------------------------------------------------------------

    def wait(self, predicate: Callable[[], bool], timeout: float, what: str) -> None:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            with self.lock:
                if predicate():
                    return
            time.sleep(0.01)
        raise AssertionError(f'timed out after {timeout} s waiting for {what}')

    def now_ms(self) -> int:
        return self.get_clock().now().nanoseconds // 1_000_000

    def cells(self) -> list[tuple[str, tuple[int, int]]]:
        """Every robot's current cell (from odometry), in world order."""
        out = []
        with self.lock:
            for r in self.world.robots:
                x, y, _v, _t = self.log.odom[r.id]
                out.append((r.id, (math.floor(x), math.floor(-y))))
        return out

    def make_plan(self, ticks: list, *, starts=None, key: str = TEST_KEY, **kw) -> PlanData:
        self.seq += 1
        doc = body(
            starts=starts if starts is not None else self.cells(),
            ticks=ticks,
            world_hash=kw.pop('world_hash', self.world.world_hash),
            seq=kw.pop('seq', self.seq),
            session=kw.pop('session', TEST_SESSION),
            issued_at_ms=kw.pop('issued_at_ms', self.now_ms()),
            **kw,
        )
        return signed_plan(doc, key)

    def send(self, plan: PlanData) -> Verdict:
        """Publish a plan and wait for the gate's verdict on it."""
        msg = plan_msg(plan)
        start = len(self.log.verdicts)
        self.plan_pub.publish(msg)
        self.wait(
            lambda: any(v.source == 'gate' for v in self.log.verdicts[start:]), 10.0, 'a verdict'
        )
        with self.lock:
            return next(v for v in self.log.verdicts[start:] if v.source == 'gate')

    def wait_heartbeat_ok(self, after: float, timeout: float = 10.0) -> None:
        """Wait until the gate has accepted a heartbeat sent after `after` (monotonic): only then
        does the monitor see a live dead-man signal."""
        self.wait(lambda: any(t > after for t in self.log.heartbeat_ok), timeout, 'a heartbeat_ok')

    def _heartbeat_loop(self) -> None:
        while not self._stop.wait(0.1):
            try:
                self._heartbeat()
            except Exception:  # noqa: BLE001 - shutting down: the context may be gone
                if self._stop.is_set():
                    return
                raise

    def _heartbeat(self) -> None:
        if not self.heartbeats_on:
            return
        self.heartbeat_seq += 1
        stamp = self.now_ms()
        msg = Heartbeat()
        msg.session, msg.seq, msg.stamp_ms = TEST_SESSION, self.heartbeat_seq, stamp
        msg.mac = heartbeat_mac(TEST_SESSION, self.heartbeat_seq, stamp)
        self.hb_pub.publish(msg)

    def reset(self, target: str, reason: str) -> None:
        self.reset_seq += 1
        msg = ResetRequest()
        msg.target, msg.reason, msg.session, msg.seq = target, reason, TEST_SESSION, self.reset_seq
        msg.mac = reset_mac(target, reason, TEST_SESSION, self.reset_seq)
        self.reset_pub.publish(msg)

    def teleport(self, robot: str, x: float, y: float, yaw: float = 0.0) -> float:
        self.pose_pubs[robot].publish(Point(x=x, y=y, z=yaw))
        return time.monotonic()

    def estop(self, reason: str) -> float:
        msg = EStop()
        msg.engaged, msg.reason, msg.source = True, reason, 'fleet_probe'
        self.estop_pub.publish(msg)
        return time.monotonic()


def init() -> None:
    if not rclpy.ok():
        rclpy.init()


def shutdown() -> None:
    rclpy.try_shutdown()
