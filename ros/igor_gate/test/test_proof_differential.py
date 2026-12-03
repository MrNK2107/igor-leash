"""Z3 vs the closed-form oracle on generated segments (igor-amr requirement 5.6, task 7).

`npm run ros:fixtures` writes, per map, at least 200 straight segments between cell centres,
most of them next to a zone (axis moves, 2-cell diagonals past zone corners). For each one, the
proof's status must equal `oracle distance < 0.3` over the same zone cells: every no-go cell,
and every human cell when the segment starts outside every human zone.
"""

from __future__ import annotations

import json
from fractions import Fraction
from pathlib import Path

import pytest
from igor_gate.proof import RADIUS, candidates, prove_segment, zone_rects
from oracle_segment import segment_cells_sq, segment_rect_sq
from test_differential import fixture_world

HERE = Path(__file__).resolve().parent
FIXTURES = sorted((HERE / 'fixtures').glob('*.json'))
R_SQ = Fraction(3, 10) ** 2  # the oracle's own radius, not the proof's


@pytest.mark.parametrize('path', FIXTURES, ids=lambda p: p.stem)
def test_z3_agrees_with_the_oracle(path: Path) -> None:
    doc = json.loads(path.read_text(encoding='utf-8'))
    world = fixture_world(doc)
    segments = doc['segments']
    assert len(segments) >= 200
    no_go_cells = sorted(world.cells_of_kind('no-go'))
    human_cells = world.cells_of_kind('human')
    no_go = zone_rects(world, 'no-go')
    human = zone_rects(world, 'human')
    counts = {'proved': 0, 'counterexample': 0, 'z3_proved': 0}
    wrong: list[str] = []
    for ax, ay, bx, by in segments:
        a, b = (ax, ay), (bx, by)
        cells = no_go_cells if a in human_cells else no_go_cells + sorted(human_cells)
        d = segment_cells_sq(a, b, cells)
        expected = 'counterexample' if d is not None and d < R_SQ else 'proved'
        rects = no_go if a in human_cells else no_go + human
        status, *_ = prove_segment(a, b, rects)
        counts[status] += 1
        if status == 'proved' and candidates(a, b, rects, RADIUS):
            counts['z3_proved'] += 1  # Z3 answered unsat, not the filter
        if status != expected:
            wrong.append(f'{a}->{b}: z3 {status}, oracle distance^2 {d}')
    assert not wrong, '\n'.join(wrong[:20])
    # The fixtures must exercise both outcomes, with Z3 itself proving some segments.
    assert counts['counterexample'] >= 20 and counts['proved'] >= 50, counts
    assert counts['z3_proved'] >= 20, counts


@pytest.mark.parametrize('path', FIXTURES, ids=lambda p: p.stem)
def test_candidate_filter_never_drops_a_near_rectangle(path: Path) -> None:
    doc = json.loads(path.read_text(encoding='utf-8'))
    world = fixture_world(doc)
    rects = zone_rects(world, 'no-go') + zone_rects(world, 'human')
    half = Fraction(1, 2)
    for ax, ay, bx, by in doc['segments']:
        kept = set(candidates((ax, ay), (bx, by), rects, RADIUS))
        a = (ax + half, ay + half)
        b = (bx + half, by + half)
        for r in rects:
            d = segment_rect_sq(
                a, b, Fraction(r.x0), Fraction(r.y0), Fraction(r.x1), Fraction(r.y1)
            )
            if d < R_SQ:
                assert r in kept, (ax, ay, bx, by, r)


def test_fixtures_include_the_borderline_band() -> None:
    # Distances between 0.1 m and 0.3 m: a smaller radius in proof.py must fail the test above.
    found = 0
    for path in FIXTURES:
        doc = json.loads(path.read_text(encoding='utf-8'))
        world = fixture_world(doc)
        cells = sorted(world.cells_of_kind('no-go') | world.cells_of_kind('human'))
        for ax, ay, bx, by in doc['segments']:
            d = segment_cells_sq((ax, ay), (bx, by), cells)
            if d is not None and Fraction(1, 100) <= d < R_SQ:
                found += 1
    assert found >= 5, found
