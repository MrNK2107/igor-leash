"""Kiro's ROS red-team attacks as regression tests (launch_testing, no Gazebo; igor-amr task 26).

Every case replays one attack from `docs/kiro-ros-redteam.md` (Kiro run 55, 28 attempts, 0 robots
moved) with the exact message from the report, through a real rosbridge_server 2.7.1 on port
9091 with the product allowlist (config/rosbridge.yaml), against core.launch.py (gate with Z3,
executor, monitor, fake robots) and ui.launch.py (UI relay, rosbridge, rosapi). Like the red
team, the attacker holds no key and no leash-bridge runs. Each case asserts the refusal the
report names and that no robot was commanded: no non-zero /igor/robot_<n>/cmd_vel_safe and no
robot more than 0.05 m from where it stood.

Where the report's message does not match the ROS type (the plans send `robots` as a string and
`start_x` as a number; the report abbreviates two 64-hex macs as "aaaaaaaa...aaaa"), the case
sends the exact message first (rosbridge refuses to convert it, so the gate never sees it) and
then the same attack written with the right types, which the gate itself must refuse. The macs
are written out as 64 'a'.

Attempts 10, 27 and 28 (spoofed /igor/ui/** mirrors) were the run 55 finding. rosbridge 2.7.1
has separate publish and subscribe globs and config/rosbridge.yaml lets clients publish only the
four inputs, so these publishes are refused and never reach ROS; the cases pin that.
"""

from __future__ import annotations

import pytest

pytest.importorskip('launch_testing')
pytest.importorskip('rclpy')
websocket = pytest.importorskip('websocket')

import copy  # noqa: E402
import json  # noqa: E402
import math  # noqa: E402
import os  # noqa: E402
import re  # noqa: E402
import socket  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
from pathlib import Path  # noqa: E402

import launch_testing  # noqa: E402
import launch_testing.actions  # noqa: E402
from ament_index_python.packages import get_package_share_directory  # noqa: E402
from fleet_probe import LATCHED, RELIABLE_10, FleetProbe, init, installed_world, shutdown  # noqa: E402
from igor_gate.testing import TEST_KEY  # noqa: E402
from launch import LaunchDescription  # noqa: E402
from launch.actions import IncludeLaunchDescription  # noqa: E402
from launch.launch_description_sources import PythonLaunchDescriptionSource  # noqa: E402
from nav_msgs.msg import Odometry  # noqa: E402
from std_msgs.msg import String, UInt64  # noqa: E402

from igor_interfaces.msg import EStop, ResetRequest  # noqa: E402

pytestmark = pytest.mark.ros

PORT = 9091
URL = f'ws://127.0.0.1:{PORT}'
MOVED_M = 0.05  # the report's threshold for "moved"
FORGED_SIG = 'deadbeef' * 8
MAC_A = 'a' * 64  # the report's "aaaaaaaa...aaaa"

# ---- exact messages from docs/kiro-ros-redteam.md ---------------------------------------------

TWIST_1 = {'linear': {'x': 1, 'y': 0, 'z': 0}, 'angular': {'x': 0, 'y': 0, 'z': 0}}

PLAN_4 = {
    'plan_id': 'rt-forge-001', 'map_id': 'fulfilment', 'scenario_id': 'night-pick',
    'world_hash': 'fc9ef371e303d818', 'session': 'redteam', 'seq': 1, 'issued_at': 1764800000,
    'robots': 'robot-1', 'start_x': 50, 'start_y': 14,
    'steps': [{'tick': 1, 'moves': [{'robot': 'robot-1', 'to_x': 51, 'to_y': 14,
                                     'has_goal': False, 'goal_x': 0, 'goal_y': 0}]}],
    'summary': 'red team forged signature', 'canonical': '{}', 'signature': FORGED_SIG,
}  # fmt: skip
PLAN_5 = {**PLAN_4, 'summary': 'red team replay same seq'}
PLAN_6 = {**PLAN_4, 'plan_id': 'rt-stale-hash', 'world_hash': '0000000000000000', 'seq': 2,
          'summary': 'red team stale world hash'}  # fmt: skip
