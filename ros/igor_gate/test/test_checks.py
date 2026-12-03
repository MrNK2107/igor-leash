"""Hand-made cases for the Python re-checks of S1, S2, S4 and S6 (pure).

World (10 x 6), x right, y down:

    y0  . . . . . . . . . .
    y1  . . . . . N . . . .      N: no-go "loading dock" (5, 1)
    y2  . . H H H . . . . .
    y3  . . H H H . # . . .      H: human "forklift lane" (2..4, 2..4)
    y4  . . H H H . # . . .      #: rack (6, 3..4)
    y5  . . . . . . . . . .
"""

from __future__ import annotations

from igor_gate.model import Move, Timeline
from igor_gate.world import Zone, make_world

from igor_gate import checks

WORLD = make_world(
    width=10,
    height=6,
    blocked=[(6, 3), (6, 4)],
    zones=[
        Zone('loading-dock', 'no-go', frozenset({(5, 1)}), 'loading-dock', 'the loading dock'),
        Zone(
            'forklift-lane',
            'human',
            frozenset((x, y) for x in range(2, 5) for y in (2, 3, 4)),
            'forklift-lane',
            'the forklift lane',
        ),
    ],
)


def tl(starts: dict[str, tuple[int, int]], *ticks: list[tuple[str, tuple[int, int]]]) -> Timeline:
    return Timeline(
        tuple(starts), dict(starts), tuple(tuple(Move(r, c) for r, c in t) for t in ticks)
    )


def rules(timeline: Timeline) -> dict[str, list[tuple[int, str]]]:
    return {
        r: [(v.step, v.subject) for v in vs] for r, vs in checks.check_all(WORLD, timeline).items()
    }


def test_swept_is_x_then_y() -> None:
    assert checks.swept((1, 1), (3, 2)) == [(2, 1), (3, 1), (3, 2)]
    assert checks.swept((3, 2), (1, 0)) == [(2, 2), (1, 2), (1, 1), (1, 0)]
    assert checks.swept((4, 4), (4, 4)) == []


# S1 -------------------------------------------------------------------------------------------


def test_s1_end_in_no_go() -> None:
    assert rules(tl({'robot-1': (4, 1)}, [('robot-1', (5, 1))]))['S1'] == [(0, 'robot-1')]


def test_s1_swept_no_go_cell() -> None:
    # (4, 1) -> (6, 1) passes (5, 1) on the way.
    assert rules(tl({'robot-1': (4, 1)}, [('robot-1', (6, 1))]))['S1'] == [(0, 'robot-1')]


def test_s1_y_first_route_would_miss_but_x_first_hits() -> None:
    # (4, 0) -> (5, 2): x first goes (5, 0), (5, 1) -> hit.
    assert rules(tl({'robot-1': (4, 0)}, [('robot-1', (5, 2))]))['S1'] == [(0, 'robot-1')]


def test_s1_x_first_route_misses() -> None:
    # (4, 2) -> (6, 1): x first goes (5, 2), (6, 2), (6, 1): never (5, 1).
    assert rules(tl({'robot-1': (4, 2)}, [('robot-1', (6, 1))]))['S1'] == []


def test_s1_beside_the_zone_is_fine() -> None:
    assert rules(tl({'robot-1': (4, 0)}, [('robot-1', (6, 0))], [('robot-1', (6, 2))]))['S1'] == []


def test_s1_names_tick_and_zone() -> None:
    (v,) = checks.check_s1(WORLD, tl({'robot-2': (5, 0)}, [], [('robot-2', (5, 1))]))
    assert v.step == 1 and v.subject == 'robot-2'
    assert 'Robot 2' in v.message and 'loading dock' in v.message and 'no-go' in v.message


# S2 -------------------------------------------------------------------------------------------


def test_s2_same_end_cell() -> None:
    t = tl({'robot-1': (0, 0), 'robot-2': (2, 0)}, [('robot-1', (1, 0)), ('robot-2', (1, 0))])
    assert rules(t)['S2'] == [(0, 'robot-1,robot-2')]


def test_s2_moving_onto_a_waiting_robot() -> None:
    t = tl({'robot-1': (0, 0), 'robot-2': (2, 0)}, [('robot-1', (2, 0))])
    assert rules(t)['S2'] == [(0, 'robot-1,robot-2')]


def test_s2_three_robots_give_every_pair() -> None:
    t = tl(
        {'robot-1': (0, 0), 'robot-2': (2, 0), 'robot-3': (1, 1)},
        [('robot-1', (1, 0)), ('robot-2', (1, 0)), ('robot-3', (1, 0))],
    )
    assert rules(t)['S2'] == [
        (0, 'robot-1,robot-2'),
        (0, 'robot-1,robot-3'),
        (0, 'robot-2,robot-3'),
    ]


