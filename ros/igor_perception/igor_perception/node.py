"""igor_perception: a person seen by a full robot's camera becomes a temporary human zone
(igor-amr 14.1, design 14 [S-a]).

Subscribes `/igor/robot_<n>/camera/detections` (vision_msgs/Detection2DArray) and
`/igor/robot_<n>/odom` of every full robot. A detection with class id 1 ("person") is turned into
a floor point (zones.py) and merged into the live zones. Publishes the live zones as JSON on the
latched `/igor/dynamic_zones` whenever a detection arrives or a zone expires, and logs the
detection-to-zone latency of each new zone.

The camera frame: the bounding-box camera stamps its detections `robot_<n>/base_link/camera`
(it ignores gz_frame_id, run 42), a frame that is not in the TF tree. The node therefore never
uses the message's frame id: it uses the configured `robot_<n>/camera_optical_link`, reported as
`seenBy` in every zone.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import rclpy
import yaml
from ament_index_python.packages import get_package_share_directory
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from std_msgs.msg import String
from vision_msgs.msg import Detection2DArray

from .zones import PERSON_CLASS, Box, CameraRig, Pose, ZoneTracker, box_floor_point

LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)


def load_rig() -> CameraRig:
    path = Path(get_package_share_directory('igor_description')) / 'config' / 'sensors.yaml'
    cam = yaml.safe_load(path.read_text(encoding='utf-8'))['camera']
    return CameraRig(width=int(cam['width']), height=int(cam['height']), hfov=float(cam['hfov']))


def load_grid(map_id: str) -> tuple[int, int]:
    path = Path(get_package_share_directory('igor_gazebo')) / 'worlds' / f'{map_id}.world.json'
    grid = json.loads(path.read_text(encoding='utf-8'))['grid']
    return int(grid['width']), int(grid['height'])


def yaw_of(q) -> float:  # noqa: ANN001 - geometry_msgs/Quaternion
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


class Perception(Node):
    def __init__(self) -> None:
        super().__init__('igor_perception')
        robots = self.declare_parameter('robots', ['robot_1', 'robot_2'])
        map_id = self.declare_parameter('map', 'fulfilment').get_parameter_value().string_value
        self.rig = load_rig()
        width, height = load_grid(map_id)
        self.tracker = ZoneTracker(width, height)
        self.poses: dict[str, Pose] = {}
        self.pub = self.create_publisher(String, '/igor/dynamic_zones', LATCHED)
        for name in robots.get_parameter_value().string_array_value:
            self.create_subscription(
                Odometry, f'/igor/{name}/odom', lambda m, n=name: self.on_odom(n, m),
                qos_profile_sensor_data,
            )  # fmt: skip
            self.create_subscription(
                Detection2DArray, f'/igor/{name}/camera/detections',
                lambda m, n=name: self.on_detections(n, m), qos_profile_sensor_data,
            )  # fmt: skip
        self.create_timer(0.25, self.on_timer)
        self.last_ids: tuple[str, ...] = ()
        self.publish(self.now_s())
        self.get_logger().info(
            f'igor_perception: grid {width} x {height}, camera {self.rig.width} x '
            f'{self.rig.height}, person class {PERSON_CLASS}'
        )

    def now_s(self) -> float:
        return self.get_clock().now().nanoseconds / 1e9

    def on_odom(self, name: str, m: Odometry) -> None:
        p = m.pose.pose
        self.poses[name] = Pose(p.position.x, p.position.y, yaw_of(p.orientation))

    def on_detections(self, name: str, m: Detection2DArray) -> None:
        pose = self.poses.get(name)
        if pose is None:
            return
        points = []
        for d in m.detections:
            if not any(r.hypothesis.class_id == PERSON_CLASS for r in d.results):
                continue
            b = d.bbox
            hit = box_floor_point(
                self.rig, pose, Box(b.center.position.x, b.center.position.y, b.size_x, b.size_y)
            )
            if hit is not None:
                points.append((hit.x, hit.y))
        if not points:
            return
        now = self.now_s()
        before = {z['id'] for z in self.tracker.zones(now)}
        stamp_ms = m.header.stamp.sec * 1000 + m.header.stamp.nanosec // 1_000_000
        self.tracker.update(
            now, points, stamp_ms or round(now * 1000), f'{name}/camera_optical_link'
        )
        self.publish(now)
        for z in self.tracker.zones(now):
            if z['id'] not in before:
                self.get_logger().info(
                    f'new zone {z["id"]} at ({z["x"]}, {z["y"]}), {len(z["cells"])} cells, '
                    f'detection-to-zone latency {max(0, round(now * 1000) - z["detectedMs"])} ms '
                    f'(sim time)'
                )

    def on_timer(self) -> None:
        now = self.now_s()
        if self.tracker.expire(now):
            self.get_logger().info('a person zone expired')
            self.publish(now)

    def publish(self, now: float) -> None:
        zones = self.tracker.zones(now)
        doc = {'t': round(now * 1000), 'zones': zones}
        self.pub.publish(String(data=json.dumps(doc, separators=(',', ':'))))
        self.last_ids = tuple(z['id'] for z in zones)


def main() -> None:
    rclpy.init()
    node = Perception()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
