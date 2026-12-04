"""Collision monitor in the velocity chain (launch_testing, no Gazebo; igor-amr task 15).

collision.launch.py starts one nav2_collision_monitor per full robot from the generated
robots.yaml (robots 1-2) and its lifecycle manager, with use_sim_time:=false. This test stands in
for igor_monitor on /igor/robot_1/cmd_vel_safe and for the lidar on /igor/robot_1/scan (a
LaserScan in robot_1/lidar_link, which sits 0.28 m ahead of base_link as in the URDF), and reads
/igor/robot_1/cmd_vel:

 01  zero cmd_vel_safe with a clear scan -> zero (or no) cmd_vel: the monitor never adds motion
 02  0.8 m/s with a scan point inside the warning field -> 0.8 x 0.4 (+-0.02)
 03  a point inside the protective field -> zero
 04  no scan for 0.6 s -> zero (a dead lidar is a stop, never a pass)
 05  the slow and stop distances at 0.8 m/s, measured by sweeping the point (printed, logged)
 06  only the collision monitor publishes /igor/robot_1/cmd_vel; /igor/robot_3/cmd_vel has none
"""

from __future__ import annotations

import pytest

pytest.importorskip('launch_testing')
pytest.importorskip('rclpy')

import math  # noqa: E402
import threading  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

import launch_testing  # noqa: E402
import launch_testing.actions  # noqa: E402
import rclpy  # noqa: E402
from ament_index_python.packages import get_package_share_directory  # noqa: E402
from geometry_msgs.msg import Twist  # noqa: E402
from launch import LaunchDescription  # noqa: E402
from launch.actions import IncludeLaunchDescription  # noqa: E402
from launch.launch_description_sources import PythonLaunchDescriptionSource  # noqa: E402
from launch_ros.actions import Node  # noqa: E402
from rclpy.executors import SingleThreadedExecutor  # noqa: E402
from rclpy.node import Node as RclNode  # noqa: E402
from sensor_msgs.msg import LaserScan  # noqa: E402

pytestmark = pytest.mark.ros

LIDAR_X = 0.28  # lidar_link ahead of base_link (URDF / safetyFields LIDAR.mount)
SAMPLES = 270
FOV = 4.712389
INPUT_V = 0.8
SLOW_V = INPUT_V * 0.4


@pytest.mark.launch_test
def generate_test_description() -> tuple[LaunchDescription, dict]:
    launch_dir = Path(get_package_share_directory('igor_bringup')) / 'launch'
    tf = 'static_transform_publisher'
    return (
        LaunchDescription(
            [
                IncludeLaunchDescription(
                    PythonLaunchDescriptionSource(str(launch_dir / 'collision.launch.py')),
                    launch_arguments={'use_sim_time': 'false'}.items(),
                ),
                Node(
                    package='tf2_ros',
                    executable=tf,
                    name='odom_to_base',
                    arguments=[
                        '--frame-id',
                        'robot_1/odom',
                        '--child-frame-id',
                        'robot_1/base_link',
                    ],
                ),
                Node(
                    package='tf2_ros',
                    executable=tf,
                    name='base_to_lidar',
                    arguments=[
                        '--x',
                        str(LIDAR_X),
                        '--z',
                        '0.30',
                        '--frame-id',
                        'robot_1/base_link',
                        '--child-frame-id',
                        'robot_1/lidar_link',
                    ],  # fmt: skip
                ),
                launch_testing.actions.ReadyToTest(),
            ]
        ),
        {},
    )


