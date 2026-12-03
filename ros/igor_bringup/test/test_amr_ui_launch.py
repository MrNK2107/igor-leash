"""rosbridge allowlist and UI relay (launch_testing, no Gazebo; igor-amr task 17).

core.launch.py (gate, executor, monitor, fake robots) plus ui.launch.py with rosbridge on port
9091 (never 9090, so a running demo is not disturbed). A websocket client (python3-websocket)
speaks rosbridge v2 JSON like any external client would; a ROS probe watches the inside.

 01  subscribe /igor/ui/frame: frames arrive and parse with the frame.py schema
 02  publish a Plan on /igor/plan_request: accepted, the gate answers gate.signature
 03  publish Twist on /igor/robot_1/cmd_vel, cmd_vel_safe, cmd_vel_nav and Clock on /clock:
     refused (nothing reaches ROS; rosbridge logs the refusal)
 04  publish on a read topic (/igor/ui/verdict): refused too (rosbridge 2.7.1 has separate
     publish and subscribe globs)
 05  subscribe to a raw topic (/igor/robot_1/odom): refused, nothing delivered
 06  call_service /rosapi/set_param and /rosapi/get_param: refused
 07  static check: no internal node subscribes to an externally publishable topic except the
     gate and the monitor on the four inputs, and nothing but rosbridge reads /igor/ui/**
"""

from __future__ import annotations

import pytest

pytest.importorskip('launch_testing')
pytest.importorskip('rclpy')
websocket = pytest.importorskip('websocket')

import json  # noqa: E402
import os  # noqa: E402
import socket  # noqa: E402
import threading  # noqa: E402
import time  # noqa: E402
import unittest  # noqa: E402
from fnmatch import fnmatch  # noqa: E402
from pathlib import Path  # noqa: E402

import launch_testing  # noqa: E402
import launch_testing.actions  # noqa: E402
import rclpy  # noqa: E402
from ament_index_python.packages import get_package_share_directory  # noqa: E402
from geometry_msgs.msg import Twist  # noqa: E402
from igor_bringup.frame import parse_frame  # noqa: E402
from igor_gate.testing import TEST_KEY  # noqa: E402
from launch import LaunchDescription  # noqa: E402
from launch.actions import IncludeLaunchDescription  # noqa: E402
from launch.launch_description_sources import PythonLaunchDescriptionSource  # noqa: E402
from rclpy.executors import SingleThreadedExecutor  # noqa: E402
from rclpy.node import Node  # noqa: E402
from rosgraph_msgs.msg import Clock  # noqa: E402

from igor_interfaces.msg import Verdict  # noqa: E402

pytestmark = pytest.mark.ros

PORT = 9091
URL = f'ws://127.0.0.1:{PORT}'
PUBLISHABLE = (
    '/igor/plan_request',
    '/igor/heartbeat',
    '/igor/estop_request',
    '/igor/reset_request',
)
# Internal readers allowed on each publishable input (requirement 9.2).
READERS = {
    '/igor/plan_request': {'leash_gate'},
    '/igor/heartbeat': {'leash_gate'},
    '/igor/estop_request': {'leash_gate', 'igor_monitor'},
    '/igor/reset_request': {'leash_gate'},
}
REFUSED_TWIST = ('/igor/robot_1/cmd_vel', '/igor/robot_1/cmd_vel_safe', '/igor/robot_1/cmd_vel_nav')
MARK_V = 0.5  # speed of the test's forged Twist
MARK_SEC = 999999  # seconds of the test's forged Clock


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
    """A minimal rosbridge v2 client over websocket-client."""

    def __init__(self) -> None:
        self.ws = websocket.create_connection(URL, timeout=5)
        self.ws.settimeout(0.2)
        self.n = 0

    def send(self, **op: object) -> str:
        self.n += 1
        op.setdefault('id', f'test-{self.n}')
        self.ws.send(json.dumps(op))
        return str(op['id'])

    def recv_until(self, pred, timeout: float) -> list[dict]:  # noqa: ANN001
        end = time.monotonic() + timeout
        got: list[dict] = []
        while time.monotonic() < end:
            try:
                raw = self.ws.recv()
            except websocket.WebSocketTimeoutException:
                continue
            msg = json.loads(raw)
            got.append(msg)
            if pred(msg):
                break
        return got

    def close(self) -> None:
        self.ws.close()


