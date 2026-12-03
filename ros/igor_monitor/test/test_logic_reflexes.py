"""Monitor reflexes: e-stop, bumper, heartbeat latches, verified reset, teleop envelope
(pure; igor-amr task 9)."""

from __future__ import annotations

import math

import pytest
from igor_monitor.logic import SAFE, Latch, Pose, assess, cell_center, teleop_command
from monitor_world import WORLD

HOME = (6, 4)


def at(cell: tuple[int, int], dx: float = 0.0, dy: float = 0.0, yaw: float = 0.0) -> Pose:
    x, y = cell_center(cell)
    return Pose(x + dx, y + dy, yaw)


def run(latch: Latch, **kw) -> bool:
    """One monitor cycle; True when the robot may move."""
    args = {
        'pose': at(HOME),
        'robot': 'robot-4',
        'corridor_cells': frozenset({HOME}),
        'world': WORLD,
        'odom_age_s': 0.02,
    }
    args.update(kw)
    latch.observe(assess(**args))
    return not latch.stopped


@pytest.mark.parametrize(
    ('trigger', 'rule'),
    [
        ({'estop': True}, 'monitor.estop'),
        ({'bumper': True}, 'monitor.bumper'),
        ({'active': True, 'heartbeat_age_s': 0.6}, 'monitor.heartbeat'),
        ({'odom_age_s': 0.7}, 'monitor.watchdog'),
        ({'pose': at(HOME, dx=1.0)}, 'monitor.corridor'),
    ],
)
def test_each_latch_stops_and_stays_stopped(trigger: dict, rule: str) -> None:
    latch = Latch()
    assert run(latch)
    assert not run(latch, **trigger)
    assert latch.rule == rule
    # The cause goes away: still stopped.
    for _ in range(5):
        assert not run(latch)


def test_bumper_message() -> None:
    found = assess(
        pose=at((6, 1)),
        robot='robot-4',
        corridor_cells=frozenset({(6, 1)}),
        world=WORLD,
        odom_age_s=0.0,
        bumper=True,
    )
    assert found.message == "Robot 4's bumper touched something near Aisle C and it was stopped."


def test_order_estop_first() -> None:
    found = assess(
        pose=None,
        robot='robot-4',
        corridor_cells=frozenset(),
        world=WORLD,
        odom_age_s=None,
        estop=True,
        bumper=True,
    )
    assert found.rule == 'monitor.estop'


def test_heartbeat_old_while_active_stops_while_idle_does_not() -> None:
    assert not run(Latch(), active=True, heartbeat_age_s=0.6)
    assert not run(Latch(), active=True, heartbeat_age_s=None)
    assert run(Latch(), active=True, heartbeat_age_s=0.4)
    assert run(Latch(), active=False, heartbeat_age_s=0.6)
    assert run(Latch(), active=False, heartbeat_age_s=None)


def test_gated_plan_clears_monitor_stops_but_not_reset_latches() -> None:
    corridor_stop = Latch()
    run(corridor_stop, pose=at(HOME, dx=1.0))
    corridor_stop.on_gated_plan()
    assert not corridor_stop.stopped
    for trigger in ({'estop': True}, {'bumper': True}):
        latch = Latch()
        run(latch, **trigger)
        latch.on_gated_plan()
        assert latch.stopped


def test_reset_clears_estop_and_bumper_when_safe() -> None:
    latch = Latch(bumper=True)
    run(latch, bumper=True)
    assert latch.on_reset(at(HOME), 'robot-4', WORLD) == SAFE
    assert not latch.stopped and not latch.bumper
    assert run(latch, bumper=latch.bumper)


