"""Battery percentage scaling (pure, no ROS imports).

Gazebo's LinearBatteryPlugin publishes `percentage` on a 0-100 scale and ros_gz_bridge copies it
unchanged into `sensor_msgs/msg/BatteryState`, whose `percentage` is defined as 0-1. The
leash-bridge feeds `floor(percentage x 100)` into S7 (igor-amr requirement 7.2), so an unscaled
64.0 would read as battery 6400 and S7 would pass every plan. `battery_relay` rescales at the ROS
boundary and drops any reading it cannot trust: a dropped reading goes stale after 2 s and the
bridge then refuses to verify.
"""

from __future__ import annotations

import math

GZ_SUFFIX = 'battery_gz'
ROS_SUFFIX = 'battery'


def scale_percentage(raw: float) -> float | None:
    """Gazebo 0-100 percentage to the ROS 0-1 range; None for a reading outside 0-100."""
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw):
        return None
    if raw < 0.0 or raw > 100.0:
        return None
    return float(raw) / 100.0


def relay_topics(robot: str) -> tuple[str, str]:
    """(bridged Gazebo topic, published ROS topic) for one robot name `robot_<n>`."""
    return f'/igor/{robot}/{GZ_SUFFIX}', f'/igor/{robot}/{ROS_SUFFIX}'
