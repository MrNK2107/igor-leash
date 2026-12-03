"""fake_robots: a kinematic stand-in for Gazebo in launch tests (no physics, no rendering).

For every robot of the world file it integrates /igor/robot_<n>/cmd_vel_safe (the monitor's
output, which Gazebo's DiffDrive would receive) as an ideal unicycle and publishes ground-truth
odometry at 50 Hz on /igor/robot_<n>/odom, like Gazebo's OdometryPublisher. A command older
than 0.5 s is treated as zero. Tests can teleport a robot through
/igor/robot_<n>/fake_set_pose (geometry_msgs/Point: x, y, z = yaw), the stand-in for Gazebo's
set_pose service.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import rclpy
from ament_index_python.packages import get_package_share_directory
from geometry_msgs.msg import Point, Twist
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data

from .controller import Pose, integrate

RATE_HZ = 50.0
COMMAND_TIMEOUT_S = 0.5
YAW = {'N': math.pi / 2, 'E': 0.0, 'S': -math.pi / 2, 'W': math.pi}


class FakeRobots(Node):
    def __init__(self) -> None:
        super().__init__('fake_robots')
        map_id = self.declare_parameter('map', 'fulfilment').value
        world_file = self.declare_parameter('world_file', '').value
        if not world_file:
            share = Path(get_package_share_directory('igor_gazebo'))
            world_file = str(share / 'worlds' / f'{map_id}.world.json')
        doc = json.loads(Path(world_file).read_text(encoding='utf-8'))
        self.poses: dict[str, Pose] = {}
        self.cmd: dict[str, tuple[float, float, float]] = {}
        self.odom_pubs = {}
        for r in doc['robots']:
            name = r['id'].replace('-', '_')
            x, y = r['cell']
            self.poses[name] = Pose(x + 0.5, -(y + 0.5), YAW.get(r.get('heading', 'E'), 0.0))
            self.odom_pubs[name] = self.create_publisher(
                Odometry, f'/igor/{name}/odom', qos_profile_sensor_data
            )
            self.create_subscription(
                Twist, f'/igor/{name}/cmd_vel_safe', lambda m, n=name: self.on_cmd(n, m), 10
            )
            self.create_subscription(
                Point, f'/igor/{name}/fake_set_pose', lambda m, n=name: self.on_set_pose(n, m), 10
            )
        self.last = self.now_s()
        self.create_timer(1.0 / RATE_HZ, self.step)
        self.get_logger().info(f'fake_robots: {len(self.poses)} robots from {world_file}')

    def now_s(self) -> float:
        return self.get_clock().now().nanoseconds * 1e-9

    def on_cmd(self, name: str, msg: Twist) -> None:
        v, w = msg.linear.x, msg.angular.z
        if math.isfinite(v) and math.isfinite(w):
            self.cmd[name] = (v, w, self.now_s())

    def on_set_pose(self, name: str, msg: Point) -> None:
        self.poses[name] = Pose(msg.x, msg.y, msg.z)
        self.get_logger().info(f'fake_robots: {name} teleported to ({msg.x:.2f}, {msg.y:.2f})')
        self.publish(name, 0.0, 0.0)

    def step(self) -> None:
        now = self.now_s()
        dt = max(0.0, min(0.1, now - self.last))
        self.last = now
        for name, pose in self.poses.items():
            v, w, stamp = self.cmd.get(name, (0.0, 0.0, -math.inf))
            if now - stamp > COMMAND_TIMEOUT_S:
                v, w = 0.0, 0.0
            self.poses[name] = integrate(pose, v, w, dt)
            self.publish(name, v, w)

    def publish(self, name: str, v: float, w: float) -> None:
        pose = self.poses[name]
        msg = Odometry()
        msg.header.stamp = self.get_clock().now().to_msg()
        msg.header.frame_id = 'map'
        msg.child_frame_id = f'{name}/base_link'
        msg.pose.pose.position.x = pose.x
        msg.pose.pose.position.y = pose.y
        msg.pose.pose.orientation.z = math.sin(pose.yaw / 2)
        msg.pose.pose.orientation.w = math.cos(pose.yaw / 2)
        msg.twist.twist.linear.x = v
        msg.twist.twist.angular.z = w
        self.odom_pubs[name].publish(msg)


def main() -> None:
    rclpy.init()
    node = FakeRobots()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
