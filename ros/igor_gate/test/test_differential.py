"""Python re-checks vs Leash on generated plans (igor-ros2 requirement 9.2, task 5).

`npm run ros:fixtures` writes plans on two maps with Leash's own per-rule violations (step and
robot). Python must agree on every plan and rule: same verdict and the same (tick, robot) pairs.
A disagreement is a bug in the Python re-check, never a reason to edit the fixture.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest
from igor_gate.signing import parse_body
from igor_gate.world import (
    World,
    Zone,
    canonical_json,
    fnv1a64,
    load_world,
    make_world,
)

from igor_gate import checks

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
FIXTURES = sorted((HERE / 'fixtures').glob('*.json'))
MIN_PER_RULE = 20


def fixture_world(doc: dict) -> World:
    world_doc = doc['world']
    if 'source' in world_doc:
        world = load_world(REPO / world_doc['source'])
        assert world.world_hash == doc['worldHash'], 'fixture made for another world'
        return world
    assert fnv1a64(canonical_json(world_doc)) == doc['worldHash']
    width = world_doc['width']
    return make_world(
        width=width,
        height=world_doc['height'],
        blocked=[(k % width, k // width) for k in world_doc['blocked']],
        zones=[
            Zone(z['id'], z['kind'], frozenset((x, y) for x, y in z['cells']), z['id'], z['label'])
            for z in world_doc['zones']
        ],
        map_id=doc['map'],
        world_hash=doc['worldHash'],
    )


def first_violation(found: list[tuple[int, str]]) -> tuple[int, frozenset[str]] | None:
    """The verdict as compared: None when the rule holds, else the first violating tick and
    the robots named at that tick. Both sides see the same state up to that tick; how many later
    ticks a rejected plan is reported for is message detail, not the verdict."""
    if not found:
        return None
    first = min(step for step, _ in found)
    return (first, frozenset(subject for step, subject in found if step == first))


def load(path: Path) -> tuple[dict, World]:
    doc = json.loads(path.read_text(encoding='utf-8'))
    return doc, fixture_world(doc)


def test_fixtures_exist_on_two_maps() -> None:
    maps = {json.loads(p.read_text(encoding='utf-8'))['map'] for p in FIXTURES}
    assert len(maps) >= 2, 'run npm run ros:fixtures'


@pytest.mark.parametrize('path', FIXTURES, ids=lambda p: p.stem)
def test_enough_plans_per_rule(path: Path) -> None:
    doc, _ = load(path)
    for rule in checks.RULES:
        bad = sum(1 for p in doc['plans'] if p['leash'][rule])
        clean = len(doc['plans']) - bad
        assert bad >= MIN_PER_RULE and clean >= MIN_PER_RULE, (rule, bad, clean)


@pytest.mark.parametrize('path', FIXTURES, ids=lambda p: p.stem)
def test_python_agrees_with_leash_on_every_plan(path: Path) -> None:
    doc, world = load(path)
    disagreements: list[str] = []
    for plan in doc['plans']:
        body = parse_body(plan['canonical'])
        assert body.world_hash == doc['worldHash']
        found = checks.check_all(world, body.timeline())
        for rule in checks.RULES:
            ours = first_violation([(v.step, v.subject) for v in found[rule]])
            theirs = first_violation([(s, subject) for s, subject in plan['leash'][rule]])
            if ours != theirs:
                disagreements.append(f'{plan["id"]} {rule}: python {ours} leash {theirs}')
    assert not disagreements, f'{len(disagreements)} disagreements:\n' + '\n'.join(
        disagreements[:40]
    )
