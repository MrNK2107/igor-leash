"""The gate's decision for one plan (pure; igor-ros2 requirement 4.2, igor-amr design 7.3).

Order (cheap and cryptographic first, geometry last); the first failure rejects:
  1 signature (`gate.signature`)       2 canonical form, schema, fields, and the rules Leash
                                         checked must include S1-S9 (`gate.schema`)
  3 world hash, map, fleet (`gate.world`)   4 replay, freshness, busy (`gate.replay`, `gate.busy`)
  5 stale start (`gate.stale`)         6 teleop active (`gate.teleop`)
  7 Python S1, S2, S4, S6, S9 (all five run)  8 Z3 proof of every straight segment (`gate.proof`)
Every signed plan was approved by Leash, so a rejection at 7 or 8 is also a `Finding:`.
"""

from __future__ import annotations

import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from typing import Literal

from . import checks
from .model import Move, Timeline, Violation
from .proof import ProofReport, prove_plan
from .signing import BodyError, PlanBody, parse_body, plan_id, verify_signature
from .world import World, cell_center, robot_label

FRESHNESS_S = 30.0
STALE_TOLERANCE_M = 0.25
# Rules the bridge's Leash must have run on a plan (the signed body lists them). A body that
# lists fewer was verified by an older or narrower Leash, so the gate refuses it.
REQUIRED_LEASH_RULES = ('S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9')


@dataclass(frozen=True)
class MoveData:
    robot: str
    to_x: int
    to_y: int
    has_goal: bool
    goal_x: int
    goal_y: int


@dataclass(frozen=True)
class PlanData:
    """Pure mirror of igor_interfaces/Plan (the node converts the message)."""

    plan_id: str
    map_id: str
    scenario_id: str
    world_hash: str
    session: str
    seq: int
    issued_at: float
    robots: tuple[str, ...]
    start_x: tuple[int, ...]
    start_y: tuple[int, ...]
    steps: tuple[tuple[int, tuple[MoveData, ...]], ...]
    canonical: str
    signature: str
    summary: str = ''


@dataclass(frozen=True)
class GateMemory:
    session: str | None = None
    last_seq: int = -1


@dataclass(frozen=True)
class Decision:
    status: Literal['approved', 'rejected']
    plan_id: str
    violations: tuple[Violation, ...]
    memory: GateMemory
    body: PlanBody | None = None
    proof: ProofReport | None = None
    findings: tuple[str, ...] = field(default_factory=tuple)

    @property
    def approved(self) -> bool:
        return self.status == 'approved'


Prover = Callable[[Timeline, World], ProofReport]


def _reject(pid: str, memory: GateMemory, *violations: Violation, **kw: object) -> Decision:
    return Decision('rejected', pid, tuple(violations), memory, **kw)  # type: ignore[arg-type]


def fields_match(plan: PlanData, body: PlanBody) -> str | None:
    """None when every informational field equals the canonical body, else what differs."""
    if plan.plan_id != plan_id(plan.canonical):
        return 'plan id'
    if (plan.map_id, plan.scenario_id) != (body.map_id, body.scenario_id):
        return 'map or scenario'
    if plan.world_hash != body.world_hash:
        return 'world hash'
    if (plan.session, plan.seq) != (body.session, body.seq):
        return 'session or sequence number'
    if not math.isfinite(plan.issued_at) or abs(plan.issued_at * 1000 - body.issued_at_ms) > 1:
        return 'issue time'
    if plan.robots != body.robots:
        return 'robot list'
    starts = tuple(body.starts[r] for r in body.robots)
    if tuple(zip(plan.start_x, plan.start_y, strict=False)) != starts or len(plan.start_x) != len(
        plan.start_y
    ):
        return 'start cells'
    if len(plan.steps) != len(body.ticks):
        return 'tick count'
    for k, ((tick, moves), body_moves) in enumerate(zip(plan.steps, body.ticks, strict=True)):
        if tick != k:
            return 'tick numbers'
        as_moves = tuple(
            Move(m.robot, (m.to_x, m.to_y), (m.goal_x, m.goal_y) if m.has_goal else None)
            for m in moves
        )
        if as_moves != body_moves:
            return f'moves of tick {k}'
    return None


