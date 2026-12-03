"""battery_relay: rescale Gazebo battery readings to the sensor_msgs 0-1 percentage.

Subscribes `/igor/robot_<n>/battery_gz` (the bridged Gazebo topic, remapped in sim.launch.py) and
publishes `/igor/robot_<n>/battery` for every robot in the `robots` parameter. One node serves
the whole fleet to keep memory down. Readings outside 0-100 are dropped (see battery.py).
"""

from __future__ import annotations

import copy

import rclpy
from rclpy.node import Node
from sensor_msgs.msg import BatteryState

from igor_bringup.battery import relay_topics, scale_percentage


class BatteryRelay(Node):
    def __init__(self) -> None:
        super().__init__('battery_relay')
        robots = self.declare_parameter('robots', ['']).get_parameter_value().string_array_value
        robots = [name for name in robots if name]
        if not robots:
            raise RuntimeError('battery_relay: parameter "robots" is empty')
        self._keep = []
        for robot in robots:
            source, target = relay_topics(robot)
            publisher = self.create_publisher(BatteryState, target, 10)
            self._keep.append(
                self.create_subscription(
                    BatteryState,
                    source,
                    lambda msg, pub=publisher, name=robot: self._relay(msg, pub, name),
                    10,
                )
            )
        self.get_logger().info(f'relaying battery for {", ".join(robots)}')

    def _relay(self, msg: BatteryState, publisher, robot: str) -> None:
        scaled = scale_percentage(msg.percentage)
        if scaled is None:
            self.get_logger().warning(
                f'{robot}: dropped battery reading with percentage {msg.percentage!r}',
                throttle_duration_sec=5.0,
            )
            return
        out = copy.copy(msg)
        out.percentage = scaled
        publisher.publish(out)


def main() -> None:
    rclpy.init()
    node = BatteryRelay()
    try:
        rclpy.spin(node)
    except KeyboardInterrupt:
        pass
    finally:
        node.destroy_node()
        if rclpy.ok():
            rclpy.shutdown()


if __name__ == '__main__':
    main()