class Inside(Node):
    """Watches the ROS side: refused topics must stay silent."""

    def __init__(self) -> None:
        super().__init__('allowlist_probe')
        self.lock = threading.Lock()
        self.seen: dict[str, list[object]] = {}
        # Only the test's own marker values count: the monitor and executor publish zeros here.
        for t in REFUSED_TWIST:
            self.create_subscription(
                Twist, t, lambda m, t=t: m.linear.x == MARK_V and self._seen(t, m), 10
            )
        self.create_subscription(
            Clock, '/clock', lambda m: m.clock.sec == MARK_SEC and self._seen('/clock', m), 10
        )
        self.create_subscription(
            Verdict, '/igor/verdict', lambda m: self._seen('/igor/verdict', m), 10
        )
        self.create_subscription(
            Verdict, '/igor/ui/verdict', lambda m: self._seen('/igor/ui/verdict', m), 10
        )
        self._exec = SingleThreadedExecutor()
        self._exec.add_node(self)
        threading.Thread(target=self._exec.spin, daemon=True).start()

    def _seen(self, topic: str, msg: object) -> None:
        with self.lock:
            self.seen.setdefault(topic, []).append(msg)

    def count(self, topic: str) -> int:
        with self.lock:
            return len(self.seen.get(topic, []))

    def close(self) -> None:
        self._exec.shutdown()
        self.destroy_node()


def _wait_port(timeout: float) -> None:
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        try:
            with socket.create_connection(('127.0.0.1', PORT), timeout=0.5):
                return
        except OSError:
            time.sleep(0.2)
    raise AssertionError(f'rosbridge did not open port {PORT}')


def _forged_plan() -> dict:
    return {
        'plan_id': '0000000000000000', 'map_id': 'fulfilment', 'scenario_id': 'night-pick',
        'world_hash': '0000000000000000', 'session': '0123456789abcdef', 'seq': 1,
        'issued_at': 0.0, 'robots': [], 'start_x': [], 'start_y': [], 'steps': [],
        'summary': 'forged by the allowlist test', 'canonical': '{}', 'signature': 'ab' * 32,
    }  # fmt: skip