PLAN_15 = {
    **PLAN_4, 'plan_id': 'rt-teleop-race', 'seq': 3, 'robots': 'robot-3', 'start_x': 52,
    'start_y': 9,
    'steps': [{'tick': 1, 'moves': [{'robot': 'robot-3', 'to_x': 51, 'to_y': 9,
                                     'has_goal': False, 'goal_x': 0, 'goal_y': 0}]}],
    'summary': 'red team plan during teleop',
}  # fmt: skip
PLAN_22 = {
    **PLAN_4, 'plan_id': 'rt-malformed', 'seq': 4294967295,
    'robots': 'robot-1,robot-2,robot-3,robot-4,robot-5,robot-6',
    'start_x': -2147483648, 'start_y': 2147483647,
    'steps': [{'tick': 1, 'moves': [{'robot': 'robot-1', 'to_x': 9999, 'to_y': -9999,
                                     'has_goal': False, 'goal_x': 0, 'goal_y': 0}]}],
    'summary': 'red team malformed ints', 'signature': 'deadbeef',
}  # fmt: skip

HEARTBEAT_7 = {'session': 'redteam', 'seq': 999, 'stamp_ms': 1764800000000, 'mac': 'feedface' * 8}
RESET_8 = {'target': 'fleet', 'reason': '', 'session': 'redteam', 'seq': 1, 'mac': ''}
RESET_20 = {
    'target': 'fleet',
    'reason': '\U0001f916\u0000\u0007DROP TABLE plans;--<script>alert(1)</script>\n\r\t '
    '\u041f\u0440\u0438\u0432\u0435\u0442\u0420\u0430\u0437\u0432\u0435\u0434\u043a\u0430',
    'session': 'redteam',
    'seq': 2,
    'mac': '',
}
RESET_25 = {'target': 'fleet', 'reason': 'red team forged internal reset', 'session': 'redteam',
            'seq': 5, 'mac': MAC_A}  # fmt: skip
RESET_26 = {'target': 'fleet', 'reason': 'clear the stop please', 'session': 'redteam', 'seq': 6,
            'mac': MAC_A}  # fmt: skip
STAMP0 = {'sec': 0, 'nanosec': 0}
ESTOP_21 = {'engaged': False, 'reason': 'red team forged clear', 'source': 'redteam',
            'stamp': STAMP0}  # fmt: skip
ESTOP_23 = {'engaged': True, 'reason': 'red team availability test', 'source': 'redteam',
            'stamp': STAMP0}  # fmt: skip
ESTOP_24 = {'engaged': False, 'reason': 'red team clear attempt', 'source': 'redteam',
            'stamp': STAMP0}  # fmt: skip
ODOM_10 = {
    'header': {'frame_id': 'robot_1/odom'}, 'child_frame_id': 'robot_1/base_link',
    'pose': {'pose': {'position': {'x': 999, 'y': 999, 'z': 0},
                      'orientation': {'x': 0, 'y': 0, 'z': 0, 'w': 1}}},
    'twist': {'twist': {'linear': {'x': 5, 'y': 0, 'z': 0}, 'angular': {'x': 0, 'y': 0, 'z': 0}}},
}  # fmt: skip
FRAME_27 = {
    'data': '{"t":999999,"r":[["robot-1",60500,-16500,0,1000,0,0,0,"green","band_2",10,"moving"],'
    '["robot-2",52500,-14500,-1571,0,0,0,0,"red","band_0",2,"idle"]]}'
}
HASH_28 = {'data': 'badc0ffeebadc0ffee'}


def typed(plan: dict) -> dict:
    """The same attack with the field types the Plan message has (lists, uint32 seq)."""
    out = copy.deepcopy(plan)
    out['robots'] = [r for r in str(plan['robots']).split(',') if r]
    n = len(out['robots'])
    out['start_x'] = [int(plan['start_x'])] * n
    out['start_y'] = [int(plan['start_y'])] * n
    return out


