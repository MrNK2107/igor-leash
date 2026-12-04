"""Lift deck and loaded motion (pure; igor-amr requirement 14.2, rule S9, design 17 Q1).

The executor's per-robot step is driven through whole manoeuvres with the exact unicycle
integrator: a pickup (arrive unloaded, turn, raise, drive away loaded), a loaded corner and a
delivery (arrive loaded, lower, then turn away unloaded). Each asserts the order of phases and
the loaded caps from its own trace.
"""

from __future__ import annotations

import math

from igor_executor.controller import Gains, Pose, integrate
from igor_executor.lift import (
    DECK_DOWN_M,
    DECK_MOVE_S,
    DECK_UP_M,
    LOADED_V_MAX,
    LOADED_W_MAX,
    Deck,
    deck_settled,
    lift_step,
    loaded_gains,
)
from igor_gate.world import cell_center

DT = 0.05


def drive(pose: Pose, target, *, loaded: bool, deck: Deck, t: float, max_s: float = 30.0):
    """Run the step until the robot is within 0.03 m of `target`; returns the trace."""
    trace = []
    end = t + max_s
    while t < end:
        out = lift_step(pose=pose, target=target, loaded=loaded, deck=deck, now=t)
        trace.append((t, out, pose, deck.up))
        deck = out.deck
        pose = integrate(pose, out.v, out.w, DT)
        t += DT
        if math.hypot(target[0] - pose.x, target[1] - pose.y) < 0.03 and out.phase == 'drive':
            break
    return pose, deck, t, trace


def phases(trace) -> list[str]:
    out: list[str] = []
    for _t, step, _p, _up in trace:
        if not out or out[-1] != step.phase:
            out.append(step.phase)
    return out


def test_loaded_gains_cap_speed_and_turn_rate() -> None:
    g = loaded_gains()
    assert g.v_max == LOADED_V_MAX == 0.5
    assert g.w_max == LOADED_W_MAX == 0.5
    assert Gains().v_max > g.v_max and Gains().w_max > g.w_max


def test_pickup_turns_before_lifting_then_drives_loaded() -> None:
    """Robot on the aisle end (1, 0) facing east (it drove in from the west); the pallet is on.
    Its first loaded move backs out west to (0, 0): a 180-degree turn, made with the deck down."""
    pose = Pose(*cell_center((1, 0)), 0.0)
    target = cell_center((0, 0))
    pose, deck, _t, trace = drive(pose, target, loaded=True, deck=Deck(), t=0.0)
    assert phases(trace) == ['turn', 'raise', 'deck', 'drive']
    raised = next(i for i, (_t, s, _p, _u) in enumerate(trace) if s.phase == 'raise')
    turning = [s for _t, s, _p, _u in trace[:raised]]
    assert all(s.v == 0.0 for s in turning), 'no driving before the deck is up'
    assert trace[raised][1].command_deck == DECK_UP_M
    # Facing the loaded move (west) when the deck goes up.
    yaw = trace[raised][2].yaw
    assert abs(abs(yaw) - math.pi) < 0.06
    waiting = [s for _t, s, _p, _u in trace if s.phase == 'deck']
    assert waiting and all(s.v == 0.0 and s.w == 0.0 for s in waiting)
    assert len(waiting) * DT >= DECK_MOVE_S - DT
    loaded = [s for _t, s, _p, up in trace if s.phase == 'drive']
    assert all(up for _t, s, _p, up in trace if s.phase == 'drive')
    assert max(s.v for s in loaded) <= LOADED_V_MAX + 1e-9
    assert max(abs(s.w) for s in loaded) <= LOADED_W_MAX + 1e-9
    assert max(s.v for s in loaded) > 0.3, 'it does drive'
    assert deck.up
    assert math.hypot(pose.x - target[0], pose.y - target[1]) < 0.03


def test_loaded_corner_turns_at_most_half_a_radian_per_second() -> None:
    pose = Pose(*cell_center((0, 0)), 0.0)  # facing east (+x), deck up, carrying
    deck = Deck(True, -10.0)
    pose, deck, t, trace = drive(pose, cell_center((1, 0)), loaded=True, deck=deck, t=0.0)
    # 90-degree corner: next cell is south in the World, which is -y in ROS.
    pose, deck, _t, trace2 = drive(pose, cell_center((1, 1)), loaded=True, deck=deck, t=t)
    steps = [s for _t, s, _p, _u in trace + trace2]
    assert {s.phase for s in steps} == {'drive'}, 'the deck stays up through a corner'
    assert max(abs(s.w) for s in steps) <= LOADED_W_MAX + 1e-9
    assert max(s.v for s in steps) <= LOADED_V_MAX + 1e-9
    assert any(abs(s.w) > 0.4 for s in steps), 'it does turn'


def test_delivery_lowers_before_turning() -> None:
    """Arrived loaded at the packing station facing east; the plan now has it unloaded and its
    next move goes north. The deck comes down first, then it turns."""
    pose = Pose(*cell_center((5, 5)), 0.0)
    deck = Deck(True, -10.0)
    target = cell_center((5, 4))
    pose, deck, _t, trace = drive(pose, target, loaded=False, deck=deck, t=0.0)
    assert phases(trace)[:3] == ['lower', 'deck', 'drive']
    assert trace[0][1].command_deck == DECK_DOWN_M
    before_down = [s for _t, s, _p, _u in trace if s.phase in ('lower', 'deck')]
    assert all(s.v == 0.0 and s.w == 0.0 for s in before_down), 'no turn under a raised deck'
    assert not deck.up
    # Unloaded again: the normal (faster) turn rate is allowed.
    assert max(abs(s.w) for _t, s, _p, _u in trace) > LOADED_W_MAX


def test_a_waiting_loaded_robot_keeps_its_deck_down_until_it_moves() -> None:
    out = lift_step(pose=Pose(0.5, -0.5, 0.0), target=None, loaded=True, deck=Deck(), now=0.0)
    assert (out.phase, out.v, out.w, out.command_deck) == ('hold', 0.0, 0.0, None)
    assert deck_settled(Deck(), True, 0.0)
    assert not deck_settled(Deck(True, -10.0), False, 0.0), 'delivered: must lower first'
    assert not deck_settled(Deck(False, 0.0), False, 0.5), 'still moving'


def test_unloaded_robot_drives_as_before() -> None:
    """Nobody carrying: the lift logic changes nothing (same command as the plain controller)."""
    from igor_executor.controller import command

    pose = Pose(0.5, -0.5, 0.3)
    target = cell_center((2, 0))
    out = lift_step(pose=pose, target=target, loaded=False, deck=Deck(), now=0.0)
    assert (out.v, out.w) == command(pose, target, Gains())
    assert out.phase == 'drive' and out.command_deck is None