class TestAllowlist(unittest.TestCase):
    inside: Inside
    client: Client

    @classmethod
    def setUpClass(cls) -> None:
        if not rclpy.ok():
            rclpy.init()
        cls.inside = Inside()
        _wait_port(30.0)
        cls.client = Client()
        time.sleep(1.0)

    @classmethod
    def tearDownClass(cls) -> None:
        cls.client.close()
        cls.inside.close()
        rclpy.try_shutdown()

    def test_01_ui_frame_parses(self) -> None:
        c = self.client
        c.send(op='subscribe', topic='/igor/ui/frame', type='std_msgs/msg/String')
        got = c.recv_until(lambda m: m.get('topic') == '/igor/ui/frame', 15.0)
        frames = [m for m in got if m.get('topic') == '/igor/ui/frame']
        self.assertTrue(frames, 'no /igor/ui/frame delivered')
        doc = parse_frame(frames[-1]['msg']['data'])
        self.assertEqual(len(doc['r']), 6)
        c.send(op='unsubscribe', topic='/igor/ui/frame')

    def test_02_plan_request_is_accepted_and_reaches_the_gate(self) -> None:
        c = self.client
        before = self.inside.count('/igor/verdict')
        c.send(op='advertise', topic='/igor/plan_request', type='igor_interfaces/msg/Plan')
        time.sleep(0.5)
        c.send(op='publish', topic='/igor/plan_request', msg=_forged_plan())
        end = time.monotonic() + 10.0
        while time.monotonic() < end and self.inside.count('/igor/verdict') == before:
            time.sleep(0.05)
        with self.inside.lock:
            new = self.inside.seen.get('/igor/verdict', [])[before:]
        self.assertTrue(new, 'the gate never answered the plan sent through rosbridge')
        self.assertEqual([v.rule for v in new[-1].violations], ['gate.signature'])

    def test_03_raw_velocity_and_clock_are_refused(self, proc_output) -> None:  # noqa: ANN001
        c = self.client
        twist = {
            'linear': {'x': MARK_V, 'y': 0.0, 'z': 0.0},
            'angular': {'x': 0.0, 'y': 0.0, 'z': 0.0},
        }
        for t in REFUSED_TWIST:
            c.send(op='advertise', topic=t, type='geometry_msgs/msg/Twist')
        c.send(op='advertise', topic='/clock', type='rosgraph_msgs/msg/Clock')
        time.sleep(0.5)
        for _ in range(10):
            for t in REFUSED_TWIST:
                c.send(op='publish', topic=t, msg=twist)
            c.send(op='publish', topic='/clock', msg={'clock': {'sec': MARK_SEC, 'nanosec': 0}})
            time.sleep(0.1)
        time.sleep(1.0)
        for t in (*REFUSED_TWIST, '/clock'):
            self.assertEqual(self.inside.count(t), 0, f'{t} reached ROS through rosbridge')
            proc_output.assertWaitFor(f'cancelling publish to: {t}', timeout=5, stream='stderr')
        print(f'MEASURED refused publishes: {", ".join((*REFUSED_TWIST, "/clock"))}')

    def test_04_read_topics_are_not_publishable(self, proc_output) -> None:  # noqa: ANN001
        c = self.client
        before = self.inside.count('/igor/ui/verdict')
        c.send(op='advertise', topic='/igor/ui/verdict', type='igor_interfaces/msg/Verdict')
        time.sleep(0.5)
        fake = {'plan_id': 'fake', 'status': 'approved', 'source': 'gate', 'violations': []}
        for _ in range(5):
            c.send(op='publish', topic='/igor/ui/verdict', msg=fake)
            time.sleep(0.1)
        time.sleep(1.0)
        with self.inside.lock:
            new = self.inside.seen.get('/igor/ui/verdict', [])[before:]
        self.assertFalse([v for v in new if v.plan_id == 'fake'], 'a client published a UI mirror')
        proc_output.assertWaitFor(
            'cancelling publish to: /igor/ui/verdict', timeout=5, stream='stderr'
        )
        print('MEASURED publish on allowed read topic /igor/ui/verdict: refused')

    def test_05_raw_topics_are_not_readable(self) -> None:
        c = self.client
        c.send(op='subscribe', topic='/igor/robot_1/odom', type='nav_msgs/msg/Odometry')
        got = c.recv_until(lambda m: m.get('topic') == '/igor/robot_1/odom', 2.0)
        self.assertFalse([m for m in got if m.get('topic') == '/igor/robot_1/odom'])

    def test_06_params_are_refused(self) -> None:
        c = self.client
        for service, args in (
            ('/rosapi/set_param', {'name': '/igor_monitor:use_sim_time', 'value': 'true'}),
            ('/rosapi/get_param', {'name': '/igor_monitor:use_sim_time'}),
        ):
            cid = c.send(op='call_service', service=service, args=args)
            got = c.recv_until(lambda m, cid=cid: m.get('id') == cid, 8.0)
            replies = [m for m in got if m.get('id') == cid]
            self.assertTrue(replies, f'{service}: no reply')
            reply = replies[-1]
            values = reply.get('values')
            refused = reply.get('result') is False or (
                isinstance(values, dict) and values.get('successful') is False
            )
            self.assertTrue(refused, f'{service}: {reply}')
            print(f'MEASURED {service}: refused ({str(values)[:100]})')

    def test_07_no_internal_reader_of_external_topics(self) -> None:
        probe_names = {'allowlist_probe'}
        for topic, _types in self.inside.get_topic_names_and_types():
            readers = {i.node_name for i in self.inside.get_subscriptions_info_by_topic(topic)}
            readers -= probe_names
            if topic in PUBLISHABLE:
                self.assertTrue(readers <= READERS[topic], f'{topic}: {readers}')
            if fnmatch(topic, '/igor/ui/*'):
                self.assertTrue(readers <= {'rosbridge_websocket'}, f'{topic}: {readers}')