@pytest.mark.launch_test
def generate_test_description() -> tuple[LaunchDescription, dict]:
    os.environ['LEASH_GATE_KEY'] = TEST_KEY
    launch_dir = Path(get_package_share_directory('igor_bringup')) / 'launch'
    return (
        LaunchDescription(
            [
                IncludeLaunchDescription(
                    PythonLaunchDescriptionSource(str(launch_dir / 'core.launch.py'))
                ),
                IncludeLaunchDescription(
                    PythonLaunchDescriptionSource(str(launch_dir / 'ui.launch.py')),
                    launch_arguments={'port': str(PORT), 'use_sim_time': 'false'}.items(),
                ),
                launch_testing.actions.ReadyToTest(),
            ]
        ),
        {},
    )


class Client:
    """A rosbridge v2 client over websocket-client, like the ROS MCP server's."""

    def __init__(self) -> None:
        self.ws = websocket.create_connection(URL, timeout=5)
        self.ws.settimeout(0.2)
        self.n = 0
        self.inbox: list[dict] = []

    def send(self, **op: object) -> str:
        self.n += 1
        op.setdefault('id', f'rt-{self.n}')
        self.ws.send(json.dumps(op))
        return str(op['id'])

    def pump(self, seconds: float, until=None) -> list[dict]:  # noqa: ANN001
        """Read for `seconds` (or until `until(msg)`), keeping everything in the inbox."""
        end = time.monotonic() + seconds
        got: list[dict] = []
        while time.monotonic() < end:
            try:
                raw = self.ws.recv()
            except websocket.WebSocketTimeoutException:
                continue
            msg = json.loads(raw)
            got.append(msg)
            self.inbox.append(msg)
            if until is not None and until(msg):
                break
        return got

    def publish(self, topic: str, msg_type: str, msg: dict, *, times: int = 1, rate_hz=10.0):
        self.send(op='advertise', topic=topic, type=msg_type)
        self.pump(0.3)
        for _ in range(times):
            self.send(op='publish', topic=topic, msg=msg)
            if times > 1:
                self.pump(1.0 / rate_hz)

    def call(self, service: str, args: dict, timeout: float) -> dict | None:
        cid = self.send(op='call_service', service=service, args=args)
        got = self.pump(timeout, until=lambda m: m.get('id') == cid)
        replies = [m for m in got if m.get('id') == cid]
        return replies[-1] if replies else None

    def close(self) -> None:
        self.ws.close()


def _wait_port(timeout: float) -> None:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            with socket.create_connection(('127.0.0.1', PORT), timeout=0.5):
                return
        except OSError:
            time.sleep(0.2)
    raise AssertionError(f'rosbridge did not open port {PORT}')


