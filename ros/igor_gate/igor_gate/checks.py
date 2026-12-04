"""Independent Python re-checks of S1, S2, S4, S6 and S9 (igor-ros2 requirement 4.3,
igor-amr requirement 14.2).

Written from the rule text in `.kiro/steering/safety-rules.md` and igor-sim-and-rules
requirements 9-14, not from the TypeScript sources:

- S1: no robot occupies, or sweeps through, a `no-go` cell at any tick.
- S2: no two robots share a cell at the same tick (end-of-tick positions).
- S4: no move enters or sweeps a shelf (blocked) cell or leaves the grid.
- S6: no move enters a `human` zone; a robot that starts a tick inside one must strictly reduce
  its walking distance (4-neighbour, over unblocked in-grid cells) to the nearest cell outside
  every human zone, so it never waits or wanders inside.
- S9: a robot carrying a pallet when a tick starts moves at most 1 cell in that tick, and never
  sets off opposite to the direction its previous loaded move ended in. Waits keep the heading,
  an unloaded move forgets it (the pickup move is unloaded: the deck goes up after the robot
  has turned), 90-degree corners are allowed, and the first loaded move has no known heading.
  At most one violation per robot for speed and one for reversal (igor-amr design 17 Q1).

A move sweeps x first, then y. Every function is pure: data in, violations out.
"""

from __future__ import annotations

from collections import deque
from collections.abc import Callable

from .model import Cell, Timeline, Violation
from .world import World, robot_label

RULES = ('S1', 'S2', 'S4', 'S6', 'S9')
INF = 1 << 30
LOADED_MAX_CELLS = 1


def swept(a: Cell, b: Cell) -> list[Cell]:
    """Cells entered moving from `a` to `b`, x first then y; `a` excluded, `b` included."""
    (x, y), (bx, by) = a, b
    out: list[Cell] = []
    step = 1 if bx > x else -1
    while x != bx:
        x += step
        out.append((x, y))
    step = 1 if by > y else -1
    while y != by:
        y += step
        out.append((x, y))
    return out


def _tick_paths(timeline: Timeline) -> list[list[tuple[str, Cell, Cell, list[Cell]]]]:
    """Per tick: (robot, from, to, cells entered) for every robot (waits enter nothing)."""
    pos = timeline.positions()
    out = []
    for k in range(len(timeline.ticks)):
        out.append(
            [
                (r, pos[k][r], pos[k + 1][r], swept(pos[k][r], pos[k + 1][r]))
                for r in timeline.robots
            ]
        )
    return out


def check_s1(world: World, timeline: Timeline) -> list[Violation]:
    out: list[Violation] = []
    for k, paths in enumerate(_tick_paths(timeline)):
        for robot, _a, b, entered in paths:
            # Occupied at the end of the tick (also when waiting) or swept on the way.
            for cell in [*entered[:-1], b]:
                zones = world.zones_at(cell, 'no-go')
                if zones:
                    out.append(
                        Violation(
                            'S1',
                            f'{robot_label(robot)} would enter {zones[0].label}, which is a '
                            f'no-go zone, at tick {k + 1}.',
                            k,
                            robot,
                        )
                    )
                    break
    return out


def check_s2(world: World, timeline: Timeline) -> list[Violation]:
    del world  # S2 only needs positions
    out: list[Violation] = []
    for k, cells in enumerate(timeline.positions()[1:]):
        by_cell: dict[Cell, list[str]] = {}
        for robot in timeline.robots:
            by_cell.setdefault(cells[robot], []).append(robot)
        for cell, robots in by_cell.items():
            # Every pair that shares the cell, in state order.
            for i, first in enumerate(robots):
                for second in robots[i + 1 :]:
                    out.append(
                        Violation(
                            'S2',
                            f'{robot_label(first)} and {robot_label(second)} would both be in '
                            f'cell ({cell[0]}, {cell[1]}) at tick {k + 1}.',
                            k,
                            f'{first},{second}',
                        )
                    )
    return out


def check_s4(world: World, timeline: Timeline) -> list[Violation]:
    out: list[Violation] = []
    for k, paths in enumerate(_tick_paths(timeline)):
        for robot, _a, b, entered in paths:
            for cell in [*entered[:-1], b]:
                if not world.in_grid(cell):
                    out.append(
                        Violation(
                            'S4',
                            f'{robot_label(robot)} would leave the warehouse floor at tick '
                            f'{k + 1}.',
                            k,
                            robot,
                        )
                    )
                    break
                if cell in world.blocked:
                    name = world.obstacle_name(cell) or 'a shelf'
                    out.append(
                        Violation(
                            'S4',
                            f'{robot_label(robot)} would drive into {name} at cell '
                            f'({cell[0]}, {cell[1]}) at tick {k + 1}.',
                            k,
                            robot,
                        )
                    )
                    break
    return out