def test_reset_clears_a_heartbeat_stop_only_while_the_heartbeat_is_back() -> None:
    """Teleop has no gated plan to clear a monitor stop, so a signed reset with a reason does
    (found in the Gazebo demo: teleop is active from launch, before the bridge's heartbeat
    starts). The cause is assessed again at once: with the heartbeat still lost it re-latches."""
    latch = Latch()
    assert not run(latch, active=True, heartbeat_age_s=None)
    assert latch.on_reset(at(HOME), 'robot-4', WORLD) == SAFE
    assert not latch.stopped
    assert not run(latch, active=True, heartbeat_age_s=0.9)  # still lost: stopped again
    assert latch.on_reset(at(HOME), 'robot-4', WORLD) == SAFE
    assert run(latch, active=True, heartbeat_age_s=0.1)  # heartbeat back: moves


def test_reset_while_unsafe_is_refused() -> None:
    latch = Latch()
    run(latch, estop=True)
    # The footprint touches the no-go cell (4, 1).
    refusal = latch.on_reset(at((4, 2), dy=0.25), 'robot-4', WORLD)
    assert refusal.rule == 'estop.reset' and 'no-go' in refusal.message
    assert latch.stopped
    refusal = latch.on_reset(None, 'robot-4', WORLD)
    assert refusal.rule == 'estop.reset'


def test_teleop_is_clamped() -> None:
    t = teleop_command(at(HOME, yaw=math.pi), 0.8, 2.0, 'robot-1', WORLD)
    assert t.stop.ok and t.v == 0.5 and t.w == 1.0
    t = teleop_command(at(HOME, yaw=math.pi), -0.8, -2.0, 'robot-1', WORLD)
    assert t.v == -0.5 and t.w == -1.0


def test_teleop_heading_for_a_no_go_cell_stops() -> None:
    # The no-go cell (4, 1) has its lower edge at map y = -2. Facing north (+y), at 0.5 m/s the
    # disc 0.25 s ahead is 0.125 m further: with a 0.1 m gap it would overlap, so it stops.
    x, _ = cell_center((4, 2))
    pose = Pose(x, -2.0 - 0.3 - 0.1, math.pi / 2)
    t = teleop_command(pose, 0.8, 0.0, 'robot-1', WORLD)
    assert t.stop.rule == 'S1' and (t.v, t.w) == (0.0, 0.0)
    assert t.stop.message == (
        'Robot 1 stopped short of the dock edge: manual control cannot enter a no-go zone.'
    )
    # The 0.125 m projection plus the 0.10 m braking margin: a 0.2 m gap now stops too (in
    # Gazebo the robot travelled 0.157 m after the trigger), a 0.3 m gap is still clear.
    near = teleop_command(Pose(x, -2.0 - 0.3 - 0.2, math.pi / 2), 0.5, 0.0, 'robot-1', WORLD)
    assert near.stop.rule == 'S1'
    clear = teleop_command(Pose(x, -2.0 - 0.3 - 0.3, math.pi / 2), 0.5, 0.0, 'robot-1', WORLD)
    assert clear.stop.ok
    # Driving away from it is allowed.
    away = teleop_command(Pose(pose.x, pose.y, -math.pi / 2), 0.5, 0.0, 'robot-1', WORLD)
    assert away.stop.ok and away.v == 0.5


def test_teleop_toward_human_rack_and_wall() -> None:
    # Human cell (2, 3) to the west of (3, 3); rack (5, 3) to the east; wall at x = 8.
    x, y = cell_center((3, 3))
    assert teleop_command(Pose(x - 0.1, y, math.pi), 0.5, 0, 'robot-1', WORLD).stop.rule == 'S6'
    assert teleop_command(Pose(x + 1.1, y, 0.0), 0.5, 0, 'robot-1', WORLD).stop.rule == 'S4'
    wx, wy = cell_center((7, 0))
    assert teleop_command(Pose(wx + 0.11, wy, 0.0), 0.5, 0, 'robot-1', WORLD).stop.rule == 'S4'


def test_teleop_nan_stops() -> None:
    assert not teleop_command(at(HOME), math.nan, 0.0, 'robot-1', WORLD).stop.ok
