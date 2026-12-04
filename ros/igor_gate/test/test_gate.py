"""gate.decide: each failure stops at the right check, in order (pure)."""

from __future__ import annotations

import dataclasses
from pathlib import Path

import pytest
from igor_gate.gate import GateMemory, decide
from igor_gate.testing import TEST_KEY, TEST_SESSION, body, signed_plan
from igor_gate.world import World, cell_center, load_world

REPO = Path(__file__).resolve().parents[3]
KEY = TEST_KEY.encode()
NOW = 100.0


@pytest.fixture(scope='module')
def world() -> World:
    return load_world(REPO / 'ros' / 'igor_gazebo' / 'worlds' / 'fulfilment.world.json')


def starts(world: World, **moved: tuple[int, int]) -> list[tuple[str, tuple[int, int]]]:
    out = []
    for r in world.robots:
        out.append((r.id, moved.get(r.id.replace('-', '_'), r.cell)))
    return out


def odom_at(cells: list[tuple[str, tuple[int, int]]]) -> dict[str, tuple[float, float]]:
    return {r: cell_center(c) for r, c in cells}


def make(world: World, ticks: list, cells=None, **kw) -> tuple:
    cells = cells or starts(world)
    doc = body(
        starts=cells,
        ticks=ticks,
        world_hash=kw.pop('world_hash', world.world_hash),
        issued_at_ms=kw.pop('issued_at_ms', int(NOW * 1000)),
        **kw,
    )
    return signed_plan(doc), odom_at(cells)


FRESH = GateMemory()


def run(world: World, plan, odom, memory=FRESH, **kw):
    return decide(plan, world, memory, odom, NOW, KEY, **kw)


def free_step(world: World, robot: str) -> tuple[int, int]:
    """A neighbouring cell the robot may enter: in the grid, unblocked, in no zone, unoccupied."""
    x, y = next(r.cell for r in world.robots if r.id == robot)
    taken = {r.cell for r in world.robots}
    for c in ((x, y - 1), (x + 1, y), (x - 1, y), (x, y + 1)):
        if world.in_grid(c) and c not in world.blocked and not world.zones_at(c) and c not in taken:
            return c
    raise AssertionError(f'{robot} has no free neighbour')


def test_clean_plan_is_approved_with_a_proof(world: World) -> None:
    plan, odom = make(world, [[('robot-1', free_step(world, 'robot-1'))]], seq=4)
    d = run(world, plan, odom)
    assert d.approved, d.violations
    assert d.memory == GateMemory(TEST_SESSION, 4)
    assert d.proof is not None and d.proof.status == 'proved' and d.proof.checked == 6
    assert d.findings == ()


def test_signature_comes_first(world: World) -> None:
    plan, odom = make(world, [[('robot-1', (999, 999))]], world_hash='0000000000000000')
    bad = dataclasses.replace(plan, signature='0' * 64)
    d = run(world, bad, odom)
    assert [v.rule for v in d.violations] == ['gate.signature']


def test_wrong_key(world: World) -> None:
    doc = body(starts=starts(world), ticks=[], world_hash=world.world_hash)
    d = run(world, signed_plan(doc, key='some-other-key-entirely'), odom_at(starts(world)))
    assert [v.rule for v in d.violations] == ['gate.signature']


def test_schema_before_world(world: World) -> None:
    plan, odom = make(world, [], world_hash='0000000000000000')
    # Informational field disagrees with the signed body.
    d = run(world, dataclasses.replace(plan, seq=plan.seq + 1), odom)
    assert [v.rule for v in d.violations] == ['gate.schema']
    d = run(world, dataclasses.replace(plan, start_x=(0, *plan.start_x[1:])), odom)
    assert [v.rule for v in d.violations] == ['gate.schema']


def test_world_hash_before_replay(world: World) -> None:
    plan, odom = make(world, [], world_hash='0123456789abcdef', seq=1)
    d = run(world, plan, odom, GateMemory(TEST_SESSION, 5))
    assert [v.rule for v in d.violations] == ['gate.world']
    assert (
        '0123456789abcdef' in d.violations[0].message
        and world.world_hash in d.violations[0].message
    )


def test_plan_must_list_the_whole_fleet(world: World) -> None:
    plan, odom = make(world, [], cells=starts(world)[:5])
    assert [v.rule for v in run(world, plan, odom).violations] == ['gate.world']


def test_replay_before_stale(world: World) -> None:
    plan, _ = make(world, [], seq=5)
    far = {r: (0.0, 0.0) for r in plan.robots}
    d = run(world, plan, far, GateMemory(TEST_SESSION, 5))
    assert [v.rule for v in d.violations] == ['gate.replay']
    # A higher seq in the same session passes replay and then fails stale.
    plan, _ = make(world, [], seq=6)
    assert [v.rule for v in run(world, plan, far, GateMemory(TEST_SESSION, 5)).violations] == [
        'gate.stale'
    ]


def test_expired_plan(world: World) -> None:
    plan, odom = make(world, [], issued_at_ms=int((NOW - 31) * 1000))
    assert [v.rule for v in run(world, plan, odom).violations] == ['gate.replay']
    plan, odom = make(world, [], issued_at_ms=int((NOW - 29) * 1000))
    assert run(world, plan, odom).approved


