"""Tower light truth table: all 32 input combinations (pure; igor-amr design 8.5)."""

from __future__ import annotations

import itertools

import pytest
from igor_monitor.lights import light_state

INPUTS = ('stopped', 'holding', 'slowed', 'moving', 'charging')

# Design 8.5 as a priority list: the first true condition names the colour.
PRIORITY = (
    ({'stopped'}, 'red'),
    ({'holding', 'slowed'}, 'amber'),
    ({'charging'}, 'blue'),
    ({'moving'}, 'green'),
)


def expected(on: set[str]) -> str:
    for names, colour in PRIORITY:
        if on & names:
            return colour
    return 'off'


@pytest.mark.parametrize('bits', list(itertools.product([False, True], repeat=5)))
def test_truth_table(bits: tuple[bool, ...]) -> None:
    flags = dict(zip(INPUTS, bits, strict=True))
    on = {name for name, value in flags.items() if value}
    assert light_state(**flags) == expected(on)


def test_examples() -> None:
    base = dict.fromkeys(INPUTS, False)
    assert light_state(**base) == 'off'
    assert light_state(**{**base, 'moving': True}) == 'green'
    assert light_state(**{**base, 'moving': True, 'slowed': True}) == 'amber'
    assert light_state(**{**base, 'charging': True}) == 'blue'
    assert light_state(**{**base, 'stopped': True, 'charging': True}) == 'red'