def decide(
    plan: PlanData,
    world: World,
    memory: GateMemory,
    odom: Mapping[str, tuple[float, float]],
    now_s: float,
    key: bytes,
    *,
    executor_status: str = 'idle',
    teleop_robot: str | None = None,
    prover: Prover | None = None,
) -> Decision:
    pid = plan_id(plan.canonical) if isinstance(plan.canonical, str) else ''

    # 1 signature
    if not verify_signature(plan.canonical, plan.signature, key):
        return _reject(
            pid,
            memory,
            Violation('gate.signature', 'The plan is not signed by Leash, so it was refused.'),
        )

    # 2 canonical form, schema and informational fields
    try:
        body = parse_body(plan.canonical)
    except BodyError as exc:
        return _reject(pid, memory, Violation('gate.schema', str(exc)))
    differs = fields_match(plan, body)
    if differs is not None:
        return _reject(
            pid,
            memory,
            Violation(
                'gate.schema', f'The plan message disagrees with its signed body ({differs}).'
            ),
        )
    missing = [r for r in REQUIRED_LEASH_RULES if r not in body.rules]
    if missing:
        return _reject(
            pid,
            memory,
            Violation(
                'gate.schema',
                f'Leash did not check rule {", ".join(missing)} on this plan, so it was refused.',
            ),
            body=body,
        )

    # 3 world
    if body.world_hash != world.world_hash or body.map_id != world.map_id:
        return _reject(
            pid,
            memory,
            Violation(
                'gate.world',
                f'The plan was made for world {body.map_id} {body.world_hash}, but the gate runs '
                f'{world.map_id} {world.world_hash}.',
            ),
        )
    fleet = sorted(r.id for r in world.robots)
    if world.robots and sorted(body.robots) != fleet:
        return _reject(
            pid,
            memory,
            Violation('gate.world', 'The plan does not list every robot in the warehouse.'),
        )

    # 4 replay, freshness, busy executor
    if executor_status == 'running':
        return _reject(
            pid, memory, Violation('gate.busy', 'The fleet is still running another plan.')
        )
    if body.session == memory.session:
        if body.seq <= memory.last_seq:
            return _reject(
                pid,
                memory,
                Violation(
                    'gate.replay',
                    f'Plan number {body.seq} was already used (last accepted {memory.last_seq}).',
                ),
            )
    elif executor_status not in ('idle', 'done', 'holding'):
        return _reject(
            pid,
            memory,
            Violation('gate.replay', 'A new signing session is accepted only while robots rest.'),
        )
    age = now_s - body.issued_at_ms / 1000
    if abs(age) > FRESHNESS_S:
        return _reject(
            pid,
            memory,
            Violation(
                'gate.replay',
                f'The plan was issued {age:.0f} s away from the gate clock (limit '
                f'{FRESHNESS_S:.0f} s).',
            ),
        )

    # 5 stale start
    for robot in body.robots:
        pose = odom.get(robot)
        cx, cy = cell_center(body.starts[robot])
        if pose is None:
            return _reject(
                pid,
                memory,
                Violation(
                    'gate.stale', f'No position is known for {robot_label(robot)}.', -1, robot
                ),
            )
        off = math.hypot(pose[0] - cx, pose[1] - cy)
        if not math.isfinite(off) or off > STALE_TOLERANCE_M:
            sx, sy = body.starts[robot]
            return _reject(
                pid,
                memory,
                Violation(
                    'gate.stale',
                    f'{robot_label(robot)} is {off:.2f} m from its planned start cell '
                    f'({sx}, {sy}).',
                    -1,
                    robot,
                ),
            )

    # 6 teleop
    if teleop_robot is not None:
        return _reject(
            pid,
            memory,
            Violation(
                'gate.teleop',
                f'{teleop_robot} is under manual control, so no plan is accepted.',
            ),
        )

    # 7 cell re-checks
    timeline = body.timeline()
    found = [v for vs in checks.check_all(world, timeline).values() for v in vs]
    if found:
        findings = tuple(
            f'Finding: gate re-check {v.rule} rejected plan {pid} that Leash approved: '
            f'{v.subject or "fleet"} tick {v.step + 1}: {v.message}'
            for v in found
        )
        return _reject(pid, memory, *found, body=body, findings=findings)

    # 8 Z3 proof
    report = (prover or prove_plan)(timeline, world)
    if report.status != 'proved':
        fail = report.first_failure
        if report.status == 'timeout' or fail is None:
            message = 'The motion proof timed out, so the plan was rejected.'
            finding = f'Finding: Z3 timed out on plan {pid}; cell checks had passed.'
            subject, step = (fail.robot, fail.tick) if fail else ('', -1)
        else:
            message = (
                f"{robot_label(fail.robot)}'s straight move at tick {fail.tick + 1} would pass "
                f'within 0.3 m of {fail.zone_label}, a {fail.zone_kind} zone.'
            )
            qx, qy = fail.witness if fail.witness else (0, 0)
            finding = (
                f'Finding: Z3 rejected plan {pid}: {fail.robot} tick {fail.tick + 1} segment '
                f'({fail.a[0]},{fail.a[1]})->({fail.b[0]},{fail.b[1]}) within 0.3 m of '
                f'{fail.zone_id} at ({float(qx):.3f}, {float(qy):.3f}); cell checks had passed.'
            )
            subject, step = fail.robot, fail.tick
        return _reject(
            pid,
            memory,
            Violation('gate.proof', message, step, subject),
            body=body,
            proof=report,
            findings=(finding,),
        )

    return Decision(
        'approved',
        pid,
        (),
        GateMemory(body.session, body.seq),
        body=body,
        proof=report,
    )
