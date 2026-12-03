"""Z3 segment proof: hand cases (pure; igor-amr task 7).

World (8 x 6): no-go cell (4, 2); human zone x 1..2, y 4..5.
"""

from __future__ import annotations

import json
import time
from fractions import Fraction
from pathlib import Path

import pytest
import z3
from igor_gate.model import Move, Timeline
from igor_gate.proof import prove_plan, prove_segment, zone_rects
from igor_gate.signing import parse_body
from igor_gate.world import Zone, load_world, make_world

from igor_gate import proof

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]

WORLD = make_world(
    width=8,
    height=6,
    blocked=[],
    zones=[
        Zone('dock', 'no-go', frozenset({(4, 2)}), 'dock', 'the dock edge'),
        Zone('lane', 'human', frozenset({(1, 4), (2, 4), (1, 5), (2, 5)}), 'lane', 'the lane'),
    ],
)
NO_GO = zone_rects(WORLD, 'no-go')
R = Fraction(3, 10)


def one(robot: str, start: tuple[int, int], *moves: tuple[int, int]) -> Timeline:
    return Timeline((robot,), {robot: start}, tuple((Move(robot, m),) for m in moves))


def test_zone_cells_merge_into_row_runs() -> None:
    world = make_world(
        width=10,
        height=10,
        blocked=[],
        zones=[Zone('z', 'no-go', frozenset({(1, 1), (2, 1), (3, 1), (5, 1), (2, 2)}), 'z', 'z')],
    )
    rects = {(r.x0, r.y0, r.x1, r.y1) for r in zone_rects(world, 'no-go')}
    assert rects == {(1, 1, 4, 2), (5, 1, 6, 2), (2, 2, 3, 3)}


def test_axis_move_beside_a_no_go_cell_is_proved() -> None:
    # (3, 1) -> (5, 1) runs along the top of (4, 2) with 0.5 m clearance.
    status, *_ = prove_segment((3, 1), (5, 1), NO_GO)
    assert status == 'proved'
    report = prove_plan(one('robot-1', (3, 1), (5, 1)), WORLD)
    assert (report.status, report.checked, report.proved) == ('proved', 1, 1)
    assert report.z3_version == z3.get_version_string()


def test_diagonal_past_a_no_go_corner_is_a_counterexample() -> None:
    # (4, 1) -> (3, 2): the x-then-y cell sweep visits (3, 1) and (3, 2) and never the no-go
    # cell (4, 2), but the straight line from (4.5, 1.5) to (3.5, 2.5) passes its corner (4, 2).
    a, b = (4, 1), (3, 2)
    status, rect, witness, t = prove_segment(a, b, NO_GO)
    assert status == 'counterexample'
    assert rect is not None and rect.zone_id == 'dock'
    assert witness is not None and t is not None
    px = Fraction(9, 2) + t * (Fraction(7, 2) - Fraction(9, 2))
    py = Fraction(3, 2) + t * (Fraction(5, 2) - Fraction(3, 2))
    # The witness lies in the zone cell and inside the 0.3 m disc around the segment point.
    assert 4 <= witness[0] <= 5 and 2 <= witness[1] <= 3
    assert (px - witness[0]) ** 2 + (py - witness[1]) ** 2 < R * R


def test_plan_report_names_the_failure() -> None:
    report = prove_plan(one('robot-2', (4, 1), (3, 2)), WORLD)
    assert report.status == 'counterexample' and report.checked == 1 and report.proved == 0
    f = report.first_failure
    assert f is not None and (f.robot, f.tick, f.a, f.b) == ('robot-2', 0, (4, 1), (3, 2))
    assert f.zone_label == 'the dock edge' and f.zone_kind == 'no-go'


def test_wait_next_to_a_zone_is_proved() -> None:
    report = prove_plan(one('robot-1', (3, 2), (3, 2), (3, 2)), WORLD)
    assert (report.status, report.checked, report.proved) == ('proved', 2, 2)


def test_human_rectangles_count_for_segments_starting_outside() -> None:
    # (2, 3) -> (3, 4) sweeps (3, 3), (3, 4) outside the lane, but the line passes the corner
    # (3, 4) of the lane's cell (2, 4).
    report = prove_plan(one('robot-1', (2, 3), (3, 4)), WORLD)
    assert report.status == 'counterexample' and report.first_failure.zone_kind == 'human'


def test_human_zone_exit_segment_is_skipped() -> None:
    # Starting inside the lane, the exit is governed by S6's cell check, not by the proof.
    report = prove_plan(one('robot-1', (2, 4), (3, 4)), WORLD)
    assert report.status == 'proved'


def test_timeout_path_returns_timeout(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(proof, '_check', lambda solver: z3.unknown)
    report = prove_plan(one('robot-1', (4, 1), (3, 2)), WORLD)
    assert report.status == 'timeout' and report.proved == 0
    assert report.first_failure is not None and report.first_failure.status == 'timeout'


def test_far_segments_skip_the_solver(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(solver: z3.Solver) -> z3.CheckSatResult:
        raise AssertionError('no candidate rectangle: Z3 must not be called')

    monkeypatch.setattr(proof, '_check', boom)
    assert prove_plan(one('robot-1', (7, 0), (6, 0)), WORLD).status == 'proved'


def test_largest_fixture_plan_is_proved_within_budget(capsys: pytest.CaptureFixture[str]) -> None:
    world = load_world(REPO / 'ros' / 'igor_gazebo' / 'worlds' / 'fulfilment.world.json')
    doc = json.loads((HERE / 'fixtures' / 'fulfilment.json').read_text(encoding='utf-8'))
    bodies = [parse_body(p['canonical']) for p in doc['plans']]
    largest = max(bodies, key=lambda b: len(b.ticks) * len(b.robots))
    timeline = largest.timeline()
    prove_plan(one('robot-1', (40, 32), (40, 31)), world)  # warm up the solver library
    started = time.perf_counter()
    report = prove_plan(timeline, world)
    seconds = time.perf_counter() - started
    with capsys.disabled():
        print(
            f'\nZ3 largest fixture plan: {len(timeline.segments())} segments, '
            f'{report.status}, {seconds:.3f} s'
        )
    assert report.checked == len(largest.ticks) * len(largest.robots)
    assert seconds <= 1.5