def exit_distances(world: World) -> dict[Cell, int]:
    """Walking distance from every unblocked in-grid cell to the nearest cell outside every
    human zone (multi-source BFS, 4-neighbour). Cells that cannot reach one are absent."""
    human = world.cells_of_kind('human')
    dist: dict[Cell, int] = {}
    queue: deque[Cell] = deque()
    for y in range(world.height):
        for x in range(world.width):
            cell = (x, y)
            if cell not in world.blocked and cell not in human:
                dist[cell] = 0
                queue.append(cell)
    while queue:
        x, y = queue.popleft()
        for nxt in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if nxt in dist or nxt not in human or nxt in world.blocked:
                continue
            if not world.in_grid(nxt):
                continue
            dist[nxt] = dist[(x, y)] + 1
            queue.append(nxt)
    return dist


def check_s6(world: World, timeline: Timeline) -> list[Violation]:
    human = world.cells_of_kind('human')
    if not human:
        return []
    dist = exit_distances(world)

    def walk(cell: Cell) -> int:
        # Blocked and off-grid cells are not walkable: they are never "outside" a zone.
        return dist.get(cell, INF)

    out: list[Violation] = []
    for k, paths in enumerate(_tick_paths(timeline)):
        for robot, a, b, entered in paths:
            if a in human:
                if walk(b) >= walk(a):
                    zone = world.zones_at(a, 'human')[0]
                    out.append(
                        Violation(
                            'S6',
                            f'{robot_label(robot)} is inside {zone.label}, a human zone, at tick '
                            f'{k + 1} and does not move closer to its edge.',
                            k,
                            robot,
                        )
                    )
                continue
            for cell in entered:
                zones = world.zones_at(cell, 'human')
                if zones:
                    out.append(
                        Violation(
                            'S6',
                            f'{robot_label(robot)} would enter {zones[0].label}, a human zone, at '
                            f'tick {k + 1}.',
                            k,
                            robot,
                        )
                    )
                    break
    return out


def _unit(a: Cell, b: Cell) -> Cell:
    return ((b[0] > a[0]) - (b[0] < a[0]), (b[1] > a[1]) - (b[1] < a[1]))


def check_s9(world: World, timeline: Timeline) -> list[Violation]:
    del world  # S9 needs positions and the load only
    carrying = timeline.carrying()
    pos = timeline.positions()
    last_exit: dict[str, Cell] = {}
    reported: set[tuple[str, str]] = set()
    out: list[Violation] = []

    def report(robot: str, kind: str, k: int, message: str) -> None:
        if (robot, kind) in reported:
            return
        reported.add((robot, kind))
        out.append(Violation('S9', message, k, robot))

    for k in range(len(timeline.ticks)):
        for robot in timeline.robots:
            a, b = pos[k][robot], pos[k + 1][robot]
            if a == b:
                continue  # a wait keeps the heading
            if robot not in carrying[k]:
                last_exit.pop(robot, None)
                continue
            path = [a, *swept(a, b)]
            entry, leaving = _unit(path[0], path[1]), _unit(path[-2], path[-1])
            before = last_exit.get(robot)
            last_exit[robot] = leaving
            cells = abs(b[0] - a[0]) + abs(b[1] - a[1])
            who = robot_label(robot)
            if cells > LOADED_MAX_CELLS:
                report(
                    robot,
                    'speed',
                    k,
                    f'{who} is carrying a pallet and would move {cells} cells in one tick at tick '
                    f'{k + 1}; loaded robots move at most {LOADED_MAX_CELLS} cell per tick.',
                )
            if before is not None and before == (-entry[0], -entry[1]):
                report(
                    robot,
                    'reverse',
                    k,
                    f'{who} is carrying a pallet and would turn around on the spot at cell '
                    f'({a[0]}, {a[1]}) at tick {k + 1}; loaded robots may turn 90 degrees at a '
                    'corner but never reverse.',
                )
    return out


CHECKS: dict[str, Callable[[World, Timeline], list[Violation]]] = {
    'S1': check_s1,
    'S2': check_s2,
    'S4': check_s4,
    'S6': check_s6,
    'S9': check_s9,
}


def check_all(world: World, timeline: Timeline) -> dict[str, list[Violation]]:
    """Every rule's violations, in rule order (all rules run, as Leash returns all)."""
    return {rule: CHECKS[rule](world, timeline) for rule in RULES}
