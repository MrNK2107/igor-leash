"""World loading, canonical JSON, FNV-1a 64 and the frame conversion (pure)."""

from __future__ import annotations

import copy
import json
from pathlib import Path

import pytest
from igor_gate.world import (
    CanonicalError,
    WorldError,
    canonical_json,
    cell_center,
    cell_of,
    fnv1a64,
    load_world,
    robot_label,
    world_from_json,
)

REPO = Path(__file__).resolve().parents[3]
WORLD_JSON = REPO / 'ros' / 'igor_gazebo' / 'worlds' / 'fulfilment.world.json'
ROBOTS_YAML = REPO / 'ros' / 'igor_gazebo' / 'config' / 'fulfilment.night-pick.robots.yaml'


@pytest.fixture(scope='module')
def doc() -> dict:
    return json.loads(WORLD_JSON.read_text(encoding='utf-8'))


def test_fnv1a64_known_vectors() -> None:
    # Published FNV-1a 64 test vectors.
    assert fnv1a64('') == 'cbf29ce484222325'
    assert fnv1a64('a') == 'af63dc4c8601ec8c'
    assert fnv1a64('foobar') == '85944171f73967e8'


def test_canonical_json_sorts_keys_and_drops_whitespace() -> None:
    assert canonical_json({'b': [1, {'d': 2, 'c': None}], 'a': True}) == (
        '{"a":true,"b":[1,{"c":null,"d":2}]}'
    )
    assert canonical_json({'q': 'say "hi"\\'}) == '{"q":"say \\"hi\\"\\\\"}'


@pytest.mark.parametrize('bad', [1.5, {'x': 0.1}, 'caf\u00e9', 'tab\there', {'k': [float('nan')]}])
def test_canonical_json_refuses_non_integers_and_non_ascii(bad: object) -> None:
    with pytest.raises(CanonicalError):
        canonical_json(bad)


def test_exported_fulfilment_hash_recomputes(doc: dict) -> None:
    world = load_world(WORLD_JSON)
    assert world.world_hash == doc['worldHash']
    assert fnv1a64(canonical_json(doc['hashPayload'])) == doc['worldHash']
    assert (world.width, world.height) == (70, 50)
    assert len(world.blocked) == len(doc['hashPayload']['blocked'])
    assert [z.id for z in world.zones] == [z['id'] for z in doc['zones']]
    assert len(world.robots) == 6


def test_the_hash_matches_the_exporter_header(doc: dict) -> None:
    first = ROBOTS_YAML.read_text(encoding='utf-8').splitlines()[0]
    assert doc['worldHash'] in first


def test_one_edited_blocked_cell_fails(doc: dict) -> None:
    bad = copy.deepcopy(doc)
    bad['hashPayload']['blocked'] = bad['hashPayload']['blocked'][1:]
    bad['grid']['blocked'] = bad['hashPayload']['blocked']
    with pytest.raises(WorldError, match='hash mismatch'):
        world_from_json(bad)


def test_descriptive_copy_must_equal_the_hashed_payload(doc: dict) -> None:
    bad = copy.deepcopy(doc)
    bad['grid']['blocked'] = bad['grid']['blocked'][1:]
    with pytest.raises(WorldError, match='grid.blocked'):
        world_from_json(bad)
    bad = copy.deepcopy(doc)
    bad['zones'][0]['cells'] = bad['zones'][0]['cells'][1:]
    with pytest.raises(WorldError, match='cells differ'):
        world_from_json(bad)
    bad = copy.deepcopy(doc)
    bad['zones'][0]['kind'] = 'slow'
    with pytest.raises(WorldError):
        world_from_json(bad)


def test_cell_center_is_enu() -> None:
    assert cell_center((0, 0)) == (0.5, -0.5)
    assert cell_center((40, 32)) == (40.5, -32.5)
    assert cell_of(40.5, -32.5) == (40, 32)
    assert cell_of(40.99, -32.01) == (40, 32)


def test_cell_center_matches_the_exported_robot_poses(doc: dict) -> None:
    # robots.yaml is written by scripts/export-world.mjs (the TypeScript conversion).
    import yaml

    spawn = yaml.safe_load(ROBOTS_YAML.read_text(encoding='utf-8'))['robots']
    for robot in spawn:
        assert cell_center(tuple(robot['cell'])) == (robot['x'], robot['y'])


def test_robot_label() -> None:
    assert robot_label('robot-3') == 'Robot 3'
    assert robot_label('forklift') == 'forklift'