class Probe(RclNode):
    """Stands in for igor_monitor (cmd_vel_safe) and the lidar (scan); records cmd_vel."""

    def __init__(self) -> None:
        super().__init__('collision_probe')
        self.lock = threading.Lock()
        self.out: list[tuple[float, float, float]] = []  # (t, v, w)
        self.cmd = (0.0, 0.0)
        self.point: float | None = None  # base_link x of the obstacle, or None for a clear scan
        self.scanning = True
        self.safe_pub = self.create_publisher(Twist, '/igor/robot_1/cmd_vel_safe', 10)
        self.scan_pub = self.create_publisher(LaserScan, '/igor/robot_1/scan', 10)
        self.create_subscription(Twist, '/igor/robot_1/cmd_vel', self._out, 50)
        self.create_timer(0.05, self._tick_cmd)
        self.create_timer(0.1, self._tick_scan)
        self._exec = SingleThreadedExecutor()
        self._exec.add_node(self)
        self._spin = threading.Thread(target=self._exec.spin, daemon=True)
        self._spin.start()

    def close(self) -> None:
        self._exec.shutdown()
        self.destroy_node()

    def _out(self, m: Twist) -> None:
        with self.lock:
            self.out.append((time.monotonic(), m.linear.x, m.angular.z))

    def _tick_cmd(self) -> None:
        msg = Twist()
        msg.linear.x, msg.angular.z = self.cmd
        self.safe_pub.publish(msg)

    def _tick_scan(self) -> None:
        if not self.scanning:
            return
        scan = LaserScan()
        scan.header.frame_id = 'robot_1/lidar_link'
        scan.header.stamp = self.get_clock().now().to_msg()
        scan.angle_min, scan.angle_max = -FOV / 2, FOV / 2
        scan.angle_increment = FOV / (SAMPLES - 1)
        scan.scan_time, scan.time_increment = 0.1, 0.0
        scan.range_min, scan.range_max = 0.1, 12.0
        ranges = [math.inf] * SAMPLES
        if self.point is not None:
            # Five beams around straight ahead: a 0.1 m wide box face at the given distance.
            for i in range(SAMPLES // 2 - 2, SAMPLES // 2 + 3):
                angle = scan.angle_min + i * scan.angle_increment
                ranges[i] = (self.point - LIDAR_X) / math.cos(angle)
        scan.ranges = ranges
        self.scan_pub.publish(scan)

    def since(self, t0: float) -> list[tuple[float, float, float]]:
        with self.lock:
            return [s for s in self.out if s[0] >= t0]

    def settle(self, seconds: float) -> list[tuple[float, float, float]]:
        """Wait, then return the outputs of the last half of the wait."""
        t0 = time.monotonic()
        time.sleep(seconds)
        return [s for s in self.since(t0 + seconds / 2)]


class TestCollisionMonitor(unittest.TestCase):
    probe: Probe

    @classmethod
    def setUpClass(cls) -> None:
        if not rclpy.ok():
            rclpy.init()
        cls.probe = Probe()
        # The lifecycle manager activates the monitors; with a clear scan and a small forward
        # command, the output appears once the robot_1 monitor is active.
        cls.probe.cmd = (0.1, 0.0)
        end = time.monotonic() + 30.0
        while time.monotonic() < end and not cls.probe.since(0.0):
            time.sleep(0.1)
        assert cls.probe.since(0.0), 'robot_1 collision monitor never published cmd_vel'
        cls.probe.cmd = (0.0, 0.0)
        time.sleep(0.5)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.probe.close()
        rclpy.try_shutdown()

    def setUp(self) -> None:
        self.probe.scanning = True
        self.probe.point = None

    def test_01_zero_in_clear_scan_gives_zero_out(self) -> None:
        self.probe.cmd = (0.0, 0.0)
        out = self.probe.settle(2.0)
        print(f'MEASURED zero input, clear scan: {len(out)} cmd_vel messages, all zero')
        self.assertTrue(all(v == 0.0 and w == 0.0 for _t, v, w in out), out[-3:])

    def test_02_warning_field_slows_to_ratio(self) -> None:
        self.probe.cmd = (INPUT_V, 0.0)
        self.assertAlmostEqual(self.probe.settle(1.0)[-1][1], INPUT_V, delta=0.02)
        self.probe.point = 1.5  # beyond the 0.934 m protective, inside the 2.034 m warning field
        out = self.probe.settle(1.5)
        self.assertTrue(out, 'no output while slowed')
        for _t, v, _w in out:
            self.assertAlmostEqual(v, SLOW_V, delta=0.02)
        print(f'MEASURED warning field at 1.5 m: {out[-1][1]:.3f} m/s from {INPUT_V} m/s')

    def test_03_protective_field_stops(self) -> None:
        self.probe.cmd = (INPUT_V, 0.0)
        self.probe.point = 0.7
        out = self.probe.settle(1.5)
        # nav2 publishes zero only for stop_pub_timeout (1.0 s) and then nothing, so the second
        # half of the window may be empty (seen flaky in run 48); either way nothing moves.
        self.assertTrue(all(v == 0.0 and w == 0.0 for _t, v, w in out), out[-3:])
        self.assertTrue(
            all(v == 0.0 and w == 0.0 for _t, v, w in self.probe.since(time.monotonic() - 0.6)),
            'non-zero output in the protective field',
        )

    def test_04_no_scan_stops(self) -> None:
        self.probe.cmd = (INPUT_V, 0.0)
        self.assertAlmostEqual(self.probe.settle(1.0)[-1][1], INPUT_V, delta=0.02)
        self.probe.scanning = False
        t0 = time.monotonic()
        # source_timeout is 0.5 s; then nav2 publishes zero for stop_pub_timeout (1.0 s) and then
        # nothing, so a fixed late window can be empty or straddle the switch under load (flaky in
        # runs 52-59). Instead: a zero must come within 1.5 s and nothing non-zero may follow it.
        time.sleep(1.8)
        after = self.probe.since(t0)
        first_zero = next((t for t, v, _w in after if v == 0.0), None)
        self.assertIsNotNone(first_zero, f'no zero output after the scan stopped: {after[-3:]}')
        assert first_zero is not None
        self.assertLess(first_zero - t0, 1.5, 'scan loss took too long to stop the robot')
        moving = [s for s in after if s[0] >= first_zero and s[1] != 0.0]
        self.assertFalse(moving, f'non-zero output after the stop: {moving[:3]}')
        print(f'MEASURED scan loss -> zero: {(first_zero - t0) * 1000:.0f} ms')

    def test_05_measured_slow_and_stop_distances(self) -> None:
        self.probe.cmd = (INPUT_V, 0.0)

        def speed_at(x: float) -> float:
            self.probe.point = x
            out = self.probe.settle(0.4)
            return out[-1][1] if out else math.nan

        def boundary(far: float, near: float, below: float) -> float:
            """First x (5 cm steps from far to near) where the output drops below `below`."""
            x = far
            while x >= near - 1e-9:
                if speed_at(round(x, 3)) < below:
                    return round(x, 3)
                x -= 0.05
            self.fail(f'no drop below {below} between {far} and {near}')

        coarse_slow = boundary(2.3, 1.0, INPUT_V - 0.05)
        fine = coarse_slow
        for x in [round(coarse_slow + 0.05 - k * 0.01, 3) for k in range(6)]:
            if speed_at(x) < INPUT_V - 0.05:
                fine = x
                break
        coarse_stop = boundary(1.2, 0.5, 0.05)
        fine_stop = coarse_stop
        for x in [round(coarse_stop + 0.05 - k * 0.01, 3) for k in range(6)]:
            if speed_at(x) < 0.05:
                fine_stop = x
                break
        print(
            f'MEASURED at {INPUT_V} m/s: slowdown starts at {fine:.2f} m ahead of base_link '
            f'(warning field edge 2.034 m), stop at {fine_stop:.2f} m (protective edge 0.934 m)'
        )
        self.assertAlmostEqual(fine, 2.034, delta=0.03)
        self.assertAlmostEqual(fine_stop, 0.934, delta=0.03)

    def test_06_publishers(self) -> None:
        pubs = self.probe.get_publishers_info_by_topic('/igor/robot_1/cmd_vel')
        self.assertEqual([p.node_name for p in pubs], ['collision_monitor'])
        self.assertEqual(pubs[0].node_namespace, '/igor/robot_1')
        self.assertEqual(self.probe.get_publishers_info_by_topic('/igor/robot_3/cmd_vel'), [])
        robot2 = self.probe.get_publishers_info_by_topic('/igor/robot_2/cmd_vel')
        self.assertEqual([(p.node_namespace, p.node_name) for p in robot2],
                         [('/igor/robot_2', 'collision_monitor')])  # fmt: skip
