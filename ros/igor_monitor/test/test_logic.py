"""Monitor decisions: corridor, footprint, watchdog (pure; igor-ros2 task 7)."""

from __future__ import annotations

import json
from pathlib import Path

import yaml
from igor_monitor.logic import (
    Pose,
    assess,
    cell_center,
    corridor,
    footprint_cells,
    monitor_world,
    plan_corridors,
    square_distance,
    swept,
    to_cell,
)
from monitor_world import WORLD

REPO = Path(__file__).resolve().parents[3]


def at(cell: tuple[int, int], dx: float = 0.0, dy: float = 0.0) -> Pose:
    x, y = cell_center(cell)
    return Pose(x + dx, y + dy)


def check(pose: Pose | None, cells, **kw):
    args = {
        'robot': 'robot-1',
        'corridor_cells': frozenset(cells),
        'world': WORLD,
        'odom_age_s': 0.05,
    }
    args.update(kw)
    return assess(pose=pose, **args)


def test_frames_match_the_exporter() -> None:
    spawn = yaml.safe_load(
        (REPO / 'ros/igor_gazebo/config/fulfilment.night-pick.robots.yaml').read_text('utf-8')
    )['robots']
    for r in spawn:
        assert cell_center(tuple(r['cell'])) == (r['x'], r['y'])
        assert to_cell(r['x'], r['y']) == tuple(r['cell'])


def test_square_distance() -> None:
    assert square_distance(0.5, -0.5, (0, 0)) == 0
    assert abs(square_distance(0.5, -0.5, (1, 0)) - 0.5) < 1e-12
    assert set(footprint_cells(0.5, -0.5)) == {(0, 0)}
    assert set(footprint_cells(0.75, -0.5)) == {(0, 0), (1, 0)}


def test_inside_corridor_is_ok() -> None:
    cells = {(0, 2), (1, 2), (2, 2)}
    assert check(at((1, 2)), cells).ok
    assert check(at((1, 2), dy=0.3), cells).ok  # 0.3 m off the line: inside the 0.35 m band


def test_far_off_corridor_is_stopped() -> None:
    cells = {(6, 2), (7, 2)}
    # 0.4 m outside the corridor's edge: centre 0.9 m below the row's centre line.
    found = check(at((6, 2), dy=-0.9), cells)
    assert found.rule == 'monitor.corridor'
    assert 'Robot 1 left its approved corridor near Aisle C' in found.message


def test_footprint_touching_a_no_go_cell_is_s1() -> None:
    # Centre in (4, 2), 0.25 m from the no-go cell (4, 1) above: the 0.3 m disc overlaps it.
    found = check(at((4, 2), dy=0.25), {(4, 2), (4, 1)})
    assert found.rule == 'S1' and 'the dock edge' in found.message and 'no-go' in found.message
    # 0.5 m away (cell centre) is clear.
    assert check(at((4, 2)), {(4, 2)}).ok


def test_human_cell_outside_the_corridor_is_s6() -> None:
    found = check(at((1, 2), dy=-0.25), {(1, 2)})
    assert found.rule == 'S6' and 'the walkway' in found.message
    # The same overlap is allowed when the gated plan's corridor contains that human cell.
    assert check(at((1, 2), dy=-0.25), {(1, 2), (1, 3)}).ok


def test_stale_odometry_is_the_watchdog() -> None:
    assert check(at((0, 0)), {(0, 0)}, odom_age_s=0.6).rule == 'monitor.watchdog'
    assert check(at((0, 0)), {(0, 0)}, odom_age_s=0.4).ok
    assert check(None, {(0, 0)}, odom_age_s=None).rule == 'monitor.watchdog'


def test_no_plan_means_the_current_cell() -> None:
    rest = (6, 4)
    cells = corridor(None, rest)
    assert cells == frozenset({rest})
    assert check(at(rest, dx=0.3), cells).ok
    assert check(at(rest, dx=0.9), cells).rule == 'monitor.corridor'
    planned = frozenset({(6, 4), (7, 4)})
    assert corridor(planned, rest) == planned


def test_plan_corridor_is_every_swept_cell() -> None:
    assert swept((0, 0), (2, 1)) == [(0, 0), (1, 0), (2, 0), (2, 1)]
    c = plan_corridors(
        ['robot-1', 'robot-2'],
        {'robot-1': (0, 0), 'robot-2': (7, 4)},
        [[('robot-1', (2, 0))], [('robot-1', (2, 2))]],
    )
    assert c['robot-1'] == {(0, 0), (1, 0), (2, 0), (2, 1), (2, 2)}
    assert c['robot-2'] == {(7, 4)}


def test_reads_the_exported_world() -> None:
    doc = json.loads((REPO / 'ros/igor_gazebo/worlds/fulfilment.world.json').read_text('utf-8'))
    world = monitor_world(doc)
    assert (world.width, world.height) == (70, 50)
    assert len(world.no_go) == 54 and len(world.chargers) == 6
    assert any(name == 'Aisle C' for name, _ in world.places)
