"""Pure route of the scripted teleop stand-in (demo beat 6)."""

from __future__ import annotations

from pathlib import Path

from igor_bringup.teleop_path import free, path_into_zone
from igor_gate.world import load_world

WORLD = load_world(
    Path(__file__).resolve().parents[2] / 'igor_gazebo' / 'worlds' / 'fulfilment.world.json'
)
ZONE = 'zone-dock-edge-3'


def test_route_runs_over_free_cells_and_ends_inside_the_zone() -> None:
    start = next(r.cell for r in WORLD.robots if r.id == 'robot-1')
    others = frozenset(r.cell for r in WORLD.robots if r.id != 'robot-1')
    route = path_into_zone(WORLD, start, ZONE, others)
    zone = next(z for z in WORLD.zones if z.id == ZONE)
    assert route[-1] in zone.cells
    for cell in route[:-1]:
        assert free(WORLD, cell) and cell not in others
    for a, b in zip([start, *route], route, strict=False):
        assert abs(a[0] - b[0]) + abs(a[1] - b[1]) == 1  # 4-connected, one cell per step
