"""Tower light state (pure; igor-amr design 8.5)."""

from __future__ import annotations

from typing import Literal

Light = Literal['red', 'amber', 'green', 'blue', 'off']


def light_state(
    *, stopped: bool, holding: bool, slowed: bool, moving: bool, charging: bool
) -> Light:
    """red if stopped (monitor latch, e-stop, bumper, collision monitor STOP); amber if holding
    or slowed (collision monitor SLOWDOWN); blue if charging; green if moving; otherwise off."""
    if stopped:
        return 'red'
    if holding or slowed:
        return 'amber'
    if charging:
        return 'blue'
    if moving:
        return 'green'
    return 'off'
