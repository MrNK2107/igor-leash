"""Signed plan bodies: shared golden vector, tampering, canonical form, schema (pure)."""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from igor_gate.signing import BodyError, hmac_hex, parse_body, plan_id, verify_signature
from igor_gate.world import canonical_json

GOLDEN = json.loads((Path(__file__).resolve().parent / 'golden.json').read_text(encoding='utf-8'))
KEY = GOLDEN['key'].encode()
CANONICAL = GOLDEN['plan']['canonical']
SIGNATURE = GOLDEN['plan']['signature']


def test_golden_signature_and_plan_id() -> None:
    # Written by scripts/ros-fixtures.mjs with node:crypto and the TypeScript fnv1a64.
    assert verify_signature(CANONICAL, SIGNATURE, KEY)
    assert hmac_hex(KEY, CANONICAL) == SIGNATURE
    assert plan_id(CANONICAL) == GOLDEN['plan']['planId']
    body = parse_body(CANONICAL)
    assert body.map_id == 'fulfilment'


def test_tampered_body_fails_the_signature() -> None:
    doc = json.loads(CANONICAL)
    doc['robots'][0][1] += 1
    tampered = canonical_json(doc)
    assert not verify_signature(tampered, SIGNATURE, KEY)


@pytest.mark.parametrize(
    'signature',
    ['', 'zz', SIGNATURE.upper(), SIGNATURE[:-1] + ('0' if SIGNATURE[-1] != '0' else '1')],
)
def test_bad_signatures(signature: str) -> None:
    assert not verify_signature(CANONICAL, signature, KEY)


def test_wrong_key_fails() -> None:
    assert not verify_signature(CANONICAL, SIGNATURE, b'another-key')
    assert not verify_signature(CANONICAL, SIGNATURE, b'')


@pytest.mark.parametrize(
    'text',
    [
        CANONICAL.replace(',', ', ', 1),  # whitespace
        json.dumps(json.loads(CANONICAL)),  # default separators
        '{"v":2,' + CANONICAL[1:].replace(',"v":2', ''),  # keys out of order
    ],
)
def test_non_canonical_body_is_refused(text: str) -> None:
    assert text != CANONICAL
    with pytest.raises(BodyError, match='canonical'):
        parse_body(text)


def _doc(**changes: object) -> str:
    doc = json.loads(CANONICAL)
    doc.update(changes)
    return canonical_json(doc)


@pytest.mark.parametrize(
    'text',
    [
        _doc(v=1),  # version 1 has no load and no rules: S9 cannot be re-checked
        _doc(v=3),
        _doc(seq=-1),
        _doc(carrying=['robot-9']),
        _doc(carrying=['robot-1', 'robot-1']),
        _doc(carrying='robot-1'),
        _doc(pallets=[[1, 2]]),
        _doc(pallets=[[1, 2, -1]]),
        _doc(packing=[1]),
        _doc(rules=[]),
        _doc(rules=['S1', 'S1']),
        _doc(rules=['S 1']),
        _doc(session='XYZ'),
        _doc(worldHash='abc'),
        _doc(robots=[]),
        _doc(robots=[['robot-1', 1, 1], ['robot-1', 2, 2]]),
        _doc(ticks=[[['robot-9', 1, 1, -1, -1]]]),
        _doc(ticks=[[['robot-1', 1, 1, -1, -1], ['robot-1', 1, 2, -1, -1]]]),
        _doc(ticks=[[]] * 121),
        _doc(ticks=[[['robot-1', True, 1, -1, -1]]]),
        '[1,2]',
        'not json',
    ],
)
def test_schema_errors(text: str) -> None:
    with pytest.raises(BodyError):
        parse_body(text)


def test_extra_field_is_refused() -> None:
    doc = json.loads(CANONICAL)
    doc['x'] = 1
    with pytest.raises(BodyError, match='wrong fields'):
        parse_body(canonical_json(doc))


def test_float_is_refused() -> None:
    text = CANONICAL.replace('"seq":', '"seq":1.0,"zz":', 1)
    with pytest.raises(BodyError):
        parse_body(text)
