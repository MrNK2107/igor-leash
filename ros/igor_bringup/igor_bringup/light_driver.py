"""igor_light_driver: /igor/robot_<n>/light -> the tower light in Gazebo (igor-amr task 16).

At start it waits for the world's services, checks `gz service -l` for
`/world/igor_<map>/visual_config`, and reads every robot's lens visual id from the scene info.
It then sets the lens material once per light state change (`visual_config`), or uses the
`/marker` fallback when `visual_config` is missing, and logs which method it used:
"light robot_1 red via visual_config". It only paints: it never touches motion.
"""

from __future__ import annotations

import queue
import subprocess
import threading
import time

import rclpy
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy

from igor_interfaces.msg import LightState

from .lights_gz import accepted, find_visual_ids, marker_request, visual_request

LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)
TIMEOUT_MS = 3000


def _gz(args: list[str], timeout_s: float = 10.0) -> str:
    try:
        out = subprocess.run(
            ['gz', *args], capture_output=True, text=True, timeout=timeout_s, check=False
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return f'error: {exc}'
    return out.stdout + out.stderr


class LightDriver(Node):
    def __init__(self) -> None:
        super().__init__('igor_light_driver')
        map_id = self.declare_parameter('map', 'fulfilment').value
        robots = self.declare_parameter('robots', ['']).get_parameter_value().string_array_value
        self.world = f'igor_{map_id}'
        self.robots = [r for r in robots if r]
        self.method: str | None = None
        self.ids: dict[str, int] = {}
        self.shown: dict[str, str] = {}
        self.jobs: queue.Queue[tuple[str, str]] = queue.Queue()
        for robot in self.robots:
            self.create_subscription(
                LightState,
                f'/igor/{robot}/light',
                lambda m, r=robot: self.on_light(r, m),
                LATCHED,
            )
        self.worker = threading.Thread(target=self.run, daemon=True)
        self.worker.start()

    def on_light(self, robot: str, msg: LightState) -> None:
        self.jobs.put((robot, msg.state))

    # -- worker thread: gz calls never block the executor ------------------------------------

    def probe(self) -> None:
        service = f'/world/{self.world}/visual_config'
        deadline = time.monotonic() + 120.0
        listing = ''
        while time.monotonic() < deadline:
            listing = _gz(['service', '-l'])
            if f'/world/{self.world}/scene/info' in listing:
                break
            time.sleep(2.0)
        if service not in listing:
            self.method = 'marker'
            self.get_logger().warning(f'{service} not offered; tower lights use /marker')
            return
        # Robots are spawned one per second after Gazebo starts: wait until all lenses exist.
        while time.monotonic() < deadline:
            scene = _gz(
                [
                    'service',
                    '-s',
                    f'/world/{self.world}/scene/info',
                    '--reqtype',
                    'gz.msgs.Empty',
                    '--reptype',
                    'gz.msgs.Scene',
                    '--timeout',
                    '10000',
                    '--req',
                    '',
                ],  # fmt: skip
                timeout_s=20.0,
            )
            self.ids = find_visual_ids(scene)
            if all(r in self.ids for r in self.robots):
                break
            time.sleep(2.0)
        missing = [r for r in self.robots if r not in self.ids]
        self.method = 'visual_config' if not missing else 'marker'
        self.get_logger().info(
            f'tower lights via {self.method}'
            + (f' (no lens visual found for {", ".join(missing)})' if missing else '')
        )

    def show(self, robot: str, state: str) -> None:
        if self.method == 'visual_config':
            req = visual_request(self.ids[robot], state)
            service, reqtype, reptype = (
                f'/world/{self.world}/visual_config',
                'gz.msgs.Visual',
                'gz.msgs.Boolean',
            )
        else:
            index = self.robots.index(robot) + 1
            req = marker_request(robot, index, state)
            service, reqtype, reptype = '/marker', 'gz.msgs.Marker', 'gz.msgs.Boolean'
        reply = _gz(
            ['service', '-s', service, '--reqtype', reqtype, '--reptype', reptype,
             '--timeout', str(TIMEOUT_MS), '--req', req],
        )  # fmt: skip
        ok = accepted(reply)
        log = self.get_logger().info if ok else self.get_logger().warning
        log(
            f'light {robot} {state} via {self.method}' + ('' if ok else f' failed: {reply.strip()}')
        )

    def run(self) -> None:
        self.probe()
        while rclpy.ok():
            try:
                robot, state = self.jobs.get(timeout=0.5)
            except queue.Empty:
                continue
            # Only the latest state per robot matters: drain queued updates first.
            latest = {robot: state}
            while not self.jobs.empty():
                r, s = self.jobs.get_nowait()
                latest[r] = s
            for r, s in latest.items():
                if self.shown.get(r) != s and r in self.robots:
                    self.show(r, s)
                    self.shown[r] = s


def main() -> None:
    rclpy.init()
    node = LightDriver()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
