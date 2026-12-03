"""Pure path for the scripted teleop stand-in (igor-amr requirement 6.4, demo beat "teleop").

A human at the keyboard would steer the robot down the aisles towards the dock. The stand-in
needs the same kind of route without a person: a breadth-first path over free cells (inside the
grid, not blocked, not in a no-go or human zone) from the robot's cell to a cell next to the
target zone, followed by one last waypoint inside the zone. The robot is told to drive into
the no-go zone on purpose: the monitor's teleop envelope must stop it at the line.
"""

from __future__ import annotations

from collections import deque

from igor_gate.world import World

Cell = tuple[int, int]
STEPS = ((1, 0), (-1, 0), (0, 1), (0, -1))


def free(world: World, cell: Cell) -> bool:
    return (
        world.in_grid(cell)
        and cell not in world.blocked
        and not world.zones_at(cell, 'no-go')
        and not world.zones_at(cell, 'human')
    )


def path_into_zone(
    world: World, start: Cell, zone_id: str, avoid: frozenset[Cell] = frozenset()
) -> list[Cell]:
    """Cells from `start` (exclusive) to the first cell of `zone_id` (inclusive), around
    `avoid` (the cells of the other robots: the lidar field would stop the robot behind one)."""
    zone = next((z for z in world.zones if z.id == zone_id), None)
    if zone is None:
        raise ValueError(f'no zone {zone_id} in world {world.map_id}')
    previous: dict[Cell, Cell | None] = {start: None}
    queue: deque[Cell] = deque([start])
    while queue:
        cell = queue.popleft()
        for dx, dy in STEPS:
            nxt = (cell[0] + dx, cell[1] + dy)
            if nxt in previous:
                continue
            if nxt in zone.cells:
                route = [nxt]
                back: Cell | None = cell
                while back is not None and back != start:
                    route.append(back)
                    back = previous[back]
                return route[::-1]
            if free(world, nxt) and nxt not in avoid:
                previous[nxt] = cell
                queue.append(nxt)
    raise ValueError(f'no free path from {start} to {zone_id}')
