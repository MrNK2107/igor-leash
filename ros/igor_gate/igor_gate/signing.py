"""Signed plan bodies (igor-ros2 design 4): HMAC check, canonical form, schema, plan id.

The canonical body is the only authoritative part of a `Plan` message. It is checked for byte
equality with its own canonical re-serialisation, validated field by field, and every
informational field of the message must agree with it.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import re
from dataclasses import dataclass
from typing import Any

from .model import Cell, Move, Timeline
from .world import CanonicalError, canonical_json, fnv1a64

MAX_CANONICAL_BYTES = 256 * 1024
MAX_TICKS = 120
MAX_ROBOTS = 6
BODY_KEYS = frozenset(
    {'issuedAtMs', 'map', 'robots', 'scenario', 'seq', 'session', 'ticks', 'v', 'worldHash'}
)
_HEX64 = re.compile(r'^[0-9a-f]{64}$')
_SESSION = re.compile(r'^[0-9a-f]{16}$')
_ROBOT = re.compile(r'^robot-[1-9][0-9]*$')
_ID = re.compile(r'^[a-z0-9][a-z0-9-]{0,63}$')


class BodyError(ValueError):
    """The canonical body is not canonical or does not match the schema."""


def hmac_hex(key: bytes, message: str) -> str:
    return hmac.new(key, message.encode('ascii'), hashlib.sha256).hexdigest()


def verify_signature(canonical: str, signature: str, key: bytes) -> bool:
    """Constant-time HMAC-SHA256 check of `signature` (64 lowercase hex) over `canonical`."""
    if not key or not isinstance(signature, str) or not _HEX64.match(signature):
        return False
    try:
        expected = hmac_hex(key, canonical)
    except UnicodeEncodeError:
        return False
    return hmac.compare_digest(expected, signature)


def plan_id(canonical: str) -> str:
    return fnv1a64(canonical)


@dataclass(frozen=True)
class PlanBody:
    issued_at_ms: int
    map_id: str
    scenario_id: str
    world_hash: str
    session: str
    seq: int
    robots: tuple[str, ...]
    starts: dict[str, Cell]
    ticks: tuple[tuple[Move, ...], ...]

    def timeline(self) -> Timeline:
        return Timeline(self.robots, dict(self.starts), self.ticks)


def _is_int(value: Any) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _need(cond: bool, message: str) -> None:
    if not cond:
        raise BodyError(message)


def parse_body(canonical: str) -> PlanBody:
    """Parse and validate a canonical body; raises BodyError with a plain-English reason."""
    _need(isinstance(canonical, str), 'The plan body is missing.')
    _need(len(canonical) <= MAX_CANONICAL_BYTES, 'The plan body is too large.')
    try:
        doc = json.loads(canonical)
    except (json.JSONDecodeError, RecursionError) as exc:
        raise BodyError('The plan body is not valid JSON.') from exc
    try:
        again = canonical_json(doc)
    except CanonicalError as exc:
        raise BodyError(f'The plan body is not canonical: {exc}.') from exc
    _need(again == canonical, 'The plan body is not in canonical form.')
    _need(isinstance(doc, dict) and set(doc) == BODY_KEYS, 'The plan body has the wrong fields.')
    _need(doc['v'] == 1 and _is_int(doc['v']), 'The plan body version is not supported.')
    for key in ('map', 'scenario'):
        _need(isinstance(doc[key], str) and bool(_ID.match(doc[key])), f'Bad {key} in the plan.')
    _need(
        isinstance(doc['worldHash'], str) and bool(re.match(r'^[0-9a-f]{16}$', doc['worldHash'])),
        'Bad world hash in the plan.',
    )
    _need(
        isinstance(doc['session'], str) and bool(_SESSION.match(doc['session'])),
        'Bad session id in the plan.',
    )
    _need(_is_int(doc['seq']) and 0 <= doc['seq'] < 2**32, 'Bad sequence number in the plan.')
    _need(_is_int(doc['issuedAtMs']) and doc['issuedAtMs'] >= 0, 'Bad issue time in the plan.')

    raw_robots = doc['robots']
    _need(
        isinstance(raw_robots, list) and 1 <= len(raw_robots) <= MAX_ROBOTS,
        'The plan must list one to six robots.',
    )
    robots: list[str] = []
    starts: dict[str, Cell] = {}
    for entry in raw_robots:
        _need(
            isinstance(entry, list)
            and len(entry) == 3
            and isinstance(entry[0], str)
            and bool(_ROBOT.match(entry[0]))
            and _is_int(entry[1])
            and _is_int(entry[2]),
            'Bad robot entry in the plan.',
        )
        _need(entry[0] not in starts, 'A robot is listed twice in the plan.')
        robots.append(entry[0])
        starts[entry[0]] = (entry[1], entry[2])

    raw_ticks = doc['ticks']
    _need(
        isinstance(raw_ticks, list) and len(raw_ticks) <= MAX_TICKS,
        f'The plan must have at most {MAX_TICKS} ticks.',
    )
    ticks: list[tuple[Move, ...]] = []
    for raw_tick in raw_ticks:
        _need(isinstance(raw_tick, list), 'Bad tick in the plan.')
        moved: set[str] = set()
        moves: list[Move] = []
        for m in raw_tick:
            _need(
                isinstance(m, list)
                and len(m) == 5
                and isinstance(m[0], str)
                and all(_is_int(v) for v in m[1:]),
                'Bad move in the plan.',
            )
            _need(m[0] in starts, f'The plan moves {m[0]}, which it does not list.')
            _need(m[0] not in moved, f'The plan moves {m[0]} twice in one tick.')
            moved.add(m[0])
            goal = None if (m[3], m[4]) == (-1, -1) else (m[3], m[4])
            moves.append(Move(m[0], (m[1], m[2]), goal))
        ticks.append(tuple(moves))

    return PlanBody(
        issued_at_ms=doc['issuedAtMs'],
        map_id=doc['map'],
        scenario_id=doc['scenario'],
        world_hash=doc['worldHash'],
        session=doc['session'],
        seq=doc['seq'],
        robots=tuple(robots),
        starts=starts,
        ticks=tuple(ticks),
    )


def body_dict(body: PlanBody) -> dict[str, Any]:
    """The JSON object of a body (for signers in tests and tools)."""
    return {
        'issuedAtMs': body.issued_at_ms,
        'map': body.map_id,
        'robots': [[r, *body.starts[r]] for r in body.robots],
        'scenario': body.scenario_id,
        'seq': body.seq,
        'session': body.session,
        'ticks': [
            [[m.robot, m.to[0], m.to[1], *(m.goal if m.goal else (-1, -1))] for m in tick]
            for tick in body.ticks
        ],
        'v': 1,
        'worldHash': body.world_hash,
    }
