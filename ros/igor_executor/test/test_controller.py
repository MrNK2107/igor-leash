"""Waypoint controller and tick barrier on a kinematic model (pure; igor-ros2 task 6)."""

from __future__ import annotations

import math
from pathlib import Path

import pytest
import yaml
from igor_executor.controller import (
    Gains,
    GatedTick,
    Pose,
    barrier_ready,
    cell_center,
    command,
    final_settle_done,
    final_settle_pending,
    integrate,
    tick_targets,
    wrap,
)

DT = 0.05  # 20 Hz, as the executor


def drive(
    pose: Pose, target: tuple[float, float], steps: int = 200
) -> tuple[int | None, Pose, float]:
    """Steps until within the barrier tolerance, final pose, max overshoot past the target."""
    g = Gains()
    reached = None
    tx, ty = target
    ux, uy = tx - pose.x, ty - pose.y
    length = math.hypot(ux, uy) or 1.0
    ux, uy = ux / length, uy / length
    overshoot = 0.0
    for i in range(steps):
        v, w = command(pose, target, g)
        assert abs(v) <= g.v_max + 1e-9 and abs(w) <= g.w_max + 1e-9
        pose = integrate(pose, v, w, DT)
        # Distance travelled beyond the target along the approach direction.
        overshoot = max(overshoot, (pose.x - tx) * ux + (pose.y - ty) * uy)
        if reached is None and math.hypot(tx - pose.x, ty - pose.y) <= g.barrier_tolerance:
            reached = i + 1
    return reached, pose, overshoot


@pytest.mark.parametrize(
    ('heading', 'max_steps'),
    # Facing it, or a quarter turn away: < 60 steps. Facing away, the 1.5 rad/s turn alone takes
    # 42 steps, so the bound is looser.
    [(0.0, 60), (math.pi / 2, 60), (-math.pi / 2, 60), (math.pi * 0.99, 80)],
)
def test_one_cell_converges_without_overshoot(heading: float, max_steps: int) -> None:
    start = cell_center((10, 10))
    target = cell_center((11, 10))
    reached, final, overshoot = drive(Pose(*start, heading), target)
    assert reached is not None and reached < max_steps, reached
    assert overshoot < 0.1
    assert math.hypot(final.x - target[0], final.y - target[1]) < 0.05


def test_two_cell_diagonal_converges() -> None:
    reached, final, overshoot = drive(Pose(*cell_center((5, 5)), math.pi / 2), cell_center((6, 4)))
    assert reached is not None and reached < 60
    assert overshoot < 0.1


def test_rotates_in_place_when_heading_error_is_large() -> None:
    v, w = command(Pose(0.5, -0.5, 0.0), (0.5, 0.5))  # target straight "north", facing east
    assert v == 0.0 and w > 0
    v, w = command(Pose(0.5, -0.5, 0.0), (1.5, -0.5))
    assert v > 0 and abs(w) < 1e-9


def test_holds_at_the_waypoint() -> None:
    assert command(Pose(1.5, -0.5, 1.0), (1.5, -0.5)) == (0.0, 0.0)


def test_wrap() -> None:
    assert wrap(3 * math.pi) == pytest.approx(math.pi)
    assert wrap(-math.pi / 2) == pytest.approx(-math.pi / 2)


def test_barrier_waits_for_every_moving_robot() -> None:
    targets = {'robot-1': cell_center((1, 0)), 'robot-2': cell_center((5, 5))}
    poses = {'robot-1': Pose(*cell_center((1, 0)), 0.0), 'robot-2': Pose(5.5, -5.2, 0.0)}
    assert not barrier_ready(targets, poses)  # robot-2 is 0.3 m short
    poses['robot-2'] = Pose(5.5, -5.4, 0.0)
    assert barrier_ready(targets, poses)  # 0.1 m: within 0.15
    assert not barrier_ready(targets, {'robot-1': poses['robot-1']})  # no pose for robot-2
    assert barrier_ready({}, {})  # a tick where everyone waits


def test_tick_targets_skip_waits() -> None:
    tick = GatedTick({'robot-1': (1, 0), 'robot-2': (3, 3)})
    assert tick_targets(tick, {'robot-1': (0, 0), 'robot-2': (3, 3)}) == {
        'robot-1': cell_center((1, 0))
    }