def test_new_session_only_while_resting(world: World) -> None:
    plan, odom = make(world, [], session='aaaaaaaaaaaaaaaa')
    d = run(world, plan, odom, GateMemory(TEST_SESSION, 3), executor_status='running')
    assert [v.rule for v in d.violations] == ['gate.busy']
    assert run(world, plan, odom, GateMemory(TEST_SESSION, 3), executor_status='done').approved


def test_stale_start(world: World) -> None:
    plan, odom = make(world, [])
    x, y = odom['robot-3']
    odom = {**odom, 'robot-3': (x + 0.3, y)}
    d = run(world, plan, odom)
    assert [(v.rule, v.subject) for v in d.violations] == [('gate.stale', 'robot-3')]
    odom = {**odom, 'robot-3': (x + 0.2, y)}
    assert run(world, plan, odom).approved
    missing = {k: v for k, v in odom.items() if k != 'robot-4'}
    assert [v.rule for v in run(world, plan, missing).violations] == ['gate.stale']


def test_teleop_before_geometry(world: World) -> None:
    plan, odom = make(world, [[('robot-1', (999, 999))]])
    d = run(world, plan, odom, teleop_robot='robot_1')
    assert [v.rule for v in d.violations] == ['gate.teleop']


def test_cell_checks_reject_and_log_a_finding(world: World) -> None:
    # A robot drives into the nearest rack or wall cell in a straight line: S4. The test signer
    # signed it, as Leash never would.
    found = [
        (r.id, (r.cell[0] + dx * k, r.cell[1] + dy * k))
        for r in world.robots
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1))
        for k in range(1, 5)
        if (r.cell[0] + dx * k, r.cell[1] + dy * k) in world.blocked
    ]
    assert found
    robot, target = found[0]
    plan, odom = make(world, [[(robot, target)]])
    d = run(world, plan, odom)
    assert not d.approved and {v.rule for v in d.violations} == {'S4'}
    assert d.proof is None  # Z3 is skipped when the cell checks fail
    assert d.findings and d.findings[0].startswith('Finding: gate re-check S4')
    assert d.memory == GateMemory()  # rejections never advance the replay memory


def test_z3_rejects_a_diagonal_past_the_dock_edge_corner(world: World) -> None:
    # robot-3 moved to (67, 14) beside dock edge 1 (cells x 67-69, y 15-17). The 2-cell
    # diagonal to (66, 15) sweeps (66, 14) then (66, 15) for the cell checks, but the straight
    # line passes the zone's corner at (67, 15).
    cells = starts(world, robot_3=(67, 14))
    plan, odom = make(world, [[('robot-3', (66, 15))]], cells=cells)
    d = run(world, plan, odom)
    assert [v.rule for v in d.violations] == ['gate.proof']
    assert d.violations[0].subject == 'robot-3' and d.violations[0].step == 0
    assert 'dock edge' in d.violations[0].message
    assert d.proof is not None and d.proof.status == 'counterexample'
    assert d.findings[0].startswith('Finding: Z3 rejected plan ')
    assert 'zone-dock-edge-1' in d.findings[0]


def test_body_without_s9_checked_is_refused(world: World) -> None:
    """A body whose Leash did not run S9 (or any of S1-S9) is refused before any geometry."""
    step = free_step(world, 'robot-1')
    plan, odom = make(world, [[('robot-1', step)]], rules=('S1', 'S2', 'S3', 'S4', 'S5', 'S6',
                                                          'S7', 'S8'))  # fmt: skip
    d = run(world, plan, odom)
    assert [v.rule for v in d.violations] == ['gate.schema']
    assert 'S9' in d.violations[0].message
    assert d.body is not None and 'S9' not in d.body.rules


def test_approved_verdict_carries_the_leash_rules(world: World) -> None:
    plan, odom = make(world, [[('robot-1', free_step(world, 'robot-1'))]])
    d = run(world, plan, odom)
    assert d.approved and d.body is not None
    assert d.body.rules == tuple(f'S{i}' for i in range(1, 10))


def test_loaded_two_cell_move_is_an_s9_finding(world: World) -> None:
    """Leash would never sign this; if it did, the gate's S9 re-check rejects it with a Finding."""
    x, y = next(r.cell for r in world.robots if r.id == 'robot-1')
    taken = {r.cell for r in world.robots}

    def free(c: tuple[int, int]) -> bool:
        return (
            world.in_grid(c) and c not in world.blocked and not world.zones_at(c) and c not in taken
        )

    far = next(
        (x + 2 * dx, y + 2 * dy)
        for dx, dy in ((0, -1), (1, 0), (-1, 0), (0, 1))
        if free((x + dx, y + dy)) and free((x + 2 * dx, y + 2 * dy))
    )
    plan, odom = make(world, [[('robot-1', far)]], carrying=('robot-1',))
    d = run(world, plan, odom)
    assert [v.rule for v in d.violations] == ['S9']
    assert 'carrying a pallet' in d.violations[0].message
    assert d.findings and d.findings[0].startswith('Finding: gate re-check S9')
    unloaded, odom = make(world, [[('robot-1', far)]], seq=2)
    assert run(world, unloaded, odom).approved
