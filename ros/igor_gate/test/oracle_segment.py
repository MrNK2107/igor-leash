"""Closed-form segment-to-rectangle distance in exact rationals (test oracle).

Imports nothing from igor_gate: it is the independent reference the Z3 proof is compared to.
"""

from __future__ import annotations

from fractions import Fraction

Point = tuple[Fraction, Fraction]


def _clamp(v: Fraction, lo: Fraction, hi: Fraction) -> Fraction:
    return max(lo, min(hi, v))


def point_rect_sq(p: Point, x0: Fraction, y0: Fraction, x1: Fraction, y1: Fraction) -> Fraction:
    dx = p[0] - _clamp(p[0], x0, x1)
    dy = p[1] - _clamp(p[1], y0, y1)
    return dx * dx + dy * dy


def point_segment_sq(p: Point, a: Point, b: Point) -> Fraction:
    vx, vy = b[0] - a[0], b[1] - a[1]
    length = vx * vx + vy * vy
    if length == 0:
        t = Fraction(0)
    else:
        t = _clamp(((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / length, Fraction(0), Fraction(1))
    cx, cy = a[0] + t * vx - p[0], a[1] + t * vy - p[1]
    return cx * cx + cy * cy


def segment_hits_rect(
    a: Point, b: Point, x0: Fraction, y0: Fraction, x1: Fraction, y1: Fraction
) -> bool:
    """Liang-Barsky: does the closed segment meet the closed rectangle?"""
    t0, t1 = Fraction(0), Fraction(1)
    dx, dy = b[0] - a[0], b[1] - a[1]
    for p, q in ((-dx, a[0] - x0), (dx, x1 - a[0]), (-dy, a[1] - y0), (dy, y1 - a[1])):
        if p == 0:
            if q < 0:
                return False
            continue
        r = q / p
        if p < 0:
            t0 = max(t0, r)
        else:
            t1 = min(t1, r)
        if t0 > t1:
            return False
    return True


def segment_rect_sq(
    a: Point, b: Point, x0: Fraction, y0: Fraction, x1: Fraction, y1: Fraction
) -> Fraction:
    """Squared distance between a segment and a rectangle (0 when they meet). For disjoint
    convex sets the minimum is reached at an endpoint of one against the other."""
    if segment_hits_rect(a, b, x0, y0, x1, y1):
        return Fraction(0)
    corners = [(x0, y0), (x0, y1), (x1, y0), (x1, y1)]
    return min(
        point_rect_sq(a, x0, y0, x1, y1),
        point_rect_sq(b, x0, y0, x1, y1),
        *(point_segment_sq(c, a, b) for c in corners),
    )


def segment_cells_sq(
    a_cell: tuple[int, int], b_cell: tuple[int, int], cells: list[tuple[int, int]]
) -> Fraction | None:
    """Squared distance from the segment between two cell centres to the nearest unit cell, or
    None when no cell lies within 1 m of the segment's bounding box (all far beyond 0.3 m)."""
    half = Fraction(1, 2)
    a = (a_cell[0] + half, a_cell[1] + half)
    b = (b_cell[0] + half, b_cell[1] + half)
    lo_x, hi_x = min(a[0], b[0]) - 1, max(a[0], b[0]) + 1
    lo_y, hi_y = min(a[1], b[1]) - 1, max(a[1], b[1]) + 1
    best: Fraction | None = None
    for x, y in cells:
        if x + 1 < lo_x or x > hi_x or y + 1 < lo_y or y > hi_y:
            continue
        d = segment_rect_sq(a, b, Fraction(x), Fraction(y), Fraction(x + 1), Fraction(y + 1))
        if best is None or d < best:
            best = d
    return best