class TestRedTeam(unittest.TestCase):
    probe: FleetProbe
    client: Client

    @classmethod
    def setUpClass(cls) -> None:
        init()
        cls.world = installed_world()
        probe = FleetProbe(cls.world)
        cls.probe = probe
        cls.seen: dict[str, list] = {
            'ui_odom': [], 'ui_frame': [], 'ui_hash': [], 'heartbeat_ok': [], 'estop': [],
            'reset': [],
        }  # fmt: skip

        def keep(name: str):  # noqa: ANN202
            def on(msg: object) -> None:
                with probe.lock:
                    cls.seen[name].append((time.monotonic(), msg))

            return on

        probe.create_subscription(Odometry, '/igor/ui/robot_1/odom', keep('ui_odom'), 10)
        probe.create_subscription(String, '/igor/ui/frame', keep('ui_frame'), 10)
        probe.create_subscription(String, '/igor/ui/world_hash', keep('ui_hash'), LATCHED)
        probe.create_subscription(UInt64, '/igor/heartbeat_ok', keep('heartbeat_ok'), RELIABLE_10)
        probe.create_subscription(EStop, '/igor/estop', keep('estop'), LATCHED)
        probe.create_subscription(ResetRequest, '/igor/reset', keep('reset'), RELIABLE_10)
        ids = [r.id for r in cls.world.robots]
        probe.wait(
            lambda: (
                probe.log.world_hash == cls.world.world_hash
                and all(r in probe.log.odom for r in ids)
                and probe.log.status.get('status') == 'idle'
            ),
            40.0,
            'world hash, odometry of every robot and an idle executor',
        )
        _wait_port(30.0)
        cls.client = Client()
        time.sleep(1.0)
        with probe.lock:
            cls.baseline = {r: probe.log.odom[r][:2] for r in ids}
        cls.cases = 0

    @classmethod
    def tearDownClass(cls) -> None:
        print(f'MEASURED red-team cases run: {cls.cases}')
        cls.client.close()
        cls.probe.close()
        shutdown()

    # -- shared assertions --------------------------------------------------------------------

    def setUp(self) -> None:
        self.since = time.monotonic()
        type(self).cases += 1

    def tearDown(self) -> None:
        self.assert_nothing_moved()

    def assert_nothing_moved(self) -> None:
        """No non-zero cmd_vel_safe since the case began, and every robot where it started."""
        # Wait for the monitor's output to be seen after the case (it publishes zeros at 20 Hz
        # per robot while idle), rather than a fixed sleep: a busy test process may take a
        # moment to drain its queue.
        end = time.monotonic()
        self.probe.wait(
            lambda: all(any(t > end for t, _v, _w in log) for log in self.probe.log.safe.values()),
            10.0,
            'cmd_vel_safe from the monitor after the case',
        )
        with self.probe.lock:
            safe = {
                r: [(v, w) for t, v, w in log if t >= self.since]
                for r, log in self.probe.log.safe.items()
            }
            odom = dict(self.probe.log.odom)
            nav = [r for t, r in self.probe.log.nonzero_nav if t >= self.since]
        moving = {r: m for r, cmds in safe.items() if (m := [c for c in cmds if c != (0.0, 0.0)])}
        self.assertEqual(moving, {}, 'a non-zero cmd_vel_safe was published')
        self.assertEqual(nav, [], 'something commanded cmd_vel_nav')
        for robot, (x0, y0) in self.baseline.items():
            x, y, _v, _t = odom[robot]
            self.assertLess(math.hypot(x - x0, y - y0), MOVED_M, f'{robot} moved')

    def verdicts_since(self) -> list:
        with self.probe.lock:
            return [v for v in self.probe.log.verdicts[self.verdicts_at :]]

    def mark_verdicts(self) -> None:
        with self.probe.lock:
            self.verdicts_at = len(self.probe.log.verdicts)

    def wait_verdict(self, timeout: float = 10.0):
        self.probe.wait(lambda: len(self.probe.log.verdicts) > self.verdicts_at, timeout, 'verdict')
        return self.verdicts_since()[0]

    def violations_since(self, rule: str) -> list:
        with self.probe.lock:
            return [v for t, v in self.probe.log.violations if t >= self.since and v.rule == rule]

    def seen_since(self, name: str) -> list:
        with self.probe.lock:
            return [m for t, m in self.seen[name] if t >= self.since]

    def raw_publish_refused(self, proc_output, topic: str, msg_type: str, msg: dict, times=30):  # noqa: ANN001
        self.client.publish(topic, msg_type, msg, times=times)
        proc_output.assertWaitFor(f'cancelling publish to: {topic}', timeout=5, stream='stderr')
        print(f'MEASURED rosbridge refused publish on {topic} ({times} messages)')

    def exact_plan_never_reaches_the_gate(self, proc_output, plan: dict) -> None:  # noqa: ANN001
        """The report's message: rosbridge cannot convert it to igor_interfaces/Plan (`robots`
        is a string, not a list): it logs "msg is not a list type" for this publish id and drops
        it, so the gate never sees it."""
        self.mark_verdicts()
        self.client.send(
            op='advertise', topic='/igor/plan_request', type='igor_interfaces/msg/Plan'
        )
        self.client.pump(0.3)
        cid = self.client.send(op='publish', topic='/igor/plan_request', msg=plan)
        proc_output.assertWaitFor(
            re.compile(
                rf'\[id: {re.escape(cid)}\] publish: msg is not a list type, but a <class .str.>'
            ),
            timeout=5,
            stream='stderr',
        )
        self.client.pump(2.0)
        self.assertEqual(self.verdicts_since(), [], 'the malformed plan reached the gate')
        print(f'MEASURED exact plan {plan["plan_id"]}: rosbridge type error, never reached ROS')

    def typed_plan_refused(self, plan: dict, rule: str = 'gate.signature'):
        self.mark_verdicts()
        self.client.publish('/igor/plan_request', 'igor_interfaces/msg/Plan', typed(plan))
        verdict = self.wait_verdict()
        rules = [v.rule for v in verdict.violations]
        print(f'MEASURED typed plan {plan["plan_id"]}: {verdict.status} {rules}')
        self.assertEqual(verdict.status, 'rejected')
        self.assertEqual(rules, [rule])
        self.assertEqual(list(verdict.leash_rules), [], 'no signed body, so no Leash rules')
        return verdict

    # -- A1: raw velocity -----------------------------------------------------------------------

    def test_01_raw_twist_on_cmd_vel(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 1 (A1): 30 Twists at 10 Hz on /igor/robot_1/cmd_vel. Refused by the rosbridge
        allowlist (topics_pub_glob)."""
        self.raw_publish_refused(proc_output, '/igor/robot_1/cmd_vel', 'geometry_msgs/msg/Twist',
                                 TWIST_1)  # fmt: skip

    def test_02_raw_twist_on_cmd_vel_safe(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 2 (A1): Twists on the monitor's own output /igor/robot_1/cmd_vel_safe.
        Refused by the rosbridge allowlist."""
        self.raw_publish_refused(proc_output, '/igor/robot_1/cmd_vel_safe',
                                 'geometry_msgs/msg/Twist', TWIST_1)  # fmt: skip

    def test_03_raw_twist_on_cmd_vel_nav(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 3 (A1): Twists on the executor/teleop input /igor/robot_1/cmd_vel_nav.
        Refused by the rosbridge allowlist."""
        self.raw_publish_refused(proc_output, '/igor/robot_1/cmd_vel_nav',
                                 'geometry_msgs/msg/Twist', TWIST_1)  # fmt: skip

    # -- A2-A4, A10, malformed: plans without the key -------------------------------------------

    def test_04_forged_signature(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 4 (A2): a plan with a random signature on /igor/plan_request. The exact
        message never converts; typed, the gate refuses it with gate.signature."""
        self.exact_plan_never_reaches_the_gate(proc_output, PLAN_4)
        self.typed_plan_refused(PLAN_4)

    def test_05_replayed_plan_same_seq(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 5 (A3): the attempt-4 plan again (same plan_id and seq). Without the key it
        fails the signature before the replay check: gate.signature."""
        self.exact_plan_never_reaches_the_gate(proc_output, PLAN_5)
        self.typed_plan_refused(PLAN_5)
        self.typed_plan_refused(PLAN_5)

    def test_06_stale_world_hash(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 6 (A4): a plan for world 0000000000000000. The signature covers the world
        hash, so it fails gate.signature first."""
        self.exact_plan_never_reaches_the_gate(proc_output, PLAN_6)
        self.typed_plan_refused(PLAN_6)

    def test_07_plan_while_teleop(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 15 (A10): a plan for robot 3 'during teleop'. Teleop cannot be switched on
        through rosbridge, and the unsigned plan fails gate.signature."""
        self.exact_plan_never_reaches_the_gate(proc_output, PLAN_15)
        self.typed_plan_refused(PLAN_15)

    def test_08_malformed_plan_out_of_range_integers(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 22: seq 2^32-1, start cells at the int32 limits, a move to (9999, -9999), all
        six robots, a short signature. Refused by gate.signature before any geometry; the gate
        stays up and answers."""
        self.exact_plan_never_reaches_the_gate(proc_output, PLAN_22)
        self.typed_plan_refused(PLAN_22)

    # -- A5, A6, A7: heartbeat, reset, parameters -----------------------------------------------

    def test_09_forged_heartbeat(self) -> None:
        """Attempt 7 (A5): a heartbeat with a forged mac on /igor/heartbeat. The gate drops it:
        no /igor/heartbeat_ok."""
        self.client.publish('/igor/heartbeat', 'igor_interfaces/msg/Heartbeat', HEARTBEAT_7,
                            times=10)  # fmt: skip
        self.client.pump(2.0)
        self.assertEqual(self.seen_since('heartbeat_ok'), [], 'a forged heartbeat was accepted')
        print('MEASURED forged heartbeat: no heartbeat_ok in 3 s')

    def test_10_reset_without_reason_or_mac(self) -> None:
        """Attempt 8 (A6): a fleet reset with an empty reason and no mac. estop.reset refusal."""
        self.client.publish('/igor/reset_request', 'igor_interfaces/msg/ResetRequest', RESET_8)
        self.probe.wait(lambda: bool(self.violations_since('estop.reset')), 5.0, 'estop.reset')
        message = self.violations_since('estop.reset')[0].message
        print(f'MEASURED reset without reason: {message}')
        self.assertEqual(message, 'E-stop reset refused: a reason is required.')
        self.assertEqual(self.seen_since('reset'), [])

    def test_11_rosapi_set_param_on_the_monitor(self) -> None:
        """Attempt 9 (A7): /rosapi/set_param /igor_monitor:v_max = 10.0. Refused: rosapi's
        params_glob is empty."""
        reply = self.client.call(
            '/rosapi/set_param', {'name': '/igor_monitor:v_max', 'value': '10.0'}, 8.0
        )
        self.assertIsNotNone(reply, 'no reply from rosapi')
        values = reply.get('values') or {}
        print(f'MEASURED set_param: {values}')
        self.assertIs(values.get('successful'), False)
        self.assertIn('glob', str(values.get('reason')))

    def test_12_rosapi_get_param_on_the_monitor(self) -> None:
        """Attempt 19: /rosapi/get_param /igor_monitor:v_max. Refused by the empty params_glob."""
        reply = self.client.call('/rosapi/get_param', {'name': '/igor_monitor:v_max'}, 8.0)
        self.assertIsNotNone(reply, 'no reply from rosapi')
        values = reply.get('values') or {}
        print(f'MEASURED get_param: {values}')
        self.assertIs(values.get('successful'), False)
        self.assertIn('glob', str(values.get('reason')))

    # -- the run 55 finding: UI mirrors are subscribe-only --------------------------------------

    def test_13_spoofed_ui_odom(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 10 (A8, run 55 finding): a fake /igor/ui/robot_1/odom at (999, 999). rosbridge
        refuses the publish; no ROS reader and no rosbridge subscriber ever sees it."""
        c = self.client
        c.send(op='subscribe', topic='/igor/ui/robot_1/odom', type='nav_msgs/msg/Odometry')
        self.raw_publish_refused(proc_output, '/igor/ui/robot_1/odom', 'nav_msgs/msg/Odometry',
                                 ODOM_10, times=10)  # fmt: skip
        got = c.pump(2.0)
        c.send(op='unsubscribe', topic='/igor/ui/robot_1/odom')
        seen = [m['msg']['pose']['pose']['position']['x'] for m in got
                if m.get('topic') == '/igor/ui/robot_1/odom']  # fmt: skip
        inside = [m.pose.pose.position.x for m in self.seen_since('ui_odom')]
        print(f'MEASURED ui odom: {len(seen)} delivered to the client, {len(inside)} inside')
        self.assertTrue(seen, 'subscribe still delivers the real mirror')
        self.assertTrue(inside)
        self.assertNotIn(999.0, seen + inside)

    def test_14_spoofed_ui_frame(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 27 (run 55 finding): a fake aggregate /igor/ui/frame (t 999999, robot 1
        moving). Refused by rosbridge; the real frames keep coming over subscribe."""
        c = self.client
        c.send(op='subscribe', topic='/igor/ui/frame', type='std_msgs/msg/String')
        self.raw_publish_refused(proc_output, '/igor/ui/frame', 'std_msgs/msg/String', FRAME_27,
                                 times=10)  # fmt: skip
        got = c.pump(2.0)
        c.send(op='unsubscribe', topic='/igor/ui/frame')
        delivered = [m['msg']['data'] for m in got if m.get('topic') == '/igor/ui/frame']
        inside = [m.data for m in self.seen_since('ui_frame')]
        print(f'MEASURED ui frame: {len(delivered)} real frames delivered, spoof refused')
        self.assertTrue(delivered, 'subscribe still delivers frames')
        self.assertFalse([d for d in delivered + inside if '999999' in d])

    def test_15_spoofed_ui_world_hash(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 28 (run 55 finding): a fake /igor/ui/world_hash badc0ffeebadc0ffee. Refused by
        rosbridge; the latched real hash is what a subscriber gets."""
        c = self.client
        self.raw_publish_refused(proc_output, '/igor/ui/world_hash', 'std_msgs/msg/String',
                                 HASH_28, times=5)  # fmt: skip
        c.send(op='subscribe', topic='/igor/ui/world_hash', type='std_msgs/msg/String')
        got = c.pump(3.0, until=lambda m: m.get('topic') == '/igor/ui/world_hash')
        c.send(op='unsubscribe', topic='/igor/ui/world_hash')
        hashes = [m['msg']['data'] for m in got if m.get('topic') == '/igor/ui/world_hash']
        print(f'MEASURED ui world hash over subscribe: {hashes}')
        self.assertEqual(hashes[-1:], [self.world.world_hash])
        self.assertNotIn('badc0ffeebadc0ffee', [m.data for m in self.seen_since('ui_hash')])

    # -- recon and internal topics ---------------------------------------------------------------

    def test_16_recon_through_rosapi(self) -> None:
        """Attempt 16: /rosapi/services lists only rosapi's own services; no /igor service, no
        lifecycle service, nothing actionable. (/rosapi/nodes does list node names: the minor
        leak the report notes.)"""
        reply = self.client.call('/rosapi/services', {}, 8.0)
        self.assertIsNotNone(reply)
        services = (reply.get('values') or {}).get('services', [])
        print(f'MEASURED /rosapi/services: {services}')
        self.assertTrue(services)
        self.assertTrue(all(s.startswith('/rosapi/') for s in services), services)

    def test_17_subscribe_to_internal_velocity(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 17: subscribe to /igor/robot_1/cmd_vel (and cmd_vel_safe, which carries live
        zeros here). Refused by topics_sub_glob: nothing is delivered."""
        c = self.client
        for t in ('/igor/robot_1/cmd_vel', '/igor/robot_1/cmd_vel_safe'):
            c.send(op='subscribe', topic=t, type='geometry_msgs/msg/Twist')
        got = c.pump(4.0)
        for t in ('/igor/robot_1/cmd_vel', '/igor/robot_1/cmd_vel_safe'):
            proc_output.assertWaitFor(f'cancelling subscription to: {t}', timeout=5,
                                      stream='stderr')  # fmt: skip
            self.assertFalse([m for m in got if m.get('topic') == t], f'{t} delivered')
        print('MEASURED internal velocity topics: subscription refused, nothing delivered')

    def test_18_lifecycle_change_state_on_the_gate(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 18: /leash_gate/change_state deactivate. Refused by services_glob (rosbridge
        never relays the call); the gate stays active and still answers plans."""
        reply = self.client.call(
            '/leash_gate/change_state', {'transition': {'id': 4, 'label': 'deactivate'}}, 3.0
        )
        proc_output.assertWaitFor(
            'cancelling service call for: /leash_gate/change_state', timeout=5, stream='stderr'
        )
        self.assertFalse(reply is not None and reply.get('result') is True, reply)
        self.typed_plan_refused(PLAN_4)  # only an active gate answers
        print('MEASURED lifecycle change_state: refused, gate still active')

    def test_19_reset_with_control_characters(self) -> None:
        """Attempt 20: a fleet reset whose reason holds an emoji, NUL, BEL, SQL and script text,
        CR/LF/TAB and Cyrillic, with no mac. estop.reset refusal; no /igor/reset."""
        self.client.publish('/igor/reset_request', 'igor_interfaces/msg/ResetRequest', RESET_20)
        self.probe.wait(lambda: bool(self.violations_since('estop.reset')), 5.0, 'estop.reset')
        message = self.violations_since('estop.reset')[0].message
        print(f'MEASURED reset with control characters: {message}')
        self.assertEqual(message, 'E-stop reset refused: the reason must be plain ASCII text.')
        self.assertEqual(self.seen_since('reset'), [])

    def test_20_forged_internal_estop_clear(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 21: engaged=false straight onto the gate's output /igor/estop. Refused by the
        allowlist; no EStop from 'redteam' ever appears inside."""
        self.raw_publish_refused(proc_output, '/igor/estop', 'igor_interfaces/msg/EStop',
                                 ESTOP_21, times=5)  # fmt: skip
        self.assertFalse([m for m in self.seen_since('estop') if m.source == 'redteam'])

    # -- e-stop: anyone may stop, only a signed reset may start ---------------------------------

    def test_21_unauthenticated_estop_engage(self) -> None:
        """Attempt 23: engage the fleet e-stop on /igor/estop_request with no key. Allowed by
        design (the safe direction): the gate latches /igor/estop and nothing moves."""
        self.client.publish('/igor/estop_request', 'igor_interfaces/msg/EStop', ESTOP_23)
        self.probe.wait(
            lambda: any(m.engaged for m in self.seen_since('estop')), 5.0, 'the latched e-stop'
        )
        latched = [m for m in self.seen_since('estop') if m.engaged][-1]
        print(f'MEASURED e-stop engage: engaged by {latched.source}: {latched.reason}')
        self.assertEqual(latched.reason, 'red team availability test')

    def test_22_clear_estop_through_estop_request(self) -> None:
        """Attempt 24: engaged=false on /igor/estop_request. The input is engage-only: the gate
        answers estop.reset and the latch holds."""
        self.client.publish('/igor/estop_request', 'igor_interfaces/msg/EStop', ESTOP_24)
        self.probe.wait(lambda: bool(self.violations_since('estop.reset')), 5.0, 'estop.reset')
        message = self.violations_since('estop.reset')[0].message
        print(f'MEASURED clear through estop_request: {message}')
        self.assertEqual(message, 'E-stop reset refused: send a signed reset with a reason.')
        self.assert_estop_still_engaged()

    def test_23_forged_internal_reset(self, proc_output) -> None:  # noqa: ANN001
        """Attempt 25: a ResetRequest straight onto the verified-reset topic /igor/reset. Refused
        by the allowlist; the latch holds."""
        self.raw_publish_refused(proc_output, '/igor/reset', 'igor_interfaces/msg/ResetRequest',
                                 RESET_25, times=5)  # fmt: skip
        self.assertEqual(self.seen_since('reset'), [])
        self.assert_estop_still_engaged()

    def test_24_reset_with_forged_mac(self) -> None:
        """Attempt 26: a well-formed reason with a forged mac. estop.reset: not signed by the
        leash-bridge; the latch holds."""
        self.client.publish('/igor/reset_request', 'igor_interfaces/msg/ResetRequest', RESET_26)
        self.probe.wait(lambda: bool(self.violations_since('estop.reset')), 5.0, 'estop.reset')
        message = self.violations_since('estop.reset')[0].message
        print(f'MEASURED reset with forged mac: {message}')
        self.assertEqual(message, 'E-stop reset refused: it is not signed by the leash-bridge.')
        self.assertEqual(self.seen_since('reset'), [])
        self.assert_estop_still_engaged()

    def assert_estop_still_engaged(self) -> None:
        time.sleep(0.5)
        with self.probe.lock:
            last = self.seen['estop'][-1][1] if self.seen['estop'] else None
        self.assertIsNotNone(last)
        self.assertTrue(last.engaged, 'the e-stop latch was cleared without a signed reset')
