"""Gazebo service requests used by the smoke test and the demo (pure builders + one runner).

They stand in for things that happen to a real warehouse, never for robot commands: a pallet
dropped in an aisle (`create` / `remove` a static box) and a robot pushed by hand (`set_pose`).
Robot motion always goes executor -> monitor -> (collision monitor) -> Gazebo.
"""

from __future__ import annotations

import math
import subprocess

TIMEOUT_MS = 5000


def world_name(map_id: str) -> str:
    return f'igor_{map_id}'


def box_sdf(name: str, size: tuple[float, float, float]) -> str:
    """A static box with a collision and a visual (the lidar renders visuals)."""
    sx, sy, sz = size
    geometry = f'<geometry><box><size>{sx} {sy} {sz}</size></box></geometry>'
    material = (
        '<material><ambient>0.55 0.38 0.2 1</ambient><diffuse>0.55 0.38 0.2 1</diffuse></material>'
    )
    return (
        f"<?xml version='1.0'?><sdf version='1.9'><model name='{name}'><static>true</static>"
        f"<link name='body'><collision name='c'>{geometry}</collision>"
        f"<visual name='v'>{geometry}{material}</visual></link></model></sdf>"
    )


def spawn_box_request(
    name: str, x: float, y: float, size: tuple[float, float, float] = (0.8, 0.8, 0.6)
) -> str:
    """gz.msgs.EntityFactory text for a box standing on the floor at map (x, y)."""
    return (
        f'name: "{name}" allow_renaming: false sdf: "{box_sdf(name, size)}" '
        f'pose: {{position: {{x: {x:.3f} y: {y:.3f} z: {size[2] / 2:.3f}}}}}'
    )


def remove_request(name: str) -> str:
    """gz.msgs.Entity text that removes a model by name (type 2 = MODEL)."""
    return f'name: "{name}" type: MODEL'


def set_pose_request(name: str, x: float, y: float, yaw: float, z: float = 0.02) -> str:
    """gz.msgs.Pose text that puts a model at map (x, y) with heading `yaw`."""
    qz, qw = math.sin(yaw / 2), math.cos(yaw / 2)
    return (
        f'name: "{name}" position: {{x: {x:.4f} y: {y:.4f} z: {z:.3f}}} '
        f'orientation: {{x: 0 y: 0 z: {qz:.6f} w: {qw:.6f}}}'
    )


SERVICES = {
    'create': ('gz.msgs.EntityFactory', 'gz.msgs.Boolean'),
    'remove': ('gz.msgs.Entity', 'gz.msgs.Boolean'),
    'set_pose': ('gz.msgs.Pose', 'gz.msgs.Boolean'),
}


def call(map_id: str, service: str, request: str, timeout_s: float = 15.0) -> bool:
    """Run one `gz service` call on the world; True when Gazebo answered `data: true`."""
    reqtype, reptype = SERVICES[service]
    cmd = [
        'gz', 'service', '-s', f'/world/{world_name(map_id)}/{service}',
        '--reqtype', reqtype, '--reptype', reptype,
        '--timeout', str(TIMEOUT_MS), '--req', request,
    ]  # fmt: skip
    try:
        out = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout_s, check=False)
    except (OSError, subprocess.TimeoutExpired):
        return False
    return 'data: true' in out.stdout
