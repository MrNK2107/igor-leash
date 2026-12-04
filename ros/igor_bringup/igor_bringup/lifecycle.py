"""Which nodes the one nav2_lifecycle_manager brings up, and in what order (pure; igor-amr
requirement 8.2): the monitor first (nothing moves before the runtime leash is active), then
the collision monitors, then the gate, then the executor (nothing is gated before the leash
and the lidar fields are up, and nothing runs before the gate is)."""

from __future__ import annotations

MANAGER = 'igor_lifecycle_manager'
MONITOR = '/igor_monitor'
GATE = '/leash_gate'
EXECUTOR = '/igor_executor'


def managed_nodes(
    *, safety: bool, gate: bool = True, collision_namespaces: list[str] | tuple[str, ...] = ()
) -> list[str]:
    """Absolute node names in activation order. `safety` starts the monitor and the executor,
    `gate` the gate (core.launch.py can run without one); collision monitors live in each full
    robot's namespace (`/igor/robot_<n>/collision_monitor`)."""
    nodes = [MONITOR] if safety else []
    nodes += [f'{ns.rstrip("/")}/collision_monitor' for ns in collision_namespaces]
    if safety and gate:
        nodes.append(GATE)
    if safety:
        nodes.append(EXECUTOR)
    return nodes
