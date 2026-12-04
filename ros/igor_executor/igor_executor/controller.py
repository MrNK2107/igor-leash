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
    # Tuned once in the Gazebo smoke test (igor-ros2 design R3): 1.6 left every 1 m tick about
    # 0.9 s of slow approach, so a 6-tick route took 12.3 s of sim time against a 12 s budget.
    k_distance: float = 2.5
    turn_threshold: float = 0.35
    v_max: float = 1.0
    w_max: float = 1.5
    settle: float = 0.03  # inside this distance the robot holds still
    barrier_tolerance: float = 0.15
    # After the last tick the executor keeps driving to the final cell centres until every robot
    # is this close (or `final_settle_s` passed), so the fleet ends on cell centres.
    final_tolerance: float = 0.05
    final_settle_s: float = 3.0
    # After final_settle_s the plan may end only once every robot that moved is within
    # barrier_tolerance and nearly stopped (a robot still drifting would coast past the
    # tolerance once the executor sends zero). final_settle_max_s is the hard cap (WARN).
    stopped_v: float = 0.02  # m/s
    stopped_w: float = 0.05  # rad/s
    final_settle_max_s: float = 15.0
    # Field-aware approach (found in the first GUI demo run): nav2_collision_monitor picks its
    # protective field from the commanded speed, and a robot heading for a cell next to a rack
    # face sees that face 0.5 m beyond the cell centre. Commanding a speed whose field reaches
    # the face stops the robot for good (it never gets closer, so the command never drops).
    # So the command never exceeds the fastest band whose protective reach (metres ahead of
    # base_link, from the generated collision_monitor.yaml / safetyFields.ts) stays inside the
    # target cell: reach <= distance to the waypoint + 0.5 m - approach_margin.
    # Each entry: (speed cap just under the band's linear_max, the band's protective reach).
    approach_bands: tuple[tuple[float, float], ...] = ((0.29, 0.525), (0.59, 0.66), (1.0, 0.934))
    approach_margin: float = 0.02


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


def approach_cap(dist: float, g: Gains = Gains()) -> float:
    """Fastest speed whose protective field ends inside the target cell (see `Gains`)."""
    room = dist + 0.5 - g.approach_margin
    cap = g.approach_bands[0][0]
    for v_max, reach in g.approach_bands:
        if reach <= room:
            cap = v_max
    return cap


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
    v = min(g.v_max, g.k_distance * dist, approach_cap(dist, g)) * math.cos(err)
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


def final_settle_pending(
    dists: Mapping[str, float],
    speeds: Mapping[str, tuple[float, float]],
    elapsed: float,
    g: Gains = Gains(),
) -> list[str]:
    """Robots (that moved) still blocking the end of the plan; empty means the settle is over.

    `dists` is each moved robot's distance to its final cell centre, `speeds` its (|v|, |w|)
    from odometry (a robot without odometry counts as still moving). Before `final_settle_s`
    every robot must be within `final_tolerance`; after it, within `barrier_tolerance` and
    nearly stopped. The hard cap `final_settle_max_s` is applied by `final_settle_done`.
    """
    pending: list[str] = []
    for robot, dist in dists.items():
        if dist <= g.final_tolerance:
            continue
        if elapsed >= g.final_settle_s and dist <= g.barrier_tolerance:
            v, w = speeds.get(robot, (math.inf, math.inf))
            if abs(v) < g.stopped_v and abs(w) < g.stopped_w:
                continue
        pending.append(robot)
    return pending


def final_settle_done(
    dists: Mapping[str, float],
    speeds: Mapping[str, tuple[float, float]],
    elapsed: float,
    g: Gains = Gains(),
) -> bool:
    """True when the final settle may end (see `final_settle_pending`), or the hard cap passed."""
    return elapsed >= g.final_settle_max_s or not final_settle_pending(dists, speeds, elapsed, g)


@dataclass(frozen=True)
class GatedTick:
    """Waypoints of the robots that move in one tick (robots not listed wait)."""

    moves: Mapping[str, Cell]


def tick_targets(tick: GatedTick, before: Mapping[str, Cell]) -> dict[str, tuple[float, float]]:
    """Cell centres of the robots that really move (a move onto the own cell is a wait)."""
    return {r: cell_center(c) for r, c in tick.moves.items() if before.get(r) != c}
