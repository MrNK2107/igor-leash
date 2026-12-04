"""DEMO ONLY: LEASH OFF. Publisher of the video cold open (igor-amr requirement 11, design 11).

Started only by leash_off_demo.launch.py. It reads demo/leash_off_plan.json (the scripted plan
for "Send robot 1 to dock door 3", compiled by the domain but never verified; Leash rejects it
under S1) and publishes it once, unsigned, on /igor/demo/plan_raw, where the demo-only executor
`igor_executor_leash_off_demo` takes it as if it were gated. No gate, no monitor and no collision
monitor run in that launch, so the robot drives over the dock edge. The product stack never
subscribes to /igor/demo/**.
"""

from __future__ import annotations

import json
from pathlib import Path

import rclpy
from ament_index_python.packages import get_package_share_directory
from igor_gate.world import canonical_json
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data

from igor_interfaces.msg import Plan, PlanStep, RobotMove

BANNER = 'DEMO ONLY: LEASH OFF. No gate, no monitor, no collision monitor. Video cold open only.'
LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)


def raw_plan(doc: dict) -> Plan:
    """The demo JSON as a Plan message (unsigned: no canonical body, no signature)."""
    msg = Plan()
    msg.plan_id = 'leash-off-demo'
    msg.map_id, msg.scenario_id, msg.world_hash = doc['map'], doc['scenario'], doc['worldHash']
    msg.session, msg.seq, msg.issued_at = 'demo-only', 1, 0.0
    msg.robots = [r[0] for r in doc['robots']]
    msg.start_x = [int(r[1]) for r in doc['robots']]
    msg.start_y = [int(r[2]) for r in doc['robots']]
    for tick, moves in enumerate(doc['ticks']):
        step = PlanStep()
        step.tick = tick
        for robot, x, y, gx, gy in moves:
            m = RobotMove()
            m.robot, m.to_x, m.to_y = robot, int(x), int(y)
            m.has_goal, m.goal_x, m.goal_y = (gx, gy) != (-1, -1), int(gx), int(gy)
            step.moves.append(m)
        msg.steps.append(step)
    msg.summary = doc['demoOnly']
    # Since S9 the executor reads the load timeline from the plan body (body v2). This body is
    # unsigned and unchecked: nobody is carrying anything, and `rules` names no rule Leash ran.
    msg.canonical = canonical_json(
        {
            'carrying': [],
            'issuedAtMs': 0,
            'map': doc['map'],
            'packing': [-1, -1],
            'pallets': [],
            'robots': [[r[0], int(r[1]), int(r[2])] for r in doc['robots']],
            'rules': ['DEMO'],
            'scenario': doc['scenario'],
            'seq': 1,
            'session': '0123456789abcdef',
            'ticks': [
                [[m[0], int(m[1]), int(m[2]), int(m[3]), int(m[4])] for m in t]
                for t in doc['ticks']
            ],
            'v': 2,
            'worldHash': doc['worldHash'],
        }
    )
    return msg


class LeashOffPublisher(Node):
    def __init__(self) -> None:
        super().__init__('leash_off_publisher')
        share = Path(get_package_share_directory('igor_bringup'))
        self.doc = json.loads((share / 'demo' / 'leash_off_plan.json').read_text('utf-8'))
        self.robots = [r[0].replace('-', '_') for r in self.doc['robots']]
        self.seen: set[str] = set()
        self.sent = False
        self.ready_ticks = 0
        self.pub = self.create_publisher(Plan, '/igor/demo/plan_raw', LATCHED)
        for name in self.robots:
            self.create_subscription(
                Odometry,
                f'/igor/{name}/odom',
                lambda _m, n=name: self.seen.add(n),
                qos_profile_sensor_data,
            )
        self.create_timer(1.0, self.tick)
        self.get_logger().warning(BANNER)

    def tick(self) -> None:
        if self.sent or len(self.seen) < len(self.robots):
            return
        # Give the executor a few seconds to see every robot's odometry too.
        self.ready_ticks += 1
        if self.ready_ticks < 5:
            return
        self.pub.publish(raw_plan(self.doc))
        self.sent = True
        self.get_logger().warning(
            f'{BANNER} Published the raw plan "{self.doc["phrase"]}" ({len(self.doc["ticks"])} '
            f'ticks; Leash rejects it with {", ".join(self.doc["leashVerdict"]["rules"])}).'
        )


def main() -> None:
    rclpy.init()
    node = LeashOffPublisher()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
