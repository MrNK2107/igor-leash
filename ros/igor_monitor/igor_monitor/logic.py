"""Runtime monitor decisions (pure, no ROS; igor-ros2 requirement 6, igor-amr design 8.3).

Independent of `igor_gate` (no imports between them): this module has its own world reader,
frame conversion and swept-cell function, tested against the same exported files.

Geometry is in the ROS `map` frame (ENU): planning cell (x, y) is the square
[x, x + 1] x [-(y + 1), -y], with its centre at (x + 0.5, -(y + 0.5)).
"""

from __future__ import annotations

import math
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any

Cell = tuple[int, int]

FOOTPRINT_RADIUS_M = 0.3
CORRIDOR_TOLERANCE_M = 0.35
WATCHDOG_S = 0.5
HEARTBEAT_S = 0.5
COMMAND_TIMEOUT_S = 0.5
TELEOP_MAX_V = 0.5
TELEOP_MAX_W = 1.0
TELEOP_LOOKAHEAD_S = 0.25
# Braking margin on top of the 0.25 s projection (found in the Gazebo demo: at 0.5 m/s robot 1
# travelled 0.157 m after the envelope's trigger, so its disc ended 0.032 m inside the dock edge;
# 0.10 m is BRAKE.margin of safetyFields.ts). Stricter only: it stops earlier, never later.
TELEOP_MARGIN_M = 0.10

# Exposed by igor_monitor as read-only parameters (igor-amr requirement 8.1) so an operator can
# see them; `ros2 param set` is refused, and a launch override that differs makes `configure`
# fail (`safety_parameter_errors`): the numbers live here, next to their tests, and nowhere else.
SAFETY_PARAMETERS: Mapping[str, float] = {
    'footprint_radius': FOOTPRINT_RADIUS_M,
    'corridor_tolerance': CORRIDOR_TOLERANCE_M,
    'watchdog_timeout': WATCHDOG_S,
    'heartbeat_timeout': HEARTBEAT_S,
    'teleop_max_speed': TELEOP_MAX_V,
    'teleop_max_turn': TELEOP_MAX_W,
    'teleop_lookahead': TELEOP_LOOKAHEAD_S,
    'teleop_margin': TELEOP_MARGIN_M,
}


def safety_parameter_errors(values: Mapping[str, Any]) -> list[str]:
    """Plain-English refusals for safety parameters that differ from the tested constants."""
    errors = []
    for name, expected in SAFETY_PARAMETERS.items():
        got = values.get(name, expected)
        if not isinstance(got, (int, float)) or float(got) != expected:
            errors.append(f'Safety parameter {name} is fixed at {expected}; it was set to {got!r}.')
    return errors


_ROBOT_ID = re.compile(r'^robot[-_]([1-9][0-9]*)$')


# ---------------------------------------------------------------------------------------------
# World and frames


@dataclass(frozen=True)
class MonitorWorld:
    width: int
    height: int
    blocked: frozenset[Cell]
    no_go: Mapping[Cell, str]  # cell -> zone label
    human: Mapping[Cell, str]
    places: tuple[tuple[str, frozenset[Cell]], ...] = ()
    chargers: frozenset[Cell] = frozenset()
    obstacle_names: Mapping[Cell, str] | None = None

    def in_grid(self, cell: Cell) -> bool:
        return 0 <= cell[0] < self.width and 0 <= cell[1] < self.height

    def near(self, cell: Cell) -> str | None:
        """The closest named place within 6 cells (for messages)."""
        best: tuple[int, str] | None = None
        for name, cells in self.places:
            d = min(abs(cell[0] - x) + abs(cell[1] - y) for x, y in cells)
            if d <= 6 and (best is None or d < best[0]):
                best = (d, name)
        return best[1] if best else None


def _title(place_id: str) -> str:
    words = place_id.replace('-', ' ').split()
    if len(words) == 2 and len(words[1]) == 1:
        return f'{words[0].capitalize()} {words[1].upper()}'  # aisle-c -> Aisle C
    return ' '.join(words).capitalize()


