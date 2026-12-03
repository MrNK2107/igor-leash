"""The exported World as the gate sees it (pure, no ROS).

`world.json` is written by `npm run ros:export`. Only its `hashPayload` is trusted: the gate
recomputes `fnv1a64(canonical_json(hashPayload))`, requires it to equal `worldHash`, and builds
the grid and zones from the hashed payload. The descriptive copies in `grid` and `zones` (names,
labels for messages) are used only after their cells are checked against the payload.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

Cell = tuple[int, int]

ZONE_KINDS = ('no-go', 'human', 'slow')
_PRINTABLE_ASCII = re.compile(r'^[\x20-\x7e]*$')
_ROBOT_ID = re.compile(r'^robot-([1-9][0-9]*)$')


class WorldError(ValueError):
    """The world file is malformed or its hash does not match."""


class CanonicalError(ValueError):
    """A value cannot be written as canonical JSON (non-integer number, non-ASCII text)."""


# ---------------------------------------------------------------------------------------------
# Canonical JSON and FNV-1a 64


def _check_canonical(value: Any, path: str) -> None:
    if value is None or isinstance(value, bool):
        return
    if isinstance(value, int):
        return
    if isinstance(value, str):
        if not _PRINTABLE_ASCII.match(value):
            raise CanonicalError(f'non-printable or non-ASCII text at {path}')
        return
    if isinstance(value, list | tuple):
        for i, item in enumerate(value):
            _check_canonical(item, f'{path}[{i}]')
        return
    if isinstance(value, dict):
        for key, item in value.items():
            if not isinstance(key, str) or not _PRINTABLE_ASCII.match(key):
                raise CanonicalError(f'bad key at {path}')
            _check_canonical(item, f'{path}.{key}')
        return
    raise CanonicalError(f'{type(value).__name__} at {path} cannot be encoded (integers only)')


def canonical_json(value: Any) -> str:
    """Sorted keys, no whitespace, integers and printable ASCII only (igor-world section 3)."""
    _check_canonical(value, '$')
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=True)


_FNV64_OFFSET = 0xCBF29CE484222325
_FNV64_PRIME = 0x100000001B3
_MASK64 = (1 << 64) - 1


def fnv1a64(text: str) -> str:
    """FNV-1a 64-bit over the UTF-8 bytes of `text`, as 16 lowercase hex characters."""
    h = _FNV64_OFFSET
    for byte in text.encode('utf-8'):
        h ^= byte
        h = (h * _FNV64_PRIME) & _MASK64
    return f'{h:016x}'


# ---------------------------------------------------------------------------------------------
# Frames


def cell_center(cell: Cell) -> tuple[float, float]:
    """Planning cell (x, y) -> ROS `map` (ENU) metres: (x + 0.5, -(y + 0.5))."""
    x, y = cell
    return (x + 0.5, -(y + 0.5))


def cell_of(x: float, y: float) -> Cell:
    """ROS `map` metres -> the planning cell that contains the point."""
    return (math.floor(x), math.floor(-y))


def robot_label(robot_id: str) -> str:
    """'robot-3' -> 'Robot 3' (plain English for messages)."""
    match = _ROBOT_ID.match(robot_id)
    return f'Robot {match.group(1)}' if match else robot_id


# ---------------------------------------------------------------------------------------------
# World


@dataclass(frozen=True)
class Zone:
    id: str
    kind: str
    cells: frozenset[Cell]
    name: str
    label: str


@dataclass(frozen=True)
class RobotStart:
    id: str
    cell: Cell


@dataclass(frozen=True)
class World:
    map_id: str
    scenario_id: str
    world_hash: str
    width: int
    height: int
    blocked: frozenset[Cell]
    zones: tuple[Zone, ...]
    robots: tuple[RobotStart, ...] = ()
    chargers: tuple[Cell, ...] = ()
    blocked_labels: Mapping[Cell, str] | None = None

    def in_grid(self, cell: Cell) -> bool:
        x, y = cell
        return 0 <= x < self.width and 0 <= y < self.height

    def zones_at(self, cell: Cell, kind: str | None = None) -> list[Zone]:
        return [z for z in self.zones if cell in z.cells and (kind is None or z.kind == kind)]

    def cells_of_kind(self, kind: str) -> frozenset[Cell]:
        out: set[Cell] = set()
        for zone in self.zones:
            if zone.kind == kind:
                out |= zone.cells
        return frozenset(out)

    def obstacle_name(self, cell: Cell) -> str | None:
        if self.blocked_labels is None:
            return None
        return self.blocked_labels.get(cell)


def make_world(
    *,
    width: int,
    height: int,
    blocked: Iterable[Cell],
    zones: Iterable[Zone],
    map_id: str = 'test',
    scenario_id: str = 'test',
    world_hash: str = '',
    robots: Iterable[RobotStart] = (),
    chargers: Iterable[Cell] = (),
) -> World:
    """A World from plain data (tests and the classic fixture; no hash check)."""
    return World(
        map_id=map_id,
        scenario_id=scenario_id,
        world_hash=world_hash,
        width=width,
        height=height,
        blocked=frozenset(blocked),
        zones=tuple(zones),
        robots=tuple(robots),
        chargers=tuple(chargers),
    )


def _int(value: Any, what: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise WorldError(f'{what} must be an integer')
    return value


def _str(value: Any, what: str) -> str:
    if not isinstance(value, str) or value == '':
        raise WorldError(f'{what} must be a non-empty string')
    return value


def _pair(value: Any, what: str) -> Cell:
    if not isinstance(value, list) or len(value) != 2:
        raise WorldError(f'{what} must be [x, y]')
    return (_int(value[0], what), _int(value[1], what))


def world_from_json(doc: Any) -> World:
    """Validate a parsed `world.json` and build the World from its hashed payload."""
    if not isinstance(doc, dict):
        raise WorldError('world.json must be an object')
    payload = doc.get('hashPayload')
    if not isinstance(payload, dict):
        raise WorldError('world.json has no hashPayload')
    claimed = _str(doc.get('worldHash'), 'worldHash')
    try:
        actual = fnv1a64(canonical_json(payload))
    except CanonicalError as exc:
        raise WorldError(f'hashPayload is not canonical: {exc}') from exc
    if actual != claimed:
        raise WorldError(f'world hash mismatch: file says {claimed}, payload hashes to {actual}')
    if _int(payload.get('v'), 'hashPayload.v') != 1:
        raise WorldError('unsupported hashPayload version')

    map_id = _str(payload.get('map'), 'hashPayload.map')
    if doc.get('map') != map_id:
        raise WorldError('world.json map differs from hashPayload.map')
    width = _int(payload.get('w'), 'hashPayload.w')
    height = _int(payload.get('h'), 'hashPayload.h')
    if width < 1 or height < 1:
        raise WorldError('grid size must be positive')
    raw_blocked = payload.get('blocked')
    if not isinstance(raw_blocked, list):
        raise WorldError('hashPayload.blocked must be a list')
    blocked: set[Cell] = set()
    for key in raw_blocked:
        k = _int(key, 'blocked key')
        if not 0 <= k < width * height:
            raise WorldError(f'blocked key {k} is outside the grid')
        blocked.add((k % width, k // width))

    # The descriptive grid copy must equal the hashed one.
    grid = doc.get('grid')
    if not isinstance(grid, dict):
        raise WorldError('world.json has no grid')
    if grid.get('width') != width or grid.get('height') != height:
        raise WorldError('grid size differs from the hashed payload')
    if grid.get('blocked') != raw_blocked:
        raise WorldError('grid.blocked differs from the hashed payload')
    labels: dict[Cell, str] = {}
    raw_labels = grid.get('labels', {})
    if isinstance(raw_labels, dict):
        for key, name in raw_labels.items():
            if isinstance(name, str) and str(key).isdigit():
                k = int(key)
                labels[(k % width, k // width)] = name

    raw_zones = payload.get('zones')
    if not isinstance(raw_zones, list):
        raise WorldError('hashPayload.zones must be a list')
    described = doc.get('zones')
    if not isinstance(described, list) or len(described) != len(raw_zones):
        raise WorldError('world.json zones differ from the hashed payload')
    zones: list[Zone] = []
    for raw, desc in zip(raw_zones, described, strict=True):
        if not isinstance(raw, list) or len(raw) != 3 or not isinstance(raw[2], list):
            raise WorldError('hashPayload zone must be [id, kind, cells]')
        zone_id = _str(raw[0], 'zone id')
        kind = _str(raw[1], 'zone kind')
        if kind not in ZONE_KINDS:
            raise WorldError(f'unknown zone kind {kind}')
        cells = [_pair(c, f'zone {zone_id} cell') for c in raw[2]]
        if not isinstance(desc, dict) or desc.get('id') != zone_id or desc.get('kind') != kind:
            raise WorldError(f'zone {zone_id} differs from the hashed payload')
        desc_cells = desc.get('cells')
        if not isinstance(desc_cells, list) or [_pair(c, 'cell') for c in desc_cells] != cells:
            raise WorldError(f'zone {zone_id} cells differ from the hashed payload')
        name = desc.get('name') if isinstance(desc.get('name'), str) else zone_id
        label = desc.get('label') if isinstance(desc.get('label'), str) else name
        zones.append(Zone(zone_id, kind, frozenset(cells), name, label))

    chargers: list[Cell] = []
    for raw in payload.get('chargers', []):
        if not isinstance(raw, list) or len(raw) != 3:
            raise WorldError('hashPayload charger must be [id, x, y]')
        chargers.append((_int(raw[1], 'charger x'), _int(raw[2], 'charger y')))

    robots: list[RobotStart] = []
    raw_robots = doc.get('robots', [])
    if not isinstance(raw_robots, list):
        raise WorldError('world.json robots must be a list')
    for raw in raw_robots:
        if not isinstance(raw, dict):
            raise WorldError('robot entry must be an object')
        robot_id = _str(raw.get('id'), 'robot id')
        if not _ROBOT_ID.match(robot_id):
            raise WorldError(f'bad robot id {robot_id}')
        robots.append(RobotStart(robot_id, _pair(raw.get('cell'), f'{robot_id} cell')))

    return World(
        map_id=map_id,
        scenario_id=_str(doc.get('scenario'), 'scenario'),
        world_hash=claimed,
        width=width,
        height=height,
        blocked=frozenset(blocked),
        zones=tuple(zones),
        robots=tuple(robots),
        chargers=tuple(chargers),
        blocked_labels=labels,
    )


def load_world(path: str | Path) -> World:
    """Read and validate `<map>.world.json`; raises WorldError on any mismatch."""
    try:
        doc = json.loads(Path(path).read_text(encoding='utf-8'))
    except (OSError, json.JSONDecodeError) as exc:
        raise WorldError(f'cannot read {path}: {exc}') from exc
    return world_from_json(doc)