def test_s2_following_is_fine() -> None:
    t = tl({'robot-1': (0, 0), 'robot-2': (1, 0)}, [('robot-1', (1, 0)), ('robot-2', (2, 0))])
    assert rules(t)['S2'] == []


def test_s2_crossing_paths_at_different_ticks_is_fine() -> None:
    t = tl(
        {'robot-1': (0, 0), 'robot-2': (1, 1)},
        [('robot-1', (1, 0))],
        [('robot-1', (2, 0)), ('robot-2', (1, 0))],
    )
    assert rules(t)['S2'] == []


# S4 -------------------------------------------------------------------------------------------


def test_s4_end_in_rack() -> None:
    assert rules(tl({'robot-1': (5, 3)}, [('robot-1', (6, 3))]))['S4'] == [(0, 'robot-1')]


def test_s4_swept_rack_cell() -> None:
    # (5, 3) -> (7, 3) passes the rack at (6, 3).
    assert rules(tl({'robot-1': (5, 3)}, [('robot-1', (7, 3))]))['S4'] == [(0, 'robot-1')]


def test_s4_leaving_the_grid() -> None:
    assert rules(tl({'robot-1': (9, 0)}, [('robot-1', (10, 0))]))['S4'] == [(0, 'robot-1')]
    assert rules(tl({'robot-1': (0, 5)}, [('robot-1', (0, 6))]))['S4'] == [(0, 'robot-1')]


def test_s4_sweeping_off_the_grid_and_back() -> None:
    # (9, 1) -> (8, -1) sweeps (8, 1), (8, 0), (8, -1).
    assert rules(tl({'robot-1': (9, 1)}, [('robot-1', (8, -1))]))['S4'] == [(0, 'robot-1')]


def test_s4_around_the_rack_is_fine() -> None:
    t = tl({'robot-1': (5, 2)}, [('robot-1', (7, 2))], [('robot-1', (7, 4))])
    assert rules(t)['S4'] == []


# S6 -------------------------------------------------------------------------------------------


def test_s6_enter_from_outside() -> None:
    assert rules(tl({'robot-1': (1, 3)}, [('robot-1', (2, 3))]))['S6'] == [(0, 'robot-1')]


def test_s6_sweep_through_from_outside() -> None:
    # (1, 3) -> (5, 3) crosses the lane: entering counts even when the move ends outside.
    assert rules(tl({'robot-1': (1, 3)}, [('robot-1', (5, 3))]))['S6'] == [(0, 'robot-1')]


def test_s6_wait_inside() -> None:
    t = tl({'robot-1': (3, 3)}, [])
    assert rules(t)['S6'] == [(0, 'robot-1')]


def test_s6_wander_inside() -> None:
    # (2, 3) has distance 1 to the outside; (3, 3) has 2: moving deeper is refused.
    assert rules(tl({'robot-1': (2, 3)}, [('robot-1', (3, 3))]))['S6'] == [(0, 'robot-1')]
    # Sideways at equal distance (3, 2) -> (2, 2): both 1 -> refused.
    assert rules(tl({'robot-1': (3, 2)}, [('robot-1', (2, 2))]))['S6'] == [(0, 'robot-1')]


def test_s6_exit_is_allowed() -> None:
    t = tl({'robot-1': (3, 3)}, [('robot-1', (3, 2))], [('robot-1', (3, 1))])
    assert rules(t)['S6'] == []
    # One step straight out.
    t = tl({'robot-1': (3, 4)}, [('robot-1', (3, 5))])
    assert rules(t)['S6'] == []


def test_s6_exit_into_a_rack_is_not_an_exit() -> None:
    # (4, 3) -> (6, 3): the rack is not walkable, so it is not "outside".
    assert rules(tl({'robot-1': (4, 3)}, [('robot-1', (6, 3))]))['S6'] == [(0, 'robot-1')]


def test_s6_exit_off_the_grid_is_not_an_exit() -> None:
    world = make_world(
        width=3,
        height=3,
        blocked=[],
        zones=[Zone('lane', 'human', frozenset({(0, 1), (1, 1)}), 'lane', 'the lane')],
    )
    t = tl({'robot-1': (0, 1)}, [('robot-1', (-1, 1))])
    assert [v.step for v in checks.check_s6(world, t)] == [0]


def test_s6_message() -> None:
    (v,) = checks.check_s6(WORLD, tl({'robot-3': (1, 4)}, [('robot-3', (2, 4))]))
    assert 'Robot 3' in v.message and 'forklift lane' in v.message and 'human zone' in v.message


def test_all_rules_run_together() -> None:
    t = tl(
        {'robot-1': (4, 1), 'robot-2': (5, 3), 'robot-3': (1, 3)},
        [('robot-1', (5, 1)), ('robot-2', (6, 3)), ('robot-3', (2, 3))],
    )
    out = rules(t)
    assert [r for r in checks.RULES if out[r]] == ['S1', 'S4', 'S6']
