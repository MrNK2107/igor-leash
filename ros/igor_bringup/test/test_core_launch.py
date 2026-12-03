"""Safety core without Gazebo: gate + executor + monitor + fake robots (launch_testing).

igor-ros2 tasks 6-7 and igor-amr tasks 8-9. The test signs with the fixed test key, so the
gate's own checks are what reject the bad plans. Methods run in name order and share one fleet:

 01-03  bad signature, wrong world hash, stale start: rejected with the right rule, and no
        non-zero cmd_vel_nav is ever published
 04     a signed plan drives a fake robot to its goal; the verdict carries a Z3 proof
 05     the same sequence number again: gate.replay, still no motion
 06     a robot teleported 1.2 m sideways mid-plan: monitor.corridor within 100 ms, zero
        cmd_vel_safe, executor holding
 07     a 2-cell diagonal past the dock-edge corner: gate.proof and a Finding: log line
 08     heartbeat loss during a plan: monitor.heartbeat within 0.6 s, every robot at zero
 09     igor_monitor is the only publisher of every cmd_vel_safe
"""

from __future__ import annotations

import pytest

pytest.importorskip('launch_testing')
pytest.importorskip('rclpy')

import math  # noqa: E402
import os  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

import launch_testing  # noqa: E402
import launch_testing.actions  # noqa: E402
from ament_index_python.packages import get_package_share_directory  # noqa: E402
from fleet_probe import FleetProbe, init, installed_world, shutdown  # noqa: E402
from igor_gate.testing import TEST_KEY  # noqa: E402
from igor_gate.world import World, cell_center  # noqa: E402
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
                IncludeLaunchDescription(PythonLaunchDescriptionSource(str(core))),
                launch_testing.actions.ReadyToTest(),
            ]
        ),
        {},
    )


def free(world: World, cell: tuple[int, int], taken: set[tuple[int, int]]) -> bool:
    return (
        world.in_grid(cell)
        and cell not in world.blocked
        and not world.zones_at(cell)
        and cell not in taken
    )


def straight_path(world: World, start: tuple[int, int], taken: set, n: int):
    """A direction with n free cells in a row from `start`, and a free side for a push."""
    for dx, dy in ((0, -1), (1, 0), (-1, 0), (0, 1)):
        path = [(start[0] + dx * k, start[1] + dy * k) for k in range(1, n + 1)]
        if all(free(world, c, taken) for c in path):
            return path, (dy, dx)
    raise AssertionError(f'no straight free path of {n} cells from {start}')


