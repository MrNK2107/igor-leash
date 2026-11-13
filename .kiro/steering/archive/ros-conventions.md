# ARCHIVED: ROS 2 conventions (cut from scope Nov 13 2026)

Not active steering. Kept for history only. ROS 2 / rosbridge is not part of the Skeleton Crew entry.

- Namespace per robot: `/igor/robot_<n>`; topics `cmd_vel`, `odom`, `goal_pose`.
- Frames: `map` world frame; `base_link` per robot. Grid cell (x, y) -> metric (x + 0.5, y + 0.5).
- Transport: rosbridge websocket with roslibjs.
