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
class Timeline:
    """Robots in state order, their start cells, and the moves of every tick."""

    robots: tuple[str, ...]
    starts: dict[str, Cell] = field(hash=False)
    ticks: tuple[tuple[Move, ...], ...]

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
