"""Lifecycle-managed safety nodes (launch_testing; igor-amr task 11, requirement 8).

core.launch.py: leash_gate, igor_executor and igor_monitor as rclpy lifecycle nodes, brought up
by one nav2_lifecycle_manager (monitor -> gate -> executor; collision monitors need lidar, so
they are in test_amr_launch.py and sim.launch.py), plus the fake robots. A second gate,
`leash_gate_no_z3`, runs with PYTHONNOUSERSITE=1: on this machine z3-solver lives in the user
site of the system python3 (`make ros-deps`), so that process cannot import z3, the same as a
PYTHONPATH without the venv. Nobody manages it; the test asks it to configure.

 01  all three nodes report `active` through their get_state service
 02  setting a safety parameter (`corridor_tolerance` 5.0 on igor_monitor) is refused, and the
     value stays 0.35
 03  with the gate deactivated, a validly signed plan produces no /igor/plan_gated, no verdict
     and no motion; reactivated, the same kind of plan is gated again and runs to done (sent
     only once the gate answers heartbeats again; see the comment in the test)
 04  the gate without z3 fails `configure` with "z3-solver is not installed"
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
from fleet_probe import LATCHED, FleetProbe, init, installed_world, plan_msg, shutdown  # noqa: E402
from igor_gate.testing import TEST_KEY  # noqa: E402
from igor_gate.world import cell_center, cell_of  # noqa: E402
from launch import LaunchDescription  # noqa: E402
from launch.actions import IncludeLaunchDescription  # noqa: E402
from launch.launch_description_sources import PythonLaunchDescriptionSource  # noqa: E402
from launch_ros.actions import Node as NodeAction  # noqa: E402
from lifecycle_msgs.msg import Transition  # noqa: E402
from lifecycle_msgs.srv import ChangeState, GetState  # noqa: E402
from rcl_interfaces.msg import Parameter as ParameterMsg  # noqa: E402
from rcl_interfaces.msg import ParameterType, ParameterValue  # noqa: E402
from rcl_interfaces.srv import GetParameters, SetParameters  # noqa: E402

from igor_interfaces.msg import Plan  # noqa: E402

pytestmark = pytest.mark.ros

NODES = ('igor_monitor', 'leash_gate', 'igor_executor')
# Monitor stops that mean the test machine starved a process for 0.5 s (no odometry from the
# fake robots, no heartbeat), not a lifecycle failure. A plan held by one of these alone is sent
# again (a new signed plan), at most this often.
STARVATION_RULES = frozenset({'monitor.watchdog', 'monitor.heartbeat'})
STARVED_RETRIES = 2


@pytest.mark.launch_test
def generate_test_description() -> tuple[LaunchDescription, dict]:
    os.environ['LEASH_GATE_KEY'] = TEST_KEY
    core = Path(get_package_share_directory('igor_bringup')) / 'launch' / 'core.launch.py'
    no_z3 = NodeAction(
        package='igor_gate',
        executable='leash_gate',
        name='leash_gate_no_z3',
        output='screen',
        additional_env={'PYTHONNOUSERSITE': '1'},
        parameters=[{'map': 'fulfilment', 'use_sim_time': False}],
    )
    return (
        LaunchDescription(
            [
                IncludeLaunchDescription(PythonLaunchDescriptionSource(str(core))),
                no_z3,
                launch_testing.actions.ReadyToTest(),
            ]
        ),
        {'no_z3': no_z3},
    )


class TestLifecycle(unittest.TestCase):
    probe: FleetProbe

    @classmethod
    def setUpClass(cls) -> None:
        init()
        cls.world = installed_world()
        cls.probe = FleetProbe(cls.world)
        cls.gated: list[Plan] = []
        cls.probe.create_subscription(Plan, '/igor/plan_gated', cls.gated.append, LATCHED)
        ids = [r.id for r in cls.world.robots]
        cls.probe.wait(
            lambda: (
                cls.probe.log.world_hash == cls.world.world_hash
                and all(r in cls.probe.log.odom for r in ids)
                and cls.probe.log.status.get('status') == 'idle'
            ),
            40.0,
            'world hash, odometry of every robot and an idle executor',
        )
        time.sleep(1.0)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.probe.close()
        shutdown()

    def call(self, srv_type, name: str, request, timeout: float = 10.0):
        client = self.probe.create_client(srv_type, name)
        try:
            self.assertTrue(client.wait_for_service(timeout_sec=timeout), f'{name} not offered')
            future = client.call_async(request)
            end = time.monotonic() + timeout
            while not future.done() and time.monotonic() < end:
                time.sleep(0.02)
            self.assertTrue(future.done(), f'{name} did not answer')
            return future.result()
        finally:
            self.probe.destroy_client(client)

    def state(self, node: str) -> str:
        return self.call(GetState, f'/{node}/get_state', GetState.Request()).current_state.label

    def transition(self, node: str, transition_id: int) -> bool:
        req = ChangeState.Request()
        req.transition.id = transition_id
        return self.call(ChangeState, f'/{node}/change_state', req).success

    def recentre(self) -> None:
        """Put every fake robot back on its cell centre (a held plan may stop one between
        cells, and the gate refuses a start more than 0.25 m off)."""

        def off(x: float, y: float) -> float:
            cx, cy = cell_center(cell_of(x, y))
            return math.hypot(x - cx, y - cy)

        with self.probe.lock:
            poses = {r: self.probe.log.odom[r][:2] for r in self.probe.log.odom}
        for robot, (x, y) in poses.items():
            if off(x, y) > 0.05:
                self.probe.teleport(robot, *cell_center(cell_of(x, y)))
        self.probe.wait(
            lambda: all(off(o[0], o[1]) <= 0.05 for o in self.probe.log.odom.values()),
            5.0,
            'every robot on a cell centre',
        )

    def one_cell_plan(self):
        cells = dict(self.probe.cells())
        taken = set(cells.values())
        for robot, (x, y) in cells.items():
            for c in ((x, y - 1), (x + 1, y), (x - 1, y), (x, y + 1)):
                if (
                    self.world.in_grid(c)
                    and c not in self.world.blocked
                    and not self.world.zones_at(c)
                    and c not in taken
                ):
                    return robot, self.probe.make_plan([[(robot, c, c)]])
        raise AssertionError('no robot has a free neighbour cell')

    def test_01_all_three_nodes_are_active(self) -> None:
        states = {node: self.state(node) for node in NODES}
        print(f'MEASURED lifecycle states {states}')
        self.assertEqual(states, dict.fromkeys(NODES, 'active'))

    def test_02_safety_parameter_is_read_only(self) -> None:
        req = SetParameters.Request()
        req.parameters = [
            ParameterMsg(
                name='corridor_tolerance',
                value=ParameterValue(type=ParameterType.PARAMETER_DOUBLE, double_value=5.0),
            )
        ]
        result = self.call(SetParameters, '/igor_monitor/set_parameters', req).results[0]
        print(f'MEASURED set corridor_tolerance 5.0: {result.successful} {result.reason!r}')
        self.assertFalse(result.successful)
        get = GetParameters.Request()
        get.names = ['corridor_tolerance']
        value = self.call(GetParameters, '/igor_monitor/get_parameters', get).values[0]
        self.assertEqual(value.double_value, 0.35)
        for node, name in (('leash_gate', 'teleop_robot'), ('igor_executor', 'map')):
            req = SetParameters.Request()
            req.parameters = [
                ParameterMsg(
                    name=name,
                    value=ParameterValue(type=ParameterType.PARAMETER_STRING, string_value='x'),
                )
            ]
            ok = self.call(SetParameters, f'/{node}/set_parameters', req).results[0].successful
            self.assertFalse(ok, f'{node} {name} is read-only')

    def test_03_inactive_gate_gates_nothing(self) -> None:
        probe = self.probe
        probe.heartbeats_on = True
        self.assertTrue(self.transition('leash_gate', Transition.TRANSITION_DEACTIVATE))
        self.assertEqual(self.state('leash_gate'), 'inactive')
        since = time.monotonic()
        verdicts, gated = len(probe.log.verdicts), len(self.gated)
        _robot, plan = self.one_cell_plan()
        probe.plan_pub.publish(plan_msg(plan))
        time.sleep(3.0)
        with probe.lock:
            self.assertEqual(len(self.gated), gated, 'an inactive gate published plan_gated')
            self.assertEqual(len(probe.log.verdicts), verdicts, 'an inactive gate answered')
            moved = [t for t, _r in probe.log.nonzero_nav if t >= since]
        self.assertEqual(moved, [], 'nothing moved')

        activated = time.monotonic()
        self.assertTrue(self.transition('leash_gate', Transition.TRANSITION_ACTIVATE))
        self.assertEqual(self.state('leash_gate'), 'active')
        # The race behind the intermittent "plan done after reactivation" timeout: an inactive
        # gate answers no heartbeat, so right after activation the monitor's last heartbeat_ok
        # is seconds old. A plan gated before the next heartbeat_ok arrives starts the executor
        # and the monitor stops it at once (monitor.heartbeat, correctly), so the plan holds.
        # Wait for the dead-man signal to be live again before sending the plan.
        probe.wait_heartbeat_ok(after=activated)
        for attempt in range(1, STARVED_RETRIES + 2):
            since = time.monotonic()
            _robot, plan = self.one_cell_plan()
            verdict = probe.send(plan)
            self.assertEqual(verdict.status, 'approved', [v.message for v in verdict.violations])
            probe.wait(
                lambda plan=plan: any(p.plan_id == plan.plan_id for p in self.gated),
                5.0,
                'plan_gated',
            )
            probe.wait(
                lambda plan=plan: (
                    probe.log.status.get('plan_id') == plan.plan_id
                    and probe.log.status.get('status') in ('done', 'holding')
                ),
                20.0,
                'the plan done after reactivation',
            )
            if probe.log.status.get('status') == 'done':
                break
            with probe.lock:
                stops = sorted({v.rule for t, v in probe.log.violations if t >= since})
            print(f'MEASURED attempt {attempt}: plan held by {stops}')
            # Only a starved test machine (no odometry or heartbeat for 0.5 s) may be retried;
            # any other stop is a real failure.
            self.assertTrue(stops and set(stops) <= STARVATION_RULES, stops)
            self.assertLess(attempt, STARVED_RETRIES + 1, 'starved on every attempt')
            self.recentre()
            probe.wait_heartbeat_ok(after=time.monotonic())
        self.assertEqual(probe.log.status.get('status'), 'done')

    def test_04_gate_without_z3_fails_configure(self, proc_output, no_z3) -> None:
        self.assertEqual(self.state('leash_gate_no_z3'), 'unconfigured')
        self.assertFalse(
            self.transition('leash_gate_no_z3', Transition.TRANSITION_CONFIGURE),
            'configure must fail without z3',
        )
        proc_output.assertWaitFor('z3-solver is not installed', process=no_z3, timeout=10)
        self.assertEqual(self.state('leash_gate_no_z3'), 'unconfigured')
