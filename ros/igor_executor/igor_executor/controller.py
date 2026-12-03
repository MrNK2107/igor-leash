"""Waypoint follower and tick barrier (pure, no ROS; igor-ros2 requirement 5, design 7.2).

A unicycle controller drives one robot to its tick waypoint (a cell centre in `map`): it turns
in place while the heading error exceeds 0.35 rad, otherwise drives with proportional heading
correction, at most 1.0 m/s and 1.5 rad/s, slowing down near the waypoint so it does not
overshoot. The tick barrier advances only when every robot that moves in the tick is within
0.15 m of its waypoint, so robots follow the cell order the verifier checked.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass

from igor_gate.world import cell_center

Cell = tuple[int, int]


@dataclass(frozen=True)
class Gains:
    k_heading: float = 2.5
    k_distance: float = 1.6
    turn_threshold: float = 0.35
    v_max: float = 1.0
    w_max: float = 1.5
    settle: float = 0.03  # inside this distance the robot holds still
    barrier_tolerance: float = 0.15


@dataclass(frozen=True)
class Pose:
    x: float
    y: float
    yaw: float


def wrap(angle: float) -> float:
    """Angle in (-pi, pi]."""
    a = math.fmod(angle + math.pi, 2 * math.pi)
    if a <= 0:
        a += 2 * math.pi
    return a - math.pi


def command(pose: Pose, target: tuple[float, float], g: Gains = Gains()) -> tuple[float, float]:
    """(v, w) towards `target`."""
    dx, dy = target[0] - pose.x, target[1] - pose.y
    dist = math.hypot(dx, dy)
    if dist < g.settle:
        return (0.0, 0.0)
    err = wrap(math.atan2(dy, dx) - pose.yaw)
    w = max(-g.w_max, min(g.w_max, g.k_heading * err))
    if abs(err) > g.turn_threshold:
        return (0.0, w)
    v = min(g.v_max, g.k_distance * dist) * math.cos(err)
    return (max(0.0, v), w)


def integrate(pose: Pose, v: float, w: float, dt: float) -> Pose:
    """Exact unicycle step (used by the fake robots and the tests)."""
    if abs(w) < 1e-9:
        return Pose(
            pose.x + v * dt * math.cos(pose.yaw), pose.y + v * dt * math.sin(pose.yaw), pose.yaw
        )
    yaw = pose.yaw + w * dt
    r = v / w
    return Pose(
        pose.x + r * (math.sin(yaw) - math.sin(pose.yaw)),
        pose.y - r * (math.cos(yaw) - math.cos(pose.yaw)),
        wrap(yaw),
    )


def barrier_ready(
    targets: Mapping[str, tuple[float, float]],
    poses: Mapping[str, Pose],
    tol: float = Gains.barrier_tolerance,
) -> bool:
    """True when every robot that moves in the tick is within `tol` of its waypoint."""
    for robot, (tx, ty) in targets.items():
        pose = poses.get(robot)
        if pose is None or math.hypot(tx - pose.x, ty - pose.y) > tol:
            return False
    return True


@dataclass(frozen=True)
class GatedTick:
    """Waypoints of the robots that move in one tick (robots not listed wait)."""

    moves: Mapping[str, Cell]


def tick_targets(tick: GatedTick, before: Mapping[str, Cell]) -> dict[str, tuple[float, float]]:
    """Cell centres of the robots that really move (a move onto the own cell is a wait)."""
    return {r: cell_center(c) for r, c in tick.moves.items() if before.get(r) != c}
