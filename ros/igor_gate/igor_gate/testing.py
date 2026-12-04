"""Test signer for pytest and launch_testing (pure).

The real signer is the leash-bridge (TypeScript), the only holder of the fleet key. This module
lets tests sign plans, heartbeats and resets with a fixed test key, so the gate's geometry and
replay checks can be exercised on plans Leash never saw.
"""

from __future__ import annotations

import json
from collections.abc import Sequence
from typing import Any

from .auth import heartbeat_text, reset_text
from .gate import MoveData, PlanData
from .model import Cell
from .signing import hmac_hex, plan_id
from .world import canonical_json

TEST_KEY = 'igor-test-key-not-secret-0123456789'
TEST_SESSION = '9f2c4a1b7e3d5c60'
# What the bridge's Leash checks (igorRules); the gate refuses a body that lists fewer.
LEASH_RULES = ('S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9')
NO_PACKING: Cell = (-1, -1)

# One tick: (robot, to cell) or (robot, to cell, goal cell).
TickSpec = Sequence[tuple[Any, ...]]


def body(
    *,
    starts: Sequence[tuple[str, Cell]],
    ticks: Sequence[TickSpec],
    world_hash: str,
    map_id: str = 'fulfilment',
    scenario_id: str = 'night-pick',
    session: str = TEST_SESSION,
    seq: int = 1,
    issued_at_ms: int = 0,
    carrying: Sequence[str] = (),
    pallets: Sequence[tuple[Cell, int]] = (),
    packing: Cell = NO_PACKING,
    rules: Sequence[str] = LEASH_RULES,
) -> dict[str, Any]:
    order = [r for r, _c in starts]
    return {
        'carrying': [r for r in order if r in set(carrying)],
        'issuedAtMs': issued_at_ms,
        'map': map_id,
        'packing': [packing[0], packing[1]],
        'pallets': [[c[0], c[1], n] for c, n in pallets],
        'robots': [[r, c[0], c[1]] for r, c in starts],
        'rules': list(rules),
        'scenario': scenario_id,
        'seq': seq,
        'session': session,
        'ticks': [
            [[m[0], m[1][0], m[1][1], *(m[2] if len(m) > 2 and m[2] else (-1, -1))] for m in tick]
            for tick in ticks
        ],
        'v': 2,
        'worldHash': world_hash,
    }


def plan_from_canonical(canonical: str, signature: str, summary: str = '') -> PlanData:
    """Build the message fields from a canonical body (exactly what the bridge would send)."""
    doc = json.loads(canonical)
    return PlanData(
        plan_id=plan_id(canonical),
        map_id=doc['map'],
        scenario_id=doc['scenario'],
        world_hash=doc['worldHash'],
        session=doc['session'],
        seq=doc['seq'],
        issued_at=doc['issuedAtMs'] / 1000,
        robots=tuple(r[0] for r in doc['robots']),
        start_x=tuple(r[1] for r in doc['robots']),
        start_y=tuple(r[2] for r in doc['robots']),
        steps=tuple(
            (
                k,
                tuple(
                    MoveData(m[0], m[1], m[2], (m[3], m[4]) != (-1, -1), m[3], m[4]) for m in tick
                ),
            )
            for k, tick in enumerate(doc['ticks'])
        ),
        canonical=canonical,
        signature=signature,
        summary=summary,
    )


def signed_plan(doc: dict[str, Any], key: str = TEST_KEY) -> PlanData:
    canonical = canonical_json(doc)
    return plan_from_canonical(canonical, hmac_hex(key.encode(), canonical))


def heartbeat_mac(session: str, seq: int, stamp_ms: int, key: str = TEST_KEY) -> str:
    return hmac_hex(key.encode(), heartbeat_text(session, seq, stamp_ms))


def reset_mac(target: str, reason: str, session: str, seq: int, key: str = TEST_KEY) -> str:
    return hmac_hex(key.encode(), reset_text(target, reason, session, seq))
