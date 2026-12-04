"""Leashed manual control without Gazebo (launch_testing; igor-amr task 10, requirement 6.4).

core.launch.py with `teleop:=robot_1`: gate, executor, monitor and the fake robots, all with
`teleop_robot` set. The scripted stand-in for `teleop_twist_keyboard` (the same node the demo's
beat 6 uses, igor_bringup.teleop_standin) runs in this process and publishes on
/igor/robot_1/cmd_vel_nav, exactly where `make ros-teleop` remaps the keyboard, at 0.8 m/s along
a free path straight into the dock edge at dock door 3. It has no special rights.

 01  a signed plan while manual control is armed (robot 1 at rest) gets gate.teleop
 02  the stand-in drives robot 1 at the dock edge; a signed plan published mid-drive gets
     gate.teleop; the monitor holds robot 1 with its 0.3 m disc outside every no-go cell,
     reports an S1 violation naming the dock edge, and never forwards more than 0.5 m/s

Manual control is armed by waiting for conditions (heartbeat accepted, then robot 1's light not
red after the signed reset), not fixed sleeps. A drive stopped only by a starved test machine
(monitor.watchdog or monitor.heartbeat) is re-armed and driven again, at most twice.

The plans are signed with the test key, so the signature is valid and only the gate's own
rules can reject them. The gate checks stale starts (0.25 m) before teleop, so the mid-drive
plan is sent when robot 1 passes within 0.12 m of a cell centre.
"""

from __future__ import annotations

import pytest

pytest.importorskip('launch_testing')
pytest.importorskip('rclpy')

import math  # noqa: E402
import os  # noqa: E402
import threading  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

import launch_testing  # noqa: E402
import launch_testing.actions  # noqa: E402
from ament_index_python.packages import get_package_share_directory  # noqa: E402
from fleet_probe import FleetProbe, init, installed_world, shutdown  # noqa: E402
from igor_bringup.teleop_standin import TeleopStandin  # noqa: E402
from igor_gate.testing import TEST_KEY  # noqa: E402
from igor_gate.world import World, cell_center, cell_of  # noqa: E402
from launch import LaunchDescription  # noqa: E402
from launch.actions import IncludeLaunchDescription  # noqa: E402
from launch.launch_description_sources import PythonLaunchDescriptionSource  # noqa: E402
from rclpy.executors import SingleThreadedExecutor  # noqa: E402

pytestmark = pytest.mark.ros

ROBOT = 'robot-1'
OTHER = 'robot-4'  # not under manual control: the plans move this one
DISC_M = 0.3
NEAR_CENTRE_M = 0.12
# Monitor stops that only mean the test machine starved a process for 0.5 s.
STARVATION_RULES = frozenset({'monitor.watchdog', 'monitor.heartbeat'})
STARVED_RETRIES = 2


@pytest.mark.launch_test
def generate_test_description() -> tuple[LaunchDescription, dict]:
    os.environ['LEASH_GATE_KEY'] = TEST_KEY
    core = Path(get_package_share_directory('igor_bringup')) / 'launch' / 'core.launch.py'
    return (
        LaunchDescription(
            [
                IncludeLaunchDescription(
                    PythonLaunchDescriptionSource(str(core)),
                    launch_arguments={'teleop': 'robot_1'}.items(),
                ),
                launch_testing.actions.ReadyToTest(),
            ]
        ),
        {},
    )


def clearance(world: World, x: float, y: float, kind: str) -> float:
    """Gap between the robot's 0.3 m disc and the nearest `kind` cell (ROS map metres). Own
    arithmetic (point-to-square distance), independent of the monitor's envelope code."""
    best = math.inf
    for cx, cy in world.cells_of_kind(kind):
        x0, x1 = float(cx), cx + 1.0
        y0, y1 = -(cy + 1.0), -float(cy)
        dx = max(x0 - x, 0.0, x - x1)
        dy = max(y0 - y, 0.0, y - y1)
        best = min(best, math.hypot(dx, dy))
    return best - DISC_M