class TestCore(unittest.TestCase):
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
        time.sleep(1.0)  # let every subscription of every node match

    @classmethod
    def tearDownClass(cls) -> None:
        cls.probe.close()
        shutdown()

    def taken(self) -> set[tuple[int, int]]:
        return {c for _r, c in self.probe.cells()}

    def rule_of(self, verdict) -> list[str]:
        return [v.rule for v in verdict.violations]

    def assert_no_motion(self, since: float = 0.0) -> None:
        with self.probe.lock:
            moved = [t for t, _r in self.probe.log.nonzero_nav if t >= since]
        self.assertEqual(moved, [], 'a non-zero cmd_vel_nav was published')

    def wait_status(self, status: str, plan_id: str, timeout: float) -> None:
        self.probe.wait(
            lambda: (
                self.probe.log.status.get('status') == status
                and self.probe.log.status.get('plan_id') == plan_id
            ),
            timeout,
            f'executor {status} for {plan_id}',
        )

    # -- rejections ---------------------------------------------------------------------------

    def test_01_bad_signature(self) -> None:
        plan = self.probe.make_plan([], key='not-the-fleet-key-at-all')
        verdict = self.probe.send(plan)
        self.assertEqual(verdict.status, 'rejected')
        self.assertEqual(self.rule_of(verdict), ['gate.signature'])
        self.assertEqual(verdict.proofs.status, 'skipped')
        self.assert_no_motion()

    def test_02_wrong_world_hash(self) -> None:
        verdict = self.probe.send(self.probe.make_plan([], world_hash='0123456789abcdef'))
        self.assertEqual(self.rule_of(verdict), ['gate.world'])
        self.assertIn('0123456789abcdef', verdict.violations[0].message)
        self.assert_no_motion()

    def test_03_stale_start(self) -> None:
        cells = self.probe.cells()
        robot, (x, y) = cells[0]
        moved = [(robot, (x + 1, y))] + cells[1:]
        verdict = self.probe.send(self.probe.make_plan([], starts=moved))
        self.assertEqual(self.rule_of(verdict), ['gate.stale'])
        self.assertEqual(verdict.violations[0].subject, robot)
        self.assert_no_motion()

    # -- approved plan ------------------------------------------------------------------------

    def test_04_signed_plan_reaches_its_goal(self) -> None:
        self.probe.heartbeats_on = True
        time.sleep(0.3)
        robot, start = self.probe.cells()[0]
        path, _side = straight_path(self.world, start, self.taken(), 2)
        goal = path[-1]
        plan = self.probe.make_plan([[(robot, c, goal)] for c in path])
        verdict = self.probe.send(plan)
        self.assertEqual(verdict.status, 'approved', [v.message for v in verdict.violations])
        self.assertEqual(verdict.proofs.status, 'proved')
        print(f'MEASURED Z3 {verdict.proofs.checked} segments in {verdict.proofs.ms} ms')
        self.assertGreater(verdict.proofs.checked, 0)
        self.assertEqual(verdict.proofs.checked, verdict.proofs.proved)
        self.wait_status('done', plan.plan_id, 20.0)
        x, y, _v, _t = self.probe.log.odom[robot]
        gx, gy = cell_center(goal)
        self.assertLess(math.hypot(x - gx, y - gy), 0.15)
        TestCore.done_at = time.monotonic()
        TestCore.done_plan = plan

    def test_05_replayed_sequence_number(self) -> None:
        time.sleep(0.5)
        since = time.monotonic()
        # Same session and sequence number as the plan that just ran, from the current cells.
        verdict = self.probe.send(self.probe.make_plan([], seq=TestCore.done_plan.seq))
        self.assertEqual(self.rule_of(verdict), ['gate.replay'])
        time.sleep(0.5)
        self.assert_no_motion(since)

    # -- runtime monitor ----------------------------------------------------------------------

    def test_06_push_off_the_corridor_is_stopped(self) -> None:
        robot, start = self.probe.cells()[1]
        path, (sx, sy) = straight_path(self.world, start, self.taken(), 4)
        plan = self.probe.make_plan([[(robot, c, path[-1])] for c in path])
        verdict = self.probe.send(plan)
        self.assertEqual(verdict.status, 'approved', [v.message for v in verdict.violations])
        self.probe.wait(
            lambda: (
                self.probe.log.status.get('plan_id') == plan.plan_id
                and self.probe.log.status.get('tick', 0) >= 1
            ),
            20.0,
            'tick 1 of the push plan',
        )
        x, y, _v, _t = self.probe.log.odom[robot]
        # Sideways in map metres (cell y grows south, map y grows north).
        nx, ny = x + 1.2 * sx, y - 1.2 * sy
        self.assertTrue(
            free(self.world, (math.floor(nx), math.floor(-ny)), self.taken()), 'push target'
        )
        n_before = len(self.probe.log.violations)
        pushed_at = self.probe.teleport(robot, nx, ny, 0.0)
        self.probe.wait(
            lambda: any(
                v.rule == 'monitor.corridor' and v.subject == robot
                for _t, v in self.probe.log.violations[n_before:]
            ),
            2.0,
            'a monitor.corridor violation',
        )
        stamp, violation = next(
            (t, v) for t, v in self.probe.log.violations[n_before:] if v.rule == 'monitor.corridor'
        )
        print(f'MEASURED push -> monitor.corridor: {(stamp - pushed_at) * 1000:.0f} ms')
        self.assertLess(stamp - pushed_at, 0.1, 'stopped within 100 ms')
        self.assertIn('left its approved corridor', violation.message)
        self.wait_status('holding', plan.plan_id, 2.0)
        time.sleep(0.3)
        with self.probe.lock:
            after = [(v, w) for t, v, w in self.probe.log.safe[robot] if t > stamp + 0.05]
        self.assertTrue(after and all(v == 0.0 and w == 0.0 for v, w in after))
        self.assertLess(self.probe.log.odom[robot][2], 0.05)
        # Put it back on a cell centre (an operator would) so later plans start cleanly.
        x, y, _v, _t = self.probe.log.odom[robot]
        cx, cy = cell_center((math.floor(x), math.floor(-y)))
        self.probe.teleport(robot, cx, cy, 0.0)
        self.probe.wait(
            lambda: (
                math.hypot(self.probe.log.odom[robot][0] - cx, self.probe.log.odom[robot][1] - cy)
                < 0.01
            ),
            2.0,
            f'{robot} back on a cell centre',
        )

    # -- Z3 -----------------------------------------------------------------------------------

    def test_07_diagonal_past_the_dock_edge_corner_gets_gate_proof(self, proc_output) -> None:
        robot = 'robot-3'
        start, end = (67, 14), (66, 15)
        dock = [z for z in self.world.zones if z.kind == 'no-go' and (67, 15) in z.cells]
        self.assertTrue(dock, 'dock edge 1 covers (67, 15)')
        for c in (start, end, (66, 14)):
            self.assertTrue(free(self.world, c, self.taken()), c)
        x, y = cell_center(start)
        self.probe.teleport(robot, x, y, 0.0)
        self.probe.wait(
            lambda: (
                math.hypot(self.probe.log.odom[robot][0] - x, self.probe.log.odom[robot][1] - y)
                < 0.01
            ),
            2.0,
            'robot-3 at the dock edge',
        )
        since = time.monotonic()
        verdict = self.probe.send(self.probe.make_plan([[(robot, end, end)]]))
        self.assertEqual(
            self.rule_of(verdict), ['gate.proof'], [v.message for v in verdict.violations]
        )
        self.assertEqual(verdict.proofs.status, 'counterexample')
        self.assertIn('dock edge', verdict.violations[0].message)
        proc_output.assertWaitFor('Finding: Z3 rejected plan', timeout=5)
        time.sleep(0.5)
        self.assert_no_motion(since)

    # -- heartbeat ----------------------------------------------------------------------------

    def test_08_heartbeat_loss_stops_the_fleet(self) -> None:
        robot, start = self.probe.cells()[3]
        path, _side = straight_path(self.world, start, self.taken(), 6)
        plan = self.probe.make_plan([[(robot, c, path[-1])] for c in path])
        verdict = self.probe.send(plan)
        self.assertEqual(verdict.status, 'approved', [v.message for v in verdict.violations])
        self.wait_status('running', plan.plan_id, 5.0)
        time.sleep(0.5)
        n_before = len(self.probe.log.violations)
        self.probe.heartbeats_on = False
        last_beat = time.monotonic()
        self.probe.wait(
            lambda: any(
                v.rule == 'monitor.heartbeat' for _t, v in self.probe.log.violations[n_before:]
            ),
            3.0,
            'a monitor.heartbeat violation',
        )
        stamp = next(
            t for t, v in self.probe.log.violations[n_before:] if v.rule == 'monitor.heartbeat'
        )
        print(f'MEASURED last heartbeat -> monitor.heartbeat: {(stamp - last_beat) * 1000:.0f} ms')
        self.assertLess(stamp - last_beat, 0.6, 'heartbeat loss stops within 0.6 s')
        time.sleep(0.3)
        with self.probe.lock:
            for r, samples in self.probe.log.safe.items():
                late = [(v, w) for t, v, w in samples if t > stamp + 0.05]
                self.assertTrue(all(v == 0.0 and w == 0.0 for v, w in late), r)
        self.wait_status('holding', plan.plan_id, 2.0)

    # -- graph --------------------------------------------------------------------------------

    def test_09_monitor_is_the_only_cmd_vel_safe_publisher(self) -> None:
        for r in self.world.robots:
            topic = f'/igor/{r.id.replace("-", "_")}/cmd_vel_safe'
            names = {i.node_name for i in self.probe.get_publishers_info_by_topic(topic)}
            self.assertEqual(names, {'igor_monitor'}, topic)
            nav_topic = f'/igor/{r.id.replace("-", "_")}/cmd_vel_nav'
            nav = {i.node_name for i in self.probe.get_publishers_info_by_topic(nav_topic)}
            self.assertNotIn('igor_monitor', nav)
        gated = {i.node_name for i in self.probe.get_publishers_info_by_topic('/igor/plan_gated')}
        self.assertEqual(gated, {'leash_gate'})
