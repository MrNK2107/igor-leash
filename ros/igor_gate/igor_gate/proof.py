"""Z3 proof that every straight segment of a plan keeps the robot's disc out of the zones
(pure, no ROS; igor-amr requirement 5, design 7).

For a segment A -> B (cell centres; A == B for a wait) and candidate rectangles R_i, Z3 decides

    exists t, qx, qy in R:  0 <= t <= 1  and  OR_i (q in R_i)
                            and |A + t (B - A) - q|^2 < r^2          r = 3/10

`unsat` means the open disc of radius r never meets any rectangle along the segment (proved);
`sat` yields a counterexample (t, q); `unknown` (the 200 ms per-segment timeout) is a timeout.
All numbers are exact rationals, so there is no float rounding.

Work happens in planning-cell coordinates (cell (x, y) is [x, x+1] x [y, y+1]). The ENU flip to
`map` is a reflection, which preserves distances, so the result holds in `map` too.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from fractions import Fraction
from typing import Literal

import z3

from .model import Cell, Timeline
from .world import World

Status = Literal['proved', 'counterexample', 'timeout']
RADIUS = Fraction(3, 10)
TIMEOUT_MS = 200


@dataclass(frozen=True)
class Rect:
    """Closed axis-aligned rectangle [x0, x1] x [y0, y1] in cell units, from one zone."""

    x0: int
    y0: int
    x1: int
    y1: int
    zone_id: str
    zone_kind: str
    zone_label: str


@dataclass(frozen=True)
class SegmentResult:
    robot: str
    tick: int
    a: Cell
    b: Cell
    status: Status
    zone_id: str | None = None
    zone_kind: str | None = None
    zone_label: str | None = None
    witness: tuple[Fraction, Fraction] | None = None  # q: the point of the zone inside the disc
    t: Fraction | None = None  # where along the segment the disc centre is


@dataclass(frozen=True)
class ProofReport:
    status: Status
    checked: int
    proved: int
    ms: int
    z3_version: str
    first_failure: SegmentResult | None = None


def zone_rects(world: World, kind: str) -> list[Rect]:
    """Zone cells merged per zone into maximal horizontal runs (one rectangle per run)."""
    out: list[Rect] = []
    for zone in world.zones:
        if zone.kind != kind:
            continue
        rows: dict[int, list[int]] = {}
        for x, y in zone.cells:
            rows.setdefault(y, []).append(x)
        for y in sorted(rows):
            xs = sorted(rows[y])
            start = prev = xs[0]
            for x in [*xs[1:], None]:
                if x is not None and x == prev + 1:
                    prev = x
                    continue
                out.append(Rect(start, y, prev + 1, y + 1, zone.id, zone.kind, zone.label))
                if x is not None:
                    start = prev = x
    return out


def _centre(c: Cell) -> tuple[Fraction, Fraction]:
    return (Fraction(2 * c[0] + 1, 2), Fraction(2 * c[1] + 1, 2))


def candidates(a: Cell, b: Cell, rects: list[Rect], radius: Fraction) -> list[Rect]:
    """Rectangles whose radius-expanded box meets the segment's bounding box (a sound
    over-approximation: a rectangle outside it is farther than `radius` from every point)."""
    (ax, ay), (bx, by) = _centre(a), _centre(b)
    lo_x, hi_x = min(ax, bx) - radius, max(ax, bx) + radius
    lo_y, hi_y = min(ay, by) - radius, max(ay, by) + radius
    return [r for r in rects if r.x0 <= hi_x and r.x1 >= lo_x and r.y0 <= hi_y and r.y1 >= lo_y]


def _q(f: Fraction) -> z3.ArithRef:
    return z3.Q(f.numerator, f.denominator)


def _value(model: z3.ModelRef, var: z3.ArithRef) -> Fraction:
    v = model.eval(var, model_completion=True)
    if z3.is_rational_value(v):
        return Fraction(v.numerator_as_long(), v.denominator_as_long())
    # Algebraic number: a close rational is enough for messages.
    return Fraction(v.approx(12).as_fraction())  # type: ignore[union-attr]


def _check(solver: z3.Solver) -> z3.CheckSatResult:
    return solver.check()


def prove_segment(
    a: Cell,
    b: Cell,
    rects: list[Rect],
    radius: Fraction = RADIUS,
    timeout_ms: int = TIMEOUT_MS,
) -> tuple[Status, Rect | None, tuple[Fraction, Fraction] | None, Fraction | None]:
    """Prove one segment against `rects` (already filtered or not: the filter is applied here)."""
    near = candidates(a, b, rects, radius)
    if not near:
        return ('proved', None, None, None)
    (ax, ay), (bx, by) = _centre(a), _centre(b)
    t, qx, qy = z3.Reals('t qx qy')
    px = _q(ax) + t * _q(bx - ax)
    py = _q(ay) + t * _q(by - ay)
    solver = z3.Solver()
    solver.set('timeout', int(timeout_ms))
    solver.add(t >= 0, t <= 1)
    solver.add(z3.Or(*[z3.And(qx >= r.x0, qx <= r.x1, qy >= r.y0, qy <= r.y1) for r in near]))
    solver.add((px - qx) * (px - qx) + (py - qy) * (py - qy) < _q(radius * radius))
    result = _check(solver)
    if result == z3.unsat:
        return ('proved', None, None, None)
    if result == z3.sat:
        model = solver.model()
        wq = (_value(model, qx), _value(model, qy))
        wt = _value(model, t)
        hit = next(
            (r for r in near if r.x0 <= wq[0] <= r.x1 and r.y0 <= wq[1] <= r.y1),
            near[0],
        )
        return ('counterexample', hit, wq, wt)
    return ('timeout', near[0], None, None)


def prove_plan(
    timeline: Timeline,
    world: World,
    radius: Fraction = RADIUS,
    timeout_ms: int = TIMEOUT_MS,
) -> ProofReport:
    """Prove every robot's segment of every tick. No-go rectangles always; human rectangles for
    segments that start outside every human zone (exits are governed by the S6 cell check)."""
    started = time.perf_counter()
    no_go = zone_rects(world, 'no-go')
    human = zone_rects(world, 'human')
    human_cells = world.cells_of_kind('human')
    checked = proved = 0
    first: SegmentResult | None = None
    worst: Status = 'proved'
    for robot, tick, a, b in timeline.segments():
        rects = no_go if a in human_cells else no_go + human
        status, rect, witness, t = prove_segment(a, b, rects, radius, timeout_ms)
        checked += 1
        if status == 'proved':
            proved += 1
            continue
        if first is None:
            first = SegmentResult(
                robot,
                tick,
                a,
                b,
                status,
                rect.zone_id if rect else None,
                rect.zone_kind if rect else None,
                rect.zone_label if rect else None,
                witness,
                t,
            )
            worst = status
    ms = round((time.perf_counter() - started) * 1000)
    return ProofReport(worst, checked, proved, ms, z3.get_version_string(), first)