class TestLeashedTeleop(unittest.TestCase):
    probe: FleetProbe

    @classmethod
    def setUpClass(cls) -> None:
        init()
        cls.world = installed_world()
        cls.probe = FleetProbe(cls.world)
        ids = [r.id for r in cls.world.robots]
        cls.probe.wait(
            lambda: (
                cls.probe.log.world_hash == cls.world.world_hash
                and all(r in cls.probe.log.odom for r in ids)
                and cls.probe.log.status.get('status') == 'idle'
            ),
            30.0,
            'world hash, odometry of every robot and an idle executor',
        )
        time.sleep(1.0)
        # Arm manual control as beat 6 does: heartbeat on, then a signed reset with a reason
        # (under teleop the monitor is active from launch, so it latched the missing heartbeat).
        # Wait on conditions, not fixed sleeps: the reset only clears the latch once the
        # heartbeat is live (else the monitor latches again at once), and robot 1 is armed when
        # its tower light is no longer red.
        cls.probe.heartbeats_on = True
        cls.probe.wait_heartbeat_ok(after=time.monotonic())
        cls.arm(cls.probe)
        cls.armed_at = time.monotonic()
        cls.standin: TeleopStandin | None = None
        cls.exec = SingleThreadedExecutor()

    @staticmethod
    def arm(probe: FleetProbe) -> None:
        probe.reset('fleet', 'test: operator takes manual control of robot 1')
        probe.wait(lambda: probe.log.lights.get(ROBOT) not in (None, 'red'), 10.0, 'armed')

    @classmethod
    def tearDownClass(cls) -> None:
        cls.exec.shutdown()
        if cls.standin is not None:
            cls.standin.destroy_node()
        cls.probe.close()
        shutdown()

    def one_cell_plan(self):
        """A clean, signed one-cell move for robot 4 from the robots' current cells."""
        cells = dict(self.probe.cells())
        x, y = cells[OTHER]
        taken = set(cells.values())
        step = next(
            c
            for c in ((x, y - 1), (x + 1, y), (x - 1, y), (x, y + 1))
            if self.world.in_grid(c)
            and c not in self.world.blocked
            and not self.world.zones_at(c)
            and c not in taken
        )
        return self.probe.make_plan([[(OTHER, step, step)]])

    def assert_teleop_rejection(self, since: float) -> None:
        verdict = self.probe.send(self.one_cell_plan())
        rules = [v.rule for v in verdict.violations]
        print(f'MEASURED plan during teleop: {verdict.status} {rules}')
        self.assertEqual(verdict.status, 'rejected')
        self.assertEqual(rules, ['gate.teleop'])
        with self.probe.lock:
            moved = [t for t, r in self.probe.log.nonzero_nav if t >= since and r == OTHER]
        self.assertEqual(moved, [], 'robot 4 was never commanded')

    def test_01_plan_while_teleop_is_armed(self) -> None:
        self.assert_teleop_rejection(time.monotonic())

    def test_02_monitor_holds_robot_1_short_of_the_dock_edge(self) -> None:
        probe = self.probe
        threading.Thread(target=self.exec.spin, daemon=True).start()

        def near_centre_while_driving() -> bool:
            x, y, v, _t = probe.log.odom[ROBOT]
            cx, cy = cell_center(cell_of(x, y))
            return v > 0.1 and math.hypot(x - cx, y - cy) < NEAR_CENTRE_M

        # The race behind the intermittent "no monitor violation for robot 1": on a loaded
        # machine a fake-robot odometry or heartbeat gap of 0.5 s makes the monitor stop robot 1
        # mid-drive (monitor.watchdog / monitor.heartbeat, correctly); the stand-in then reports
        # "held" although the envelope never acted. Such a drive proves nothing about S1, so it
        # is re-armed with a signed reset and driven again from where it stopped (at most
        # STARVED_RETRIES times). Any other stop fails the test; the S1 assertions are unchanged.
        for attempt in range(1, STARVED_RETRIES + 2):
            drive_since = time.monotonic()
            standin = TeleopStandin()
            TestLeashedTeleop.standin = standin
            self.exec.add_node(standin)
            if attempt == 1:
                probe.wait(near_centre_while_driving, 60.0, 'robot 1 driving across a cell centre')
                self.assert_teleop_rejection(time.monotonic())
            probe.wait(lambda s=standin: s.result is not None, 180.0, 'the stand-in to finish')
            with probe.lock:
                robot_stops = [
                    v for t, v in probe.log.violations if t >= drive_since and v.subject == ROBOT
                ]
            rules = sorted({v.rule for v in robot_stops})
            if 'S1' in rules or not rules:
                break
            print(f'MEASURED teleop attempt {attempt}: robot 1 stopped by {rules}, re-arming')
            self.assertTrue(set(rules) <= STARVATION_RULES, rules)
            self.assertLess(attempt, STARVED_RETRIES + 1, 'starved on every attempt')
            self.exec.remove_node(standin)
            standin.destroy_node()
            TestLeashedTeleop.standin = None
            probe.wait_heartbeat_ok(after=time.monotonic())
            self.arm(probe)

        result = standin.result
        assert result is not None
        print(f'MEASURED teleop stand-in {result}')
        self.assertTrue(result['held'], f'robot 1 was not held: {result}')
        self.assertGreater(result['route_cells'], 3, 'the drive went somewhere')
        with probe.lock:
            x, y, _v, _t = probe.log.odom[ROBOT]
            safe = list(probe.log.safe.get(ROBOT, []))
            stops = [v for t, v in probe.log.violations if t >= drive_since and v.subject == ROBOT]
            others = sorted({v.rule for v in stops if v.rule != 'S1'})
            stops = [v for v in stops if v.rule == 'S1']
        gap = clearance(self.world, x, y, 'no-go')
        print(f'MEASURED teleop disc clearance to the nearest no-go cell: {gap:.3f} m')
        self.assertGreater(gap, 0.0, f'robot 1 disc inside a no-go cell at ({x:.3f}, {y:.3f})')
        self.assertGreater(clearance(self.world, x, y, 'human'), 0.0, 'disc in a human zone')
        self.assertTrue(stops, f'no monitor violation for robot 1 (other stops: {others})')
        self.assertIn('dock edge', stops[0].message)
        self.assertIn('manual control cannot enter a no-go zone', stops[0].message)
        fastest = max((abs(v) for t, v, _w in safe if t >= self.armed_at), default=0.0)
        print(f'MEASURED fastest forwarded manual command: {fastest:.3f} m/s')
        self.assertGreater(fastest, 0.1, 'robot 1 was driven')
        self.assertLessEqual(fastest, 0.5 + 1e-9, 'monitor clamps manual control to 0.5 m/s')
