"""igor_teleop_standin: a scripted stand-in for `teleop_twist_keyboard` (demo beat "teleop").

`make ros-teleop ROBOT=<n>` gives a person the keyboard; the demo needs the same input without
one. This node does what a careless operator would: it publishes Twist on the same topic the
keyboard is remapped to, /igor/robot_<n>/cmd_vel_nav, at 0.8 m/s along a free path straight
into a no-go zone (the dock edge by default). It has no special rights: the monitor caps it at
0.5 m/s and its teleop envelope stops the robot at the line, the collision monitor still
applies, and the gate rejects every plan while teleop is on.

It ends when the robot has been held for 3 s of sim time while being told to drive (or after
`timeout_s`), and prints one line `TELEOP_RESULT {json}` for the demo driver.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import rclpy
from ament_index_python.packages import get_package_share_directory
from geometry_msgs.msg import Twist
from igor_executor.controller import Gains, Pose, command
from igor_gate.world import cell_center, cell_of, load_world
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data

from .teleop_path import path_into_zone

RATE_HZ = 20.0
HELD_S = 3.0
WAYPOINT_REACHED_M = 0.3


def yaw_of(q) -> float:  # noqa: ANN001 - geometry_msgs/Quaternion
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


class TeleopStandin(Node):
    def __init__(self) -> None:
        super().__init__('igor_teleop_standin')
        map_id = self.declare_parameter('map', 'fulfilment').value
        self.robot = self.declare_parameter('robot', 'robot_1').value
        self.zone = self.declare_parameter('zone', 'zone-dock-edge-3').value
        speed = float(self.declare_parameter('speed', 0.8).value)
        self.timeout_s = float(self.declare_parameter('timeout_s', 240.0).value)
        share = Path(get_package_share_directory('igor_gazebo'))
        self.world = load_world(share / 'worlds' / f'{map_id}.world.json')
        self.gains = Gains(v_max=speed)
        self.pose: Pose | None = None
        self.speed = 0.0
        self.max_speed = 0.0
        self.route: list[tuple[int, int]] = []
        self.index = 0
        self.started: float | None = None
        self.held_since: float | None = None
        self.result: dict | None = None
        self.others: dict[str, tuple[int, int]] = {}
        self.pub = self.create_publisher(Twist, f'/igor/{self.robot}/cmd_vel_nav', 10)
        self.create_subscription(
            Odometry, f'/igor/{self.robot}/odom', self.on_odom, qos_profile_sensor_data
        )
        for r in self.world.robots:
            name = r.id.replace('-', '_')
            if name != self.robot:
                self.create_subscription(
                    Odometry,
                    f'/igor/{name}/odom',
                    lambda m, n=name: self.on_other(n, m),
                    qos_profile_sensor_data,
                )
        self.create_timer(1.0 / RATE_HZ, self.step)

    def now_s(self) -> float:
        return self.get_clock().now().nanoseconds * 1e-9

    def on_odom(self, msg: Odometry) -> None:
        p = msg.pose.pose
        self.pose = Pose(p.position.x, p.position.y, yaw_of(p.orientation))
        t = msg.twist.twist.linear
        self.speed = math.hypot(t.x, t.y)
        if self.started is not None:
            self.max_speed = max(self.max_speed, self.speed)

    def on_other(self, name: str, msg: Odometry) -> None:
        p = msg.pose.pose.position
        self.others[name] = cell_of(p.x, p.y)

    def step(self) -> None:
        if self.pose is None or self.result is not None:
            return
        if len(self.others) < len(self.world.robots) - 1:
            return  # every other robot's cell first: the route goes around them
        now = self.now_s()
        if self.started is None:
            start = cell_of(self.pose.x, self.pose.y)
            avoid = frozenset(self.others.values())
            self.route = path_into_zone(self.world, start, self.zone, avoid)
            self.started = now
            self.get_logger().info(
                f'teleop stand-in: {self.robot} from {start} towards {self.zone} '
                f'({len(self.route)} cells) at {self.gains.v_max} m/s'
            )
        target = cell_center(self.route[self.index])
        last = self.index == len(self.route) - 1
        if not last and math.hypot(target[0] - self.pose.x, target[1] - self.pose.y) < (
            WAYPOINT_REACHED_M
        ):
            self.index += 1
            target = cell_center(self.route[self.index])
        v, w = command(self.pose, target, self.gains)
        twist = Twist()
        twist.linear.x, twist.angular.z = v, w
        self.pub.publish(twist)
        # Held: told to drive forward, but the robot does not move.
        if v > 0.1 and self.speed < 0.05:
            self.held_since = self.held_since if self.held_since is not None else now
        else:
            self.held_since = None
        held = self.held_since is not None and now - self.held_since >= HELD_S
        if held or now - self.started > self.timeout_s:
            self.pub.publish(Twist())
            self.result = {
                'robot': self.robot,
                'zone': self.zone,
                'held': held,
                'x': round(self.pose.x, 4),
                'y': round(self.pose.y, 4),
                'cell': list(cell_of(self.pose.x, self.pose.y)),
                'waypoint': self.index,
                'route_cells': len(self.route),
                'commanded_mps': self.gains.v_max,
                'max_speed_mps': round(self.max_speed, 3),
                'sim_s': round(now - self.started, 1),
            }
            print('TELEOP_RESULT ' + json.dumps(self.result), flush=True)


def main() -> None:
    rclpy.init()
    node = TeleopStandin()
    try:
        while rclpy.ok() and node.result is None:
            rclpy.spin_once(node, timeout_sec=0.1)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        held = node.result is not None and node.result['held']
        node.destroy_node()
        rclpy.try_shutdown()
    sys.exit(0 if held else 1)
