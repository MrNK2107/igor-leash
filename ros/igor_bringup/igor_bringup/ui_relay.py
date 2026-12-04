"""igor_ui_relay: read-only mirrors for external clients under /igor/ui/** (igor-amr task 17).

rosbridge lets clients subscribe to /igor/ui/** only (config/rosbridge.yaml), and no internal node
reads /igor/ui/**, so whatever a client does there cannot reach a robot. This node is the only
publisher of every mirror:

  /igor/ui/clock (10 Hz), world_hash, verdict, violations, executor_status, estop (latched
  where the source is), dynamic_zones (latched), lifecycle (2 Hz JSON), events (JSON per
  verdict, violation, e-stop change), frame (10 Hz JSON, frame.py), and per robot odom and
  joint_states (10 Hz), battery (1 Hz, original
  stamp), light (latched), scan (full robots, 5 Hz, every 3rd beam).

Lifecycle: a node offering `<node>/get_state` reports its lifecycle state; a plain node that is
running reports `active` (it always acts), a missing one `absent`.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import rclpy
import yaml
from ament_index_python.packages import get_package_share_directory
from lifecycle_msgs.srv import GetState
from nav_msgs.msg import Odometry
from rclpy.executors import ExternalShutdownException
from rclpy.node import Node
from rclpy.qos import DurabilityPolicy, QoSProfile, ReliabilityPolicy, qos_profile_sensor_data
from rosgraph_msgs.msg import Clock
from sensor_msgs.msg import BatteryState, JointState, LaserScan
from std_msgs.msg import String

from igor_interfaces.msg import EStop, LightState, RobotState, Verdict, Violation

from .collision import band_of, speed_bands
from .frame import RobotSnap, build_frame, decimate_ranges

LATCHED = QoSProfile(
    depth=1, reliability=ReliabilityPolicy.RELIABLE, durability=DurabilityPolicy.TRANSIENT_LOCAL
)
RELIABLE_10 = QoSProfile(depth=10, reliability=ReliabilityPolicy.RELIABLE)
SAFETY_NODES = ('leash_gate', 'igor_executor', 'igor_monitor')
SCAN_EVERY = 3
FRAME_SCAN_EVERY = 2


def yaw_of(q) -> float:  # noqa: ANN001 - geometry_msgs/Quaternion
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


class Robot:
    def __init__(self, name: str, full: bool) -> None:
        self.name = name
        self.id = name.replace('_', '-')
        self.full = full
        self.odom: Odometry | None = None
        self.joints: JointState | None = None
        self.battery: BatteryState | None = None
        self.scan: LaserScan | None = None
        self.light = ''
        self.status = ''


class UiRelay(Node):
    def __init__(self) -> None:
        super().__init__('igor_ui_relay')
        names = self.declare_parameter('robots', ['']).get_parameter_value().string_array_value
        full = self.declare_parameter('full_robots', ['']).get_parameter_value().string_array_value
        fields = (
            Path(get_package_share_directory('igor_bringup')) / 'config' / 'collision_monitor.yaml'
        )
        self.bands = speed_bands(yaml.safe_load(fields.read_text(encoding='utf-8')))
        self.robots = [Robot(n, n in full) for n in names if n]
        self.frames = 0
        self.estop_engaged: bool | None = None
        self.lifecycle: dict[str, str] = {n: 'absent' for n in SAFETY_NODES}
        self.managed: dict[str, bool] = {n: False for n in SAFETY_NODES}
        self.state_clients = {
            n: self.create_client(GetState, f'/{n}/get_state') for n in SAFETY_NODES
        }

        pub = self.create_publisher
        self.clock_pub = pub(Clock, '/igor/ui/clock', 10)
        self.events_pub = pub(String, '/igor/ui/events', RELIABLE_10)
        self.frame_pub = pub(String, '/igor/ui/frame', 10)
        self.lifecycle_pub = pub(String, '/igor/ui/lifecycle', 10)
        hash_pub = pub(String, '/igor/ui/world_hash', LATCHED)
        status_pub = pub(String, '/igor/ui/executor_status', LATCHED)
        verdict_pub = pub(Verdict, '/igor/ui/verdict', RELIABLE_10)
        violation_pub = pub(Violation, '/igor/ui/violations', RELIABLE_10)
        estop_pub = pub(EStop, '/igor/ui/estop', LATCHED)
        zones_pub = pub(String, '/igor/ui/dynamic_zones', LATCHED)

        sub = self.create_subscription
        sub(String, '/igor/world_hash', hash_pub.publish, LATCHED)
        sub(String, '/igor/executor_status', status_pub.publish, LATCHED)
        sub(
            Verdict,
            '/igor/verdict',
            lambda m: (verdict_pub.publish(m), self.on_verdict(m)),
            RELIABLE_10,
        )
        sub(
            Violation,
            '/igor/violations',
            lambda m: (violation_pub.publish(m), self.on_violation(m)),
            RELIABLE_10,
        )
        # igor_perception's person zones (igor-amr 14.1), mirrored read-only.
        sub(String, '/igor/dynamic_zones', zones_pub.publish, LATCHED)
        sub(EStop, '/igor/estop', lambda m: (estop_pub.publish(m), self.on_estop(m)), LATCHED)

        self.odom_pubs, self.joint_pubs, self.battery_pubs, self.scan_pubs = {}, {}, {}, {}
        for r in self.robots:
            ns, ui = f'/igor/{r.name}', f'/igor/ui/{r.name}'
            self.odom_pubs[r.name] = pub(Odometry, f'{ui}/odom', 10)
            self.joint_pubs[r.name] = pub(JointState, f'{ui}/joint_states', 10)
            self.battery_pubs[r.name] = pub(BatteryState, f'{ui}/battery', 10)
            light_pub = pub(LightState, f'{ui}/light', LATCHED)
            sensor = qos_profile_sensor_data
            sub(Odometry, f'{ns}/odom', lambda m, r=r: setattr(r, 'odom', m), sensor)
            sub(JointState, f'{ns}/joint_states', lambda m, r=r: setattr(r, 'joints', m), sensor)
            sub(BatteryState, f'{ns}/battery', lambda m, r=r: self.on_battery(r, m), sensor)
            sub(RobotState, f'{ns}/state', lambda m, r=r: setattr(r, 'status', m.status), sensor)
            sub(
                LightState,
                f'{ns}/light',
                lambda m, r=r, p=light_pub: (p.publish(m), setattr(r, 'light', m.state)),
                LATCHED,
            )
            if r.full:
                self.scan_pubs[r.name] = pub(LaserScan, f'{ui}/scan', 10)
                sub(LaserScan, f'{ns}/scan', lambda m, r=r: setattr(r, 'scan', m), sensor)

        self.create_timer(0.1, self.tick_10hz)
        self.create_timer(0.2, self.tick_scans)
        self.create_timer(1.0, self.tick_battery)
        self.create_timer(0.5, self.tick_lifecycle)
        self.get_logger().info(
            f'igor_ui_relay mirroring {len(self.robots)} robots under /igor/ui '
            f'(scans: {", ".join(self.scan_pubs) or "none"})'
        )

    def now_ms(self) -> int:
        return self.get_clock().now().nanoseconds // 1_000_000

    def on_battery(self, r: Robot, m: BatteryState) -> None:
        # Stamped with the time the relay received it (sim time): the bridge judges freshness
        # by this stamp, whatever the Gazebo plugin put in its own header.
        m.header.stamp = self.get_clock().now().to_msg()
        r.battery = m

    # -- events -------------------------------------------------------------------------------

    def event(self, kind: str, **fields: object) -> None:
        doc = {'t': self.now_ms(), 'kind': kind, **fields}
        self.events_pub.publish(String(data=json.dumps(doc, separators=(',', ':'))))

    @staticmethod
    def _violation(v: Violation) -> dict[str, object]:
        return {'rule': v.rule, 'message': v.message, 'step': int(v.step), 'subject': v.subject}

    def on_verdict(self, m: Verdict) -> None:
        p = m.proofs
        # `rules`: the ids the bridge's Leash checked, from the signed body (absent when the
        # gate could not read one, e.g. a forged signature): the console never ticks a rule
        # nobody checked.
        extra = {'rules': list(m.leash_rules)} if len(m.leash_rules) > 0 else {}
        self.event(
            'verdict',
            plan_id=m.plan_id,
            status=m.status,
            source=m.source,
            violations=[self._violation(v) for v in m.violations],
            proofs={'status': p.status, 'checked': int(p.checked), 'proved': int(p.proved),
                    'ms': int(p.ms), 'z3_version': p.z3_version},
            **extra,
        )  # fmt: skip

    def on_violation(self, m: Violation) -> None:
        self.event('violation', **self._violation(m))

    def on_estop(self, m: EStop) -> None:
        if self.estop_engaged != m.engaged:
            self.estop_engaged = m.engaged
            self.event('estop', engaged=m.engaged, reason=m.reason, source=m.source)

    # -- timers -------------------------------------------------------------------------------

    def snap(self, r: Robot) -> RobotSnap | None:
        if r.odom is None:
            return None
        pose = r.odom.pose.pose
        vx = r.odom.twist.twist.linear.x
        joints = dict(zip(r.joints.name, r.joints.position, strict=False)) if r.joints else {}
        battery = -1
        if r.battery is not None and math.isfinite(r.battery.percentage):
            battery = max(0, min(100, round(r.battery.percentage * 100)))
        return RobotSnap(
            id=r.id,
            x=pose.position.x,
            y=pose.position.y,
            yaw=yaw_of(pose.orientation),
            vx=vx,
            wheel_left=joints.get('left_wheel_joint', 0.0),
            wheel_right=joints.get('right_wheel_joint', 0.0),
            lift=joints.get('lift_joint', 0.0),
            light=r.light,
            band=band_of(vx, self.bands) if r.full else '',
            battery=battery,
            status=r.status,
        )

    def tick_10hz(self) -> None:
        clock = Clock()
        clock.clock = self.get_clock().now().to_msg()
        self.clock_pub.publish(clock)
        for r in self.robots:
            if r.odom is not None:
                self.odom_pubs[r.name].publish(r.odom)
            if r.joints is not None:
                self.joint_pubs[r.name].publish(r.joints)
        self.frames += 1
        scans = None
        if self.frames % FRAME_SCAN_EVERY == 0:
            scans = {
                r.id: decimate_ranges(r.scan.ranges, SCAN_EVERY, r.scan.range_max)
                for r in self.robots
                if r.full and r.scan is not None
            }
        snaps = [s for s in (self.snap(r) for r in self.robots) if s is not None]
        self.frame_pub.publish(String(data=build_frame(self.now_ms(), snaps, scans)))

    def tick_scans(self) -> None:
        for r in self.robots:
            if not r.full or r.scan is None:
                continue
            m = r.scan
            out = LaserScan()
            out.header = m.header
            out.angle_min = m.angle_min
            out.angle_increment = m.angle_increment * SCAN_EVERY
            out.ranges = list(m.ranges)[::SCAN_EVERY]
            out.angle_max = m.angle_min + out.angle_increment * max(0, len(out.ranges) - 1)
            out.time_increment = m.time_increment * SCAN_EVERY
            out.scan_time, out.range_min, out.range_max = m.scan_time, m.range_min, m.range_max
            self.scan_pubs[r.name].publish(out)

    def tick_battery(self) -> None:
        for r in self.robots:
            if r.battery is not None:
                self.battery_pubs[r.name].publish(r.battery)

    def tick_lifecycle(self) -> None:
        present = {name for name, _ns in self.get_node_names_and_namespaces()}
        for node, client in self.state_clients.items():
            if client.service_is_ready():
                self.managed[node] = True
                future = client.call_async(GetState.Request())
                future.add_done_callback(lambda f, n=node: self._got_state(n, f))
            else:
                self.managed[node] = False
                self.lifecycle[node] = 'active' if node in present else 'absent'
        doc = {'t': self.now_ms(), 'nodes': self.lifecycle, 'managed': self.managed}
        self.lifecycle_pub.publish(String(data=json.dumps(doc, separators=(',', ':'))))

    def _got_state(self, node: str, future) -> None:  # noqa: ANN001 - rclpy Future
        result = future.result()
        if result is not None:
            self.lifecycle[node] = result.current_state.label


def main() -> None:
    rclpy.init()
    node = UiRelay()
    try:
        rclpy.spin(node)
    except (KeyboardInterrupt, ExternalShutdownException):
        pass
    finally:
        node.destroy_node()
        rclpy.try_shutdown()
