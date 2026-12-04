"""Headless Gazebo smoke test (igor-ros2 task 9, igor-amr task 19). Marked `gazebo` and left out of
`colcon test` by conftest.py; `make ros-smoke` runs it alone with `launch_test` (IGOR_SMOKE=1).

It starts `sim.launch.py gui:=false` on fulfilment/night-pick with the fixed test key (so the
test signs plans itself; Leash's own approval is the bridge's job and is covered by ros:demo),
then, in order on one fleet:

 01  six URDF robots spawned at their start cells, robot 1's scan has finite ranges, every
     battery publishes
 02  a signed night-pick route plan (robot 3 to the packing station, Leash's own path): every
     robot's odometry ends in its goal cell within ticks x 2 s of simulation time
 03  frame check: robot 4 drives one cell north and lands in World cell (x, y - 1), with map y
     growing by 1 m (ENU north)
 04  pallet drop: a box spawned in robot 1's path while it drives south makes its collision
     monitor report slowdown, then stop; the tower light turns red (and the light driver paints
     it); the box is removed and the plan completes
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

pytest.importorskip('launch_testing')
pytest.importorskip('rclpy')
sys.path.insert(0, str(Path(__file__).resolve().parent))

import math  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402

import launch_testing  # noqa: E402
import launch_testing.actions  # noqa: E402
from ament_index_python.packages import get_package_share_directory  # noqa: E402
from fleet_probe import FleetProbe, init, installed_world, shutdown  # noqa: E402
from igor_gate.testing import TEST_KEY  # noqa: E402
from igor_gate.world import cell_center  # noqa: E402
from launch import LaunchDescription  # noqa: E402
from launch.actions import IncludeLaunchDescription  # noqa: E402
from launch.launch_description_sources import PythonLaunchDescriptionSource  # noqa: E402
from nav2_msgs.msg import CollisionMonitorState  # noqa: E402
from rclpy.qos import qos_profile_sensor_data  # noqa: E402
from sensor_msgs.msg import BatteryState, LaserScan  # noqa: E402

from igor_bringup import gz_tools  # noqa: E402
from igor_interfaces.msg import LightState  # noqa: E402

pytestmark = pytest.mark.gazebo

MAP = 'fulfilment'
TICK_BUDGET_S = 2.0  # simulation seconds per tick (igor-ros2 requirement 9.4)
GOAL_TOLERANCE_M = 0.15
PALLET = 'smoke_pallet'

# Robot 3 to the packing station: Leash's approved path for the night-pick phrase
# "Send robot 3 to the packing station, avoid the conveyor heads" (pinned in scripts.test.ts).
ROUTE = [(52, 8), (51, 8), (50, 8), (49, 8), (48, 8), (48, 7)]


@pytest.mark.launch_test
def generate_test_description() -> tuple[LaunchDescription, dict]:
    os.environ['LEASH_GATE_KEY'] = TEST_KEY
    sim = Path(get_package_share_directory('igor_bringup')) / 'launch' / 'sim.launch.py'
    return (
        LaunchDescription(
            [
                IncludeLaunchDescription(
                    PythonLaunchDescriptionSource(str(sim)),
                    launch_arguments={
                        'gui': 'false',
                        'render': os.environ.get('IGOR_RENDER', 'software'),
                        'rosbridge_port': '9092',
                    }.items(),
                ),
                launch_testing.actions.ReadyToTest(),
            ]
        ),
        {},
    )


class SmokeProbe(FleetProbe):
    def __init__(self, world) -> None:  # noqa: ANN001 - igor_gate.world.World
        super().__init__(world, sim_time=True)
        self.scan: LaserScan | None = None
        self.battery: dict[str, float] = {}
        self.light: dict[str, list[str]] = {}
        self.field: list[tuple[int, str]] = []
        self.create_subscription(
            LaserScan, '/igor/robot_1/scan', self._scan, qos_profile_sensor_data
        )
        self.create_subscription(
            CollisionMonitorState, '/igor/robot_1/collision_monitor_state', self._field, 10
        )
        for r in world.robots:
            name = r.id.replace('-', '_')
            self.create_subscription(
                BatteryState,
                f'/igor/{name}/battery',
                lambda m, rid=r.id: self._battery(rid, m),
                qos_profile_sensor_data,
            )
            self.create_subscription(
                LightState, f'/igor/{name}/light', lambda m, rid=r.id: self._light(rid, m), 10
            )

    def _scan(self, m: LaserScan) -> None:
        with self.lock:
            self.scan = m

    def _battery(self, robot: str, m: BatteryState) -> None:
        with self.lock:
            self.battery[robot] = m.percentage

    def _light(self, robot: str, m: LightState) -> None:
        with self.lock:
            self.light.setdefault(robot, []).append(m.state)

    def _field(self, m: CollisionMonitorState) -> None:
        names = {CollisionMonitorState.SLOWDOWN: 'slowdown', CollisionMonitorState.STOP: 'stop'}
        with self.lock:
            self.field.append((self.now_ms(), names.get(m.action_type, 'none')))


class TestGazeboSmoke(unittest.TestCase):
    probe: SmokeProbe

    @classmethod
    def setUpClass(cls) -> None:
        init()
        cls.world = installed_world(MAP)
        cls.probe = SmokeProbe(cls.world)
        ids = [r.id for r in cls.world.robots]
        cls.probe.wait(
            lambda: (
                cls.probe.log.world_hash == cls.world.world_hash
                and all(r in cls.probe.log.odom for r in ids)
                and cls.probe.log.status.get('status') == 'idle'
            ),
            240.0,
            'Gazebo, six spawned robots, the gate world hash and an idle executor',
        )
        cls.probe.heartbeats_on = True
        time.sleep(3.0)  # every subscription matched, collision monitors active

    @classmethod
    def tearDownClass(cls) -> None:
        gz_tools.call(MAP, 'remove', gz_tools.remove_request(PALLET))
        cls.probe.heartbeats_on = False
        cls.probe.close()
        shutdown()

    # -- helpers ------------------------------------------------------------------------------

    def pose(self, robot: str) -> tuple[float, float, float]:
        with self.probe.lock:
            x, y, v, _t = self.probe.log.odom[robot]
        return x, y, v

    def cell_of(self, robot: str) -> tuple[int, int]:
        x, y, _v = self.pose(robot)
        return (math.floor(x), math.floor(-y))

    def off_centre(self, robot: str, cell: tuple[int, int]) -> float:
        x, y, _v = self.pose(robot)
        cx, cy = cell_center(cell)
        return math.hypot(x - cx, y - cy)

    def run_plan(self, ticks: list, label: str) -> tuple[str, float]:
        """Sign and send a plan; wait until done; return (plan id, simulation seconds taken)."""
        verdict = self.probe.send(self.probe.make_plan(ticks))
        rules = [v.rule for v in verdict.violations]
        self.assertEqual(verdict.status, 'approved', f'{label}: gate said {rules}')
        self.assertEqual(verdict.proofs.status, 'proved')
        start_ms = self.probe.now_ms()
        budget_s = len(ticks) * TICK_BUDGET_S
        self.probe.wait(
            lambda: (
                self.probe.log.status.get('plan_id') == verdict.plan_id
                and self.probe.log.status.get('status') in ('done', 'holding')
            ),
            budget_s * 6 + 30,  # wall-clock guard; the real budget is checked on sim time below
            f'{label} to finish',
        )
        took_s = (self.probe.now_ms() - start_ms) / 1000
        self.assertEqual(self.probe.log.status.get('status'), 'done', f'{label} did not finish')
        print(f'smoke: {label}: {len(ticks)} ticks in {took_s:.1f} s sim (budget {budget_s} s)')
        return verdict.plan_id, took_s

    # -- cases --------------------------------------------------------------------------------

    def test_01_spawned_and_sensing(self) -> None:
        for r in self.world.robots:
            self.assertLess(self.off_centre(r.id, r.cell), 0.05, f'{r.id} not at its start')
        self.probe.wait(lambda: self.probe.scan is not None, 30.0, 'a scan from robot 1')
        ranges = list(self.probe.scan.ranges)
        finite = [r for r in ranges if math.isfinite(r)]
        self.assertGreater(len(finite), 0, 'robot 1 scan is all inf')
        self.probe.wait(
            lambda: all(r.id in self.probe.battery for r in self.world.robots),
            30.0,
            'a battery reading from every robot',
        )
        for r in self.world.robots:
            self.assertTrue(0.0 <= self.probe.battery[r.id] <= 1.0, f'{r.id} battery scale')
        print(
            f'smoke: 6 robots at their start cells; robot 1 scan {len(finite)}/{len(ranges)} '
            f'finite, min {min(finite):.2f} m; batteries '
            + ', '.join(f'{k} {v:.2f}' for k, v in sorted(self.probe.battery.items()))
        )

    def test_02_route_plan_reaches_goals(self) -> None:
        goals = {r.id: r.cell for r in self.world.robots}
        goals['robot-3'] = ROUTE[-1]
        ticks = [[('robot-3', c, ROUTE[-1] if k == len(ROUTE) - 1 else None)] for k, c in
                 enumerate(ROUTE)]  # fmt: skip
        _id, took = self.run_plan(ticks, 'route robot 3 -> packing station')
        self.assertLessEqual(took, len(ticks) * TICK_BUDGET_S)
        for robot, cell in goals.items():
            self.assertEqual(self.cell_of(robot), cell, f'{robot} not in its goal cell')
            self.assertLess(self.off_centre(robot, cell), GOAL_TOLERANCE_M, robot)

    def test_03_one_cell_north_lands_in_the_world_cell(self) -> None:
        start = self.cell_of('robot-4')
        _x0, y0, _v = self.pose('robot-4')
        north = (start[0], start[1] - 1)  # World +Z is south: north is y - 1
        self.run_plan([[('robot-4', north, north)]], 'robot 4 one cell north')
        _x1, y1, _v = self.pose('robot-4')
        self.assertEqual(self.cell_of('robot-4'), north)
        self.assertAlmostEqual(y1 - y0, 1.0, delta=GOAL_TOLERANCE_M)  # ENU: north is +y
        print(f'smoke: robot 4 {start} -> {north}, map y {y0:.3f} -> {y1:.3f}')

    def test_04_pallet_drop_slows_then_stops_robot_1(self, proc_output) -> None:  # noqa: ANN001
        start = self.cell_of('robot-1')
        path = [(start[0], start[1] + k) for k in range(1, 7)]  # south
        for c in path:
            self.assertTrue(
                self.world.in_grid(c)
                and c not in self.world.blocked
                and not self.world.zones_at(c, 'no-go')
                and not self.world.zones_at(c, 'human'),
                f'{c} is not a free cell',
            )
        plan = self.probe.make_plan([[('robot-1', c)] for c in path])
        verdict = self.probe.send(plan)
        self.assertEqual(verdict.status, 'approved', [v.rule for v in verdict.violations])
        # Once robot 1 drives, drop a pallet in its path 2.5 m ahead (at 1.0 m the box would
        # already be inside the protective field and only STOP would be seen).
        self.probe.wait(
            lambda: self.probe.log.odom['robot-1'][2] > 0.3, 60.0, 'robot 1 driving south'
        )
        x, y, _v = self.pose('robot-1')
        bx, by = start[0] + 0.5, y - 2.5
        self.assertTrue(gz_tools.call(MAP, 'create', gz_tools.spawn_box_request(PALLET, bx, by)))
        dropped_ms = self.probe.now_ms()
        self.probe.wait(
            lambda: any(a == 'stop' for _t, a in self.probe.field), 60.0, 'a field stop'
        )
        self.probe.wait(lambda: self.pose('robot-1')[2] < 0.05, 20.0, 'robot 1 at rest')
        with self.probe.lock:
            actions = [a for t, a in self.probe.field if t >= dropped_ms]
        first_slow = actions.index('slowdown') if 'slowdown' in actions else -1
        first_stop = actions.index('stop')
        self.assertGreaterEqual(first_slow, 0, f'no slowdown before the stop: {actions}')
        self.assertLess(first_slow, first_stop)
        time.sleep(1.5)  # the light is published at 2 Hz
        with self.probe.lock:
            self.assertEqual(self.probe.light.get('robot-1', ['?'])[-1], 'red')
        proc_output.assertWaitFor('light robot_1 red via', timeout=30)
        x, y, _v = self.pose('robot-1')
        gap = (y - by) - 0.4  # base_link to the box's near face
        self.assertEqual(self.probe.log.status.get('status'), 'running')
        print(f'smoke: pallet at {by:.2f}; robot 1 stopped at {y:.2f}, {gap:.2f} m from the box')
        self.assertTrue(gz_tools.call(MAP, 'remove', gz_tools.remove_request(PALLET)))
        self.probe.wait(
            lambda: (
                self.probe.log.status.get('plan_id') == plan.plan_id
                and self.probe.log.status.get('status') == 'done'
            ),
            120.0,
            'robot 1 to finish after the pallet was removed',
        )
        self.assertEqual(self.cell_of('robot-1'), path[-1])
        self.assertLess(self.off_centre('robot-1', path[-1]), GOAL_TOLERANCE_M)