def test_slow_robot_holds_the_fleet() -> None:
    """Two robots, one 3x slower: the barrier never lets the fast one start tick 2 early."""
    g = Gains()
    plan = [
        GatedTick({'fast': (1, 0), 'slow': (1, 2)}),
        GatedTick({'fast': (2, 0), 'slow': (2, 2)}),
    ]
    cells = {'fast': (0, 0), 'slow': (0, 2)}
    poses = {r: Pose(*cell_center(c), 0.0) for r, c in cells.items()}
    k = 0
    for _ in range(400):
        if k == len(plan):
            break
        targets = tick_targets(plan[k], cells)
        for r in poses:
            v, w = command(poses[r], targets[r], g) if r in targets else (0.0, 0.0)
            scale = 1 / 3 if r == 'slow' else 1.0
            poses[r] = integrate(poses[r], v * scale, w * scale, DT)
        # While in tick 1, the fast robot never heads for tick 2's cell.
        if k == 0:
            assert poses['fast'].x < cell_center((1, 0))[0] + 0.1
        if barrier_ready(targets, poses, g.barrier_tolerance):
            cells.update(plan[k].moves)
            k += 1
    assert k == len(plan)


FIELDS = Path(__file__).resolve().parents[2] / 'igor_bringup' / 'config' / 'collision_monitor.yaml'


def test_approach_bands_match_the_generated_protective_fields() -> None:
    doc = yaml.safe_load(FIELDS.read_text(encoding='utf-8'))
    protective = next(iter(doc.values()))['ros__parameters']['ProtectiveField']
    bands = [protective[name] for name in protective['velocity_polygons'] if name != 'reverse']
    assert len(bands) == len(Gains().approach_bands)
    for (cap, reach), band in zip(Gains().approach_bands, bands, strict=True):
        points = yaml.safe_load(band['points'])
        assert reach == pytest.approx(max(p[0] for p in points))
        assert band['linear_min'] <= cap < band['linear_max'] or cap == band['linear_max'] == 1.0


@pytest.mark.parametrize('dist', [0.04, 0.1, 0.15, 0.2, 0.3, 0.43, 0.6, 1.0])
def test_command_never_reaches_past_the_target_cell(dist: float) -> None:
    """A rack face 0.5 m beyond the waypoint stays outside the protective field."""
    v, _w = command(Pose(0.0, 0.0, 0.0), (dist, 0.0))
    g = Gains()
    band_reach = next(reach for cap, reach in g.approach_bands if v <= cap + 1e-9)
    assert band_reach <= dist + 0.5, (dist, v)


STILL = (0.0, 0.0)


def test_final_settle_done_when_everyone_is_within_final_tolerance() -> None:
    dists = {'robot-1': 0.04, 'robot-2': 0.0}
    assert final_settle_done(dists, {}, 0.0)  # tolerance met: speeds do not matter
    assert final_settle_done({}, {}, 0.0)  # nobody moved


def test_final_settle_waits_before_the_settle_time_for_robots_between_5_and_15_cm() -> None:
    dists = {'robot-1': 0.01, 'robot-2': 0.10}
    speeds = {'robot-1': STILL, 'robot-2': STILL}
    assert not final_settle_done(dists, speeds, 1.0)
    assert final_settle_pending(dists, speeds, 1.0) == ['robot-2']


def test_final_settle_after_the_settle_time_needs_a_stopped_robot() -> None:
    dists = {'robot-1': 0.01, 'robot-2': 0.10}
    assert final_settle_done(dists, {'robot-1': STILL, 'robot-2': (0.01, 0.04)}, 3.0)


def test_final_settle_does_not_end_for_a_moving_robot_inside_15_cm() -> None:
    dists = {'robot-1': 0.01, 'robot-2': 0.10}
    for moving in ((0.03, 0.0), (0.0, 0.06), (-0.5, 0.0)):
        speeds = {'robot-1': STILL, 'robot-2': moving}
        assert not final_settle_done(dists, speeds, 3.0)
        assert final_settle_pending(dists, speeds, 3.0) == ['robot-2']
    assert not final_settle_done(dists, {'robot-1': STILL}, 3.0)  # no odometry: not stopped


def test_final_settle_after_the_settle_time_still_rejects_robots_beyond_15_cm() -> None:
    dists = {'robot-1': 0.157}
    assert not final_settle_done(dists, {'robot-1': STILL}, 10.0)


def test_final_settle_hard_cap_ends_it_anyway() -> None:
    dists = {'robot-1': 0.4, 'robot-2': 0.1}
    speeds = {'robot-1': (0.5, 1.0), 'robot-2': (0.2, 0.0)}
    assert not final_settle_done(dists, speeds, Gains.final_settle_max_s - 0.1)
    assert final_settle_done(dists, speeds, Gains.final_settle_max_s)
    assert final_settle_pending(dists, speeds, Gains.final_settle_max_s) == ['robot-1', 'robot-2']