def monitor_world(doc: Any) -> MonitorWorld:
    """Build from a parsed `world.json`, reading grid and zones from its hashed payload."""
    if not isinstance(doc, dict) or not isinstance(doc.get('hashPayload'), dict):
        raise ValueError('world.json has no hashPayload')
    payload = doc['hashPayload']
    width, height = payload['w'], payload['h']
    if not all(isinstance(v, int) and v > 0 for v in (width, height)):
        raise ValueError('bad grid size')
    blocked = frozenset((k % width, k // width) for k in payload['blocked'])
    labels = {
        z.get('id'): z.get('label', z.get('id'))
        for z in doc.get('zones', [])
        if isinstance(z, dict)
    }
    no_go: dict[Cell, str] = {}
    human: dict[Cell, str] = {}
    for zone_id, kind, cells in payload['zones']:
        target = no_go if kind == 'no-go' else human if kind == 'human' else None
        if target is None:
            continue
        for x, y in cells:
            target.setdefault((x, y), str(labels.get(zone_id, zone_id)))
    places = tuple(
        (_title(pid), frozenset((x, y) for x, y in cells))
        for pid, cells in payload.get('places', [])
        if not str(pid).startswith('zone-')
    ) + tuple((_title(aid), frozenset({(x, y)})) for aid, x, y in payload.get('aisles', []))
    chargers = frozenset((x, y) for _cid, x, y in payload.get('chargers', []))
    names: dict[Cell, str] = {}
    grid = doc.get('grid')
    if isinstance(grid, dict) and isinstance(grid.get('labels'), dict):
        for key, name in grid['labels'].items():
            if str(key).isdigit() and isinstance(name, str):
                names[(int(key) % width, int(key) // width)] = name
    return MonitorWorld(width, height, blocked, no_go, human, places, chargers, names)


def cell_center(cell: Cell) -> tuple[float, float]:
    return (cell[0] + 0.5, -(cell[1] + 0.5))


def to_cell(x: float, y: float) -> Cell:
    return (math.floor(x), math.floor(-y))


def robot_label(robot: str) -> str:
    m = _ROBOT_ID.match(robot)
    return f'Robot {m.group(1)}' if m else robot


def swept(a: Cell, b: Cell) -> list[Cell]:
    """Cells from a to b, x first then y, both ends included."""
    (x, y), (bx, by) = a, b
    out = [(x, y)]
    while x != bx:
        x += 1 if bx > x else -1
        out.append((x, y))
    while y != by:
        y += 1 if by > y else -1
        out.append((x, y))
    return out


def square_distance(px: float, py: float, cell: Cell) -> float:
    """Distance from a map point to the closed square of a planning cell (0 inside)."""
    x0, x1 = cell[0], cell[0] + 1
    y0, y1 = -(cell[1] + 1), -cell[1]
    dx = px - min(max(px, x0), x1)
    dy = py - min(max(py, y0), y1)
    return math.hypot(dx, dy)


def footprint_cells(px: float, py: float, radius: float = FOOTPRINT_RADIUS_M) -> list[Cell]:
    """Cells whose square the open disc of `radius` around (px, py) overlaps."""
    cx, cy = to_cell(px, py)
    reach = math.ceil(radius) + 1
    return [
        (x, y)
        for y in range(cy - reach, cy + reach + 1)
        for x in range(cx - reach, cx + reach + 1)
        if square_distance(px, py, (x, y)) < radius
    ]


def distance_to(px: float, py: float, cells: Iterable[Cell]) -> float:
    return min((square_distance(px, py, c) for c in cells), default=math.inf)


# ---------------------------------------------------------------------------------------------
# Corridors


def plan_corridors(
    robots: Iterable[str], starts: Mapping[str, Cell], ticks: Iterable[Iterable[tuple[str, Cell]]]
) -> dict[str, frozenset[Cell]]:
    """Every cell each robot occupies or sweeps (x then y) over the whole plan."""
    cur = dict(starts)
    out: dict[str, set[Cell]] = {r: {cur[r]} for r in robots}
    for tick in ticks:
        for robot, to in tick:
            out[robot].update(swept(cur[robot], to))
            cur[robot] = to
    return {r: frozenset(c) for r, c in out.items()}


def corridor(plan_cells: frozenset[Cell] | None, current_cell: Cell) -> frozenset[Cell]:
    """The approved corridor, or the robot's current cell when no gated plan is active."""
    return plan_cells if plan_cells is not None else frozenset({current_cell})


# ---------------------------------------------------------------------------------------------
# Assessment


@dataclass(frozen=True)
class Pose:
    x: float
    y: float
    yaw: float = 0.0


@dataclass(frozen=True)
class Assessment:
    rule: str | None  # None: safe
    message: str = ''

    @property
    def ok(self) -> bool:
        return self.rule is None


SAFE = Assessment(None)


def footprint_violation(
    pose: Pose, robot: str, world: MonitorWorld, allowed_human: frozenset[Cell]
) -> Assessment:
    """S1 (no-go overlap) or S6 (human overlap outside the corridor) for the disc at `pose`."""
    cells = footprint_cells(pose.x, pose.y)
    for c in cells:
        if c in world.no_go:
            return Assessment(
                'S1',
                f'{robot_label(robot)} touched {world.no_go[c]}, a no-go zone, and was stopped.',
            )
    for c in cells:
        if c in world.human and c not in allowed_human:
            return Assessment(
                'S6',
                f'{robot_label(robot)} touched {world.human[c]}, a human zone, and was stopped.',
            )
    return SAFE


def assess(
    *,
    pose: Pose | None,
    robot: str,
    corridor_cells: frozenset[Cell],
    world: MonitorWorld,
    odom_age_s: float | None,
    estop: bool = False,
    bumper: bool = False,
    heartbeat_age_s: float | None = None,
    active: bool = False,
    teleop: bool = False,
) -> Assessment:
    """The first unsafe condition, in order: e-stop, bumper, heartbeat, watchdog, S1, S6,
    corridor. `odom_age_s` None means no odometry was ever received (also unsafe)."""
    who = robot_label(robot)
    if estop:
        return Assessment('monitor.estop', f'{who} stopped: the emergency stop is engaged.')
    cell = to_cell(pose.x, pose.y) if pose is not None else None
    if bumper:
        near = world.near(cell) if cell else None
        where = f' near {near}' if near else ''
        return Assessment(
            'monitor.bumper', f"{who}'s bumper touched something{where} and it was stopped."
        )
    if active and (heartbeat_age_s is None or heartbeat_age_s > HEARTBEAT_S):
        return Assessment(
            'monitor.heartbeat',
            f'{who} stopped: the leash-bridge heartbeat was lost, so no plan may continue.',
        )
    if pose is None or odom_age_s is None or odom_age_s > WATCHDOG_S:
        return Assessment(
            'monitor.watchdog', f'{who} stopped: its position has not been reported for 0.5 s.'
        )
    allowed = frozenset() if teleop else corridor_cells
    found = footprint_violation(pose, robot, world, allowed)
    if not found.ok:
        return found
    if not teleop and distance_to(pose.x, pose.y, corridor_cells) > CORRIDOR_TOLERANCE_M:
        near = world.near(cell) if cell else None
        where = f' near {near}' if near else ''
        return Assessment(
            'monitor.corridor', f'{who} left its approved corridor{where} and was stopped.'
        )
    return SAFE


# ---------------------------------------------------------------------------------------------
# Latches

# Cleared only by a verified reset (with a reason); every other stop clears on the next gated plan.
RESET_LATCHES = frozenset({'monitor.estop', 'monitor.bumper'})


@dataclass
class Latch:
    """One robot's stop memory. A stop holds until it is cleared, whatever the inputs do."""

    rule: str | None = None
    bumper: bool = False

    @property
    def stopped(self) -> bool:
        return self.rule is not None

    def observe(self, found: Assessment) -> Assessment | None:
        """Latch an unsafe assessment; returns it when it is a new stop (to be reported once)."""
        if found.ok or self.rule is not None:
            return None
        self.rule = found.rule
        return found

    def on_gated_plan(self) -> None:
        if self.rule is not None and self.rule not in RESET_LATCHES:
            self.rule = None

    def on_reset(self, pose: Pose | None, robot: str, world: MonitorWorld) -> Assessment:
        """A verified reset (signed, with a reason) clears every latch if the footprint is
        safe; else the refusal. It never lets an unsafe robot move: the next assessment runs at
        once, so a stop whose cause persists (heartbeat still lost, still off the corridor)
        latches again. Teleop needs this: it has no gated plan to clear a monitor stop."""
        refusal = reset_refusal(pose, robot, world)
        if not refusal.ok:
            return refusal
        self.bumper = False
        self.rule = None
        return SAFE


def reset_refusal(pose: Pose | None, robot: str, world: MonitorWorld) -> Assessment:
    """A latch may be reset only while the footprint is clear of no-go and human cells."""
    if pose is None:
        return Assessment(
            'estop.reset', f'Reset refused: the position of {robot_label(robot)} is unknown.'
        )
    found = footprint_violation(pose, robot, world, frozenset())
    if not found.ok:
        return Assessment(
            'estop.reset',
            f'Reset refused: {robot_label(robot)} is still touching a '
            f'{"no-go" if found.rule == "S1" else "human"} zone.',
        )
    return SAFE


# ---------------------------------------------------------------------------------------------
# Teleop envelope


@dataclass(frozen=True)
class Teleop:
    v: float
    w: float
    stop: Assessment


def teleop_command(pose: Pose, v: float, w: float, robot: str, world: MonitorWorld) -> Teleop:
    """Clamp a manual command to 0.5 m/s and 1.0 rad/s; stop when the footprint 0.25 s ahead
    plus a 0.10 m braking margin would overlap a no-go, human or blocked cell, or leave the grid."""
    if not (math.isfinite(v) and math.isfinite(w)):
        return Teleop(0.0, 0.0, Assessment('monitor.teleop', 'Manual command was not a number.'))
    v = max(-TELEOP_MAX_V, min(TELEOP_MAX_V, v))
    w = max(-TELEOP_MAX_W, min(TELEOP_MAX_W, w))
    ahead = v * TELEOP_LOOKAHEAD_S + math.copysign(TELEOP_MARGIN_M, v) * (v != 0.0)
    px = pose.x + ahead * math.cos(pose.yaw)
    py = pose.y + ahead * math.sin(pose.yaw)
    who = robot_label(robot)
    r = FOOTPRINT_RADIUS_M
    if px - r < 0 or px + r > world.width or py + r > 0 or py - r < -world.height:
        return Teleop(
            0.0, 0.0, Assessment('S4', f'{who} stopped: manual control cannot leave the floor.')
        )
    for c in footprint_cells(px, py):
        if c in world.no_go:
            return Teleop(
                0.0,
                0.0,
                Assessment(
                    'S1',
                    f'{who} stopped short of {world.no_go[c]}: manual control cannot enter '
                    'a no-go zone.',
                ),
            )
        if c in world.human:
            return Teleop(
                0.0,
                0.0,
                Assessment(
                    'S6',
                    f'{who} stopped short of {world.human[c]}: manual control cannot enter '
                    'a human zone.',
                ),
            )
        if c in world.blocked or not world.in_grid(c):
            name = (world.obstacle_names or {}).get(c, 'an obstacle')
            return Teleop(
                0.0,
                0.0,
                Assessment('S4', f'{who} stopped: manual control cannot drive into {name}.'),
            )
    return Teleop(v, w, SAFE)
