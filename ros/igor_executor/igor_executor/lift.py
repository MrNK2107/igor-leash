"""Lift deck and loaded motion (pure, no ROS; igor-amr requirement 14.2, design 17 Q1, rule S9).

Leash's S9 lets a loaded robot move 1 cell per tick and turn 90 degrees at a corner but never
reverse, and it treats the move onto the pickup cell as unloaded (the pallet goes up on
arrival). The executor makes that physically true:

* turn before lifting: a robot that is carrying (by the plan) but still has its deck down does
  not raise the deck until it has turned in place to face its first loaded move, and does not
  drive until the deck is up;
* lower before turning: a robot that has delivered (no longer carrying) but still has its deck
  up lowers it before any other motion;
* no motion while the deck moves (`DECK_MOVE_S`);
* loaded motion at most 0.5 m/s and 0.5 rad/s (`loaded_gains`).

Who carries at each tick comes from the signed plan body (`Timeline.carrying`, the same replay
the gate's S9 re-check uses), never from the robot.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, replace
from typing import Literal

from .controller import Gains, Pose, command, wrap

LOADED_V_MAX = 0.5  # m/s, requirement 14.2: "1 cell per tick" maps to at most 0.5 m/s
LOADED_W_MAX = 0.5  # rad/s, design 17 Q1
DECK_UP_M = 0.06  # lift_joint travel (igor_amr.urdf.xacro `lift_travel`)
DECK_DOWN_M = 0.0
# lift_joint moves at 0.1 m/s (URDF limit), so 0.06 m takes 0.6 s; wait a little longer.
DECK_MOVE_S = 1.0
ALIGN_RAD = 0.05  # facing the first loaded move closely enough to raise the deck

Phase = Literal['drive', 'turn', 'raise', 'lower', 'deck', 'hold']
DEFAULT_GAINS = Gains()


def loaded_gains(g: Gains = DEFAULT_GAINS) -> Gains:
    """The unloaded gains with the loaded speed and turn-rate caps."""
    return replace(g, v_max=min(g.v_max, LOADED_V_MAX), w_max=min(g.w_max, LOADED_W_MAX))


@dataclass(frozen=True)
class Deck:
    """The commanded deck position and when it was commanded (sim seconds)."""

    up: bool = False
    since: float = -math.inf

    def ready(self, now: float) -> bool:
        return now - self.since >= DECK_MOVE_S


@dataclass(frozen=True)
class LiftStep:
    v: float
    w: float
    deck: Deck
    phase: Phase
    command_deck: float | None = None  # lift_cmd to publish now (metres), if the deck changes


def lift_step(
    *,
    pose: Pose | None,
    target: tuple[float, float] | None,
    loaded: bool,
    deck: Deck,
    now: float,
    gains: Gains = DEFAULT_GAINS,
) -> LiftStep:
    """One control step for one robot. `target` is its waypoint this tick (None: it waits),
    `loaded` whether the plan has it carrying at the start of this tick."""
    if not deck.ready(now):
        return LiftStep(0.0, 0.0, deck, 'deck')
    if deck.up and not loaded:
        # Delivered: lower first, turn or drive only after the deck is down.
        new = Deck(False, now)
        return LiftStep(0.0, 0.0, new, 'lower', DECK_DOWN_M)
    if loaded and not deck.up:
        if target is None or pose is None:
            return LiftStep(0.0, 0.0, deck, 'hold')  # the deck goes up at the first loaded move
        err = wrap(math.atan2(target[1] - pose.y, target[0] - pose.x) - pose.yaw)
        if abs(err) > ALIGN_RAD:
            # Deck still down: this is an unloaded turn on the spot towards the loaded move.
            w = max(-gains.w_max, min(gains.w_max, gains.k_heading * err))
            return LiftStep(0.0, w, deck, 'turn')
        return LiftStep(0.0, 0.0, Deck(True, now), 'raise', DECK_UP_M)
    if target is None or pose is None:
        return LiftStep(0.0, 0.0, deck, 'hold')
    v, w = command(pose, target, loaded_gains(gains) if loaded else gains)
    return LiftStep(v, w, deck, 'drive')


def deck_settled(deck: Deck, loaded: bool, now: float) -> bool:
    """True when the deck no longer needs to move for a robot that rests here: it is not up
    without a load, and it is not still moving. (A loaded robot may rest with its deck down
    until its next loaded move.)"""
    return deck.ready(now) and not (deck.up and not loaded)
