"""leash_gate: the only way from a plan to the executor (igor-ros2 req. 4, igor-amr req. 5-6).

* Loads `<map>.world.json`, recomputes its hash and refuses to start on a mismatch or without
  `LEASH_GATE_KEY` (and without z3, which `proof.py` imports); publishes the hash on
  /igor/world_hash (transient-local).
* /igor/plan_request (anyone may publish) -> `gate.decide` -> /igor/verdict, and on approval
  /igor/plan_gated (this node is its only publisher). Re-check and proof rejections of a signed
  plan are logged as `Finding:` lines.
* /igor/heartbeat (signed) -> /igor/heartbeat_ok (seq) for the monitor's dead-man check.
* /igor/estop_request engaged -> latched /igor/estop; /igor/reset_request (signed, with a reason)
  -> /igor/reset and, for the fleet, /igor/estop released. Anything else is refused with an
  `estop.reset` violation.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import rclpy
from ament_index_python.packages import get_package_share_directory
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from std_msgs.msg import String, UInt64

from igor_interfaces.msg import (
    EStop,
    Heartbeat,
    Plan,
    ProofSummary,
    ResetRequest,
    Verdict,
)
from igor_interfaces.msg import Violation as ViolationMsg

from .auth import AuthMemory, check_heartbeat, check_reset
from .gate import Decision, GateMemory, MoveData, PlanData, decide
from .model import Violation
from .world import WorldError, load_world

MIN_KEY_CHARS = 16

LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)
RELIABLE_5 = QoSProfile(depth=5, reliability=ReliabilityPolicy.RELIABLE)
RELIABLE_10 = QoSProfile(depth=10, reliability=ReliabilityPolicy.RELIABLE)


def plan_data(msg: Plan) -> PlanData:
    return PlanData(
        plan_id=msg.plan_id,
        map_id=msg.map_id,
        scenario_id=msg.scenario_id,
        world_hash=msg.world_hash,
        session=msg.session,
        seq=int(msg.seq),
        issued_at=float(msg.issued_at),
        robots=tuple(msg.robots),
        start_x=tuple(int(v) for v in msg.start_x),
        start_y=tuple(int(v) for v in msg.start_y),
        steps=tuple(
            (
                int(s.tick),
                tuple(
                    MoveData(m.robot, m.to_x, m.to_y, bool(m.has_goal), m.goal_x, m.goal_y)
                    for m in s.moves
                ),
            )
            for s in msg.steps
        ),
        canonical=msg.canonical,
        signature=msg.signature,
        summary=msg.summary,
    )


def violation_msg(v: Violation) -> ViolationMsg:
    out = ViolationMsg()
    out.rule, out.message, out.step, out.subject = v.rule, v.message, int(v.step), v.subject
    return out


class Gate(Node):
    def __init__(self, key: bytes) -> None:
        super().__init__('leash_gate')
        self.key = key
        map_id = self.declare_parameter('map', 'fulfilment').value
        world_file = self.declare_parameter('world_file', '').value
        teleop = self.declare_parameter('teleop_robot', '').value
        self.teleop_robot = teleop or None
        if not world_file:
            share = Path(get_package_share_directory('igor_gazebo'))
            world_file = str(share / 'worlds' / f'{map_id}.world.json')
        self.world = load_world(world_file)
        self.memory = GateMemory()
        self.auth = AuthMemory()
        self.odom: dict[str, tuple[float, float]] = {}
        self.executor_status = 'idle'

        hash_pub = self.create_publisher(String, '/igor/world_hash', LATCHED)
        hash_pub.publish(String(data=self.world.world_hash))
        self.gated_pub = self.create_publisher(Plan, '/igor/plan_gated', LATCHED)
        self.verdict_pub = self.create_publisher(Verdict, '/igor/verdict', RELIABLE_10)
        self.violation_pub = self.create_publisher(ViolationMsg, '/igor/violations', RELIABLE_10)
        self.heartbeat_ok_pub = self.create_publisher(UInt64, '/igor/heartbeat_ok', RELIABLE_10)
        self.estop_pub = self.create_publisher(EStop, '/igor/estop', LATCHED)
        self.reset_pub = self.create_publisher(ResetRequest, '/igor/reset', RELIABLE_10)
        self.estop_engaged = False
        self.publish_estop(False, 'gate started', 'leash_gate')

        self.create_subscription(Plan, '/igor/plan_request', self.on_plan, RELIABLE_5)
        self.create_subscription(String, '/igor/executor_status', self.on_status, LATCHED)
        self.create_subscription(Heartbeat, '/igor/heartbeat', self.on_heartbeat, RELIABLE_10)
        self.create_subscription(EStop, '/igor/estop_request', self.on_estop_request, RELIABLE_10)
        self.create_subscription(ResetRequest, '/igor/reset_request', self.on_reset, RELIABLE_10)
        for r in self.world.robots:
            self.create_subscription(
                Odometry,
                f'/igor/{r.id.replace("-", "_")}/odom',
                lambda msg, robot=r.id: self.on_odom(robot, msg),
                qos_profile_sensor_data,
            )
        self.get_logger().info(
            f'leash_gate ready: world {self.world.map_id} {self.world.world_hash}, '
            f'{len(self.world.robots)} robots'
        )

    def now_s(self) -> float:
        return self.get_clock().now().nanoseconds * 1e-9

    # -- plans --------------------------------------------------------------------------------

    def on_odom(self, robot: str, msg: Odometry) -> None:
        p = msg.pose.pose.position
        self.odom[robot] = (p.x, p.y)

    def on_status(self, msg: String) -> None:
        try:
            status = json.loads(msg.data).get('status')
        except (ValueError, AttributeError):
            return
        if isinstance(status, str):
            self.executor_status = status

    def on_plan(self, msg: Plan) -> None:
        try:
            data = plan_data(msg)
            decision = decide(
                data,
                self.world,
                self.memory,
                dict(self.odom),
                self.now_s(),
                self.key,
                executor_status=self.executor_status,
                teleop_robot=self.teleop_robot,
            )
        except Exception as exc:  # noqa: BLE001 - a crash must be a rejection, never a pass
            self.get_logger().error(f'gate check failed: {exc!r}')
            decision = Decision(
                'rejected',
                '',
                (
                    Violation(
                        'gate.schema', 'The gate could not check this plan, so it refused it.'
                    ),
                ),
                self.memory,
            )
        for line in decision.findings:
            self.get_logger().warning(line)
        if decision.approved:
            self.memory = decision.memory
            self.gated_pub.publish(msg)
            # The executor will be running: refuse the next plan until it reports otherwise.
            self.executor_status = 'running'
        self.publish_verdict(decision)
        summary = ', '.join(v.rule for v in decision.violations) or 'approved'
        self.get_logger().info(f'plan {decision.plan_id or "?"}: {summary}')

    def publish_verdict(self, d: Decision) -> None:
        msg = Verdict()
        msg.plan_id = d.plan_id
        msg.status = d.status
        msg.source = 'gate'
        msg.violations = [violation_msg(v) for v in d.violations]
        msg.stamp = self.get_clock().now().to_msg()
        proofs = ProofSummary()
        if d.proof is None:
            proofs.status = 'skipped'
        else:
            proofs.status = d.proof.status
            proofs.checked = d.proof.checked
            proofs.proved = d.proof.proved
            proofs.ms = d.proof.ms
            proofs.z3_version = d.proof.z3_version
        msg.proofs = proofs
        self.verdict_pub.publish(msg)

    # -- heartbeat, e-stop, reset -------------------------------------------------------------

    def on_heartbeat(self, msg: Heartbeat) -> None:
        ok, self.auth = check_heartbeat(
            self.key,
            self.auth,
            session=msg.session,
            seq=int(msg.seq),
            stamp_ms=int(msg.stamp_ms),
            mac=msg.mac,
            now_s=self.now_s(),
        )
        if ok:
            self.heartbeat_ok_pub.publish(UInt64(data=int(msg.seq)))

    def publish_estop(self, engaged: bool, reason: str, source: str) -> None:
        self.estop_engaged = engaged
        msg = EStop()
        msg.engaged, msg.reason, msg.source = engaged, reason, source
        msg.stamp = self.get_clock().now().to_msg()
        self.estop_pub.publish(msg)

    def on_estop_request(self, msg: EStop) -> None:
        if msg.engaged:
            reason = msg.reason or 'no reason given'
            self.get_logger().warning(f'e-stop engaged by {msg.source or "?"}: {reason}')
            self.publish_estop(True, reason, msg.source or 'unknown')
            return
        self.violation_pub.publish(
            violation_msg(
                Violation(
                    'estop.reset',
                    'E-stop reset refused: send a signed reset with a reason.',
                    -1,
                    'fleet',
                )
            )
        )

    def on_reset(self, msg: ResetRequest) -> None:
        refusal, self.auth = check_reset(
            self.key,
            self.auth,
            target=msg.target,
            reason=msg.reason,
            session=msg.session,
            seq=int(msg.seq),
            mac=msg.mac,
        )
        if refusal is not None:
            self.get_logger().warning(refusal.message)
            self.violation_pub.publish(violation_msg(refusal))
            return
        self.get_logger().info(f'reset {msg.target}: {msg.reason}')
        self.reset_pub.publish(msg)
        if msg.target == 'fleet' and self.estop_engaged:
            self.publish_estop(False, msg.reason, 'leash-bridge reset')


def main() -> None:
    rclpy.init()
    raw = os.environ.get('LEASH_GATE_KEY', '')
    if len(raw) < MIN_KEY_CHARS:
        print(
            f'leash_gate: LEASH_GATE_KEY is missing or shorter than {MIN_KEY_CHARS} characters; '
            'refusing to start.',
            file=sys.stderr,
        )
        rclpy.try_shutdown()
        sys.exit(1)
    try:
        node = Gate(raw.encode('utf-8'))
    except WorldError as exc:
        print(f'leash_gate: refusing to start: {exc}', file=sys.stderr)
        rclpy.try_shutdown()
        sys.exit(1)
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
