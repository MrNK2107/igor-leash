"""Plain data shared by the gate's pure modules (no ROS)."""

from __future__ import annotations

from dataclasses import dataclass, field

Cell = tuple[int, int]


@dataclass(frozen=True)
class Violation:
    """One broken rule in plain English (mirrors igor_interfaces/Violation)."""

    rule: str
    message: str
    step: int = -1
    subject: str = ''


@dataclass(frozen=True)
class Move:
    robot: str
    to: Cell
    goal: Cell | None = None


@dataclass(frozen=True)
class Load:
    """What the robots carry when the plan starts, from the signed body (igor-amr 14.2, S9).

    `carrying`: robots holding a pallet at the start. `pallets`: every aisle end with the number
    of pallets waiting there, in state order. `packing`: the packing station, where a carrying
    robot delivers. The empty default means nobody carries and nothing can be picked up.
    """

    carrying: frozenset[str] = frozenset()
    pallets: tuple[tuple[Cell, int], ...] = ()
    packing: Cell | None = None


@dataclass(frozen=True)
class Timeline:
    """Robots in state order, their start cells, the moves of every tick, and the load."""

    robots: tuple[str, ...]
    starts: dict[str, Cell] = field(hash=False)
    ticks: tuple[tuple[Move, ...], ...]
    load: Load = field(default_factory=Load)

    def carrying(self) -> list[frozenset[str]]:
        """carrying()[k] is the set of robots holding a pallet at the start of tick k (index
        len(ticks) is the end of the plan). A robot picks up when a real move ends on its goal
        and that goal is an aisle end with a pallet left (robots in state order, first such aisle
        end first); it delivers when such an arrival is the packing station while carrying."""
        pallets = [[cell, n] for cell, n in self.load.pallets]
        held = set(self.load.carrying)
        current = dict(self.starts)
        out = [frozenset(held)]
        for tick in self.ticks:
            by_robot = {m.robot: m for m in tick}
            for robot in self.robots:
                move = by_robot.get(robot)
                if move is None or move.to == current[robot]:
                    continue
                current[robot] = move.to
                if move.goal != move.to:
                    continue
                if robot not in held:
                    for entry in pallets:
                        if entry[0] == move.to and entry[1] > 0:
                            entry[1] -= 1
                            held.add(robot)
                            break
                elif move.to == self.load.packing:
                    held.discard(robot)
            out.append(frozenset(held))
        return out

    def positions(self) -> list[dict[str, Cell]]:
        """positions()[k] is every robot's cell after tick k (index 0 is the start)."""
        current = dict(self.starts)
        out = [dict(current)]
        for tick in self.ticks:
            for move in tick:
                current[move.robot] = move.to
            out.append(dict(current))
        return out

    def segments(self) -> list[tuple[str, int, Cell, Cell]]:
        """(robot, tick index, from cell, to cell) for every robot and tick, waits included."""
        pos = self.positions()
        out: list[tuple[str, int, Cell, Cell]] = []
        for k in range(len(self.ticks)):
            for robot in self.robots:
                out.append((robot, k, pos[k][robot], pos[k + 1][robot]))
        return out
