"""E-stop with the gate down (launch_testing; igor-amr task 9).

Only the executor, the monitor and the fake robots run: no leash_gate, so nothing can
republish /igor/estop. A raw cmd_vel_nav moves every robot inside its own cell (allowed while no
plan runs and the robot stays within its corridor); an e-stop request must bring every
cmd_vel_safe to zero within 100 ms and keep it there.
"""

from __future__ import annotations

import pytest

pytest.importorskip('launch_testing')
pytest.importorskip('rclpy')

import os  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

import launch_testing  # noqa: E402
import launch_testing.actions  # noqa: E402
from ament_index_python.packages import get_package_share_directory  # noqa: E402
from fleet_probe import FleetProbe, init, installed_world, shutdown  # noqa: E402
from geometry_msgs.msg import Twist  # noqa: E402
from igor_gate.testing import TEST_KEY  # noqa: E402
from launch import LaunchDescription  # noqa: E402
from launch.actions import IncludeLaunchDescription  # noqa: E402
from launch.launch_description_sources import PythonLaunchDescriptionSource  # noqa: E402

pytestmark = pytest.mark.ros


@pytest.mark.launch_test
def generate_test_description() -> tuple[LaunchDescription, dict]:
    os.environ['LEASH_GATE_KEY'] = TEST_KEY
    core = Path(get_package_share_directory('igor_bringup')) / 'launch' / 'core.launch.py'
    return (
        LaunchDescription(
            [
                IncludeLaunchDescription(
                    PythonLaunchDescriptionSource(str(core)),
                    launch_arguments={'gate': 'false'}.items(),
                ),
                launch_testing.actions.ReadyToTest(),
            ]
        ),
        {},
    )


class TestEStopWithoutGate(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        init()
        cls.world = installed_world()
        cls.probe = FleetProbe(cls.world)
        ids = [r.id for r in cls.world.robots]
        cls.probe.wait(
            lambda: all(r in cls.probe.log.odom for r in ids), 30.0, 'odometry of every robot'
        )
        time.sleep(1.0)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.probe.close()
        shutdown()

    def test_estop_stops_every_robot_within_100_ms(self) -> None:
        probe = self.probe
        names = {i.node_name for i in probe.get_publishers_info_by_topic('/igor/estop')}
        self.assertEqual(names, set(), 'no gate: nobody publishes /igor/estop')
        # Every robot turns in place slowly: moving, and inside its own cell.
        spin = Twist()
        spin.angular.z = 0.5
        end = time.monotonic() + 1.0
        while time.monotonic() < end:
            for pub in probe.nav_pubs.values():
                pub.publish(spin)
            time.sleep(0.05)
        with probe.lock:
            moving = {r for r, s in probe.log.safe.items() if s and s[-1][2] != 0.0}
        self.assertEqual(moving, {r.id for r in self.world.robots}, 'monitor forwarded the turns')

        engaged = probe.estop('test: hand on the button')
        end = time.monotonic() + 1.0
        while time.monotonic() < end:  # the operator keeps pushing the stick
            for pub in probe.nav_pubs.values():
                pub.publish(spin)
            time.sleep(0.05)
        with probe.lock:
            for robot, samples in probe.log.safe.items():
                first_zero = next(
                    (t for t, v, w in samples if t >= engaged and v == 0.0 and w == 0.0), None
                )
                self.assertIsNotNone(first_zero, robot)
                print(f'MEASURED e-stop -> zero {robot}: {(first_zero - engaged) * 1000:.0f} ms')
                self.assertLess(first_zero - engaged, 0.1, f'{robot} stopped within 100 ms')
                late = [(v, w) for t, v, w in samples if t > first_zero]
                self.assertTrue(all(v == 0.0 and w == 0.0 for v, w in late), robot)
            stops = [v for _t, v in probe.log.violations if v.rule == 'monitor.estop']
        self.assertEqual({v.subject for v in stops}, {r.id for r in self.world.robots})
