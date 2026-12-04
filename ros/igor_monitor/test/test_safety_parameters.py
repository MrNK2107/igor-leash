"""Pure: the monitor's read-only safety parameters cannot be loosened by a launch override."""

from __future__ import annotations

from igor_monitor.logic import SAFETY_PARAMETERS, safety_parameter_errors

from igor_monitor import logic


def test_defaults_are_the_tested_constants() -> None:
    assert SAFETY_PARAMETERS['corridor_tolerance'] == logic.CORRIDOR_TOLERANCE_M == 0.35
    assert SAFETY_PARAMETERS['heartbeat_timeout'] == logic.HEARTBEAT_S
    assert SAFETY_PARAMETERS['teleop_max_speed'] == logic.TELEOP_MAX_V
    assert safety_parameter_errors(dict(SAFETY_PARAMETERS)) == []
    assert safety_parameter_errors({}) == []


def test_any_override_is_refused_in_plain_english() -> None:
    errors = safety_parameter_errors({'corridor_tolerance': 5.0})
    assert errors == ['Safety parameter corridor_tolerance is fixed at 0.35; it was set to 5.0.']
    # Stricter is refused too: the numbers live in logic.py next to their tests.
    assert len(safety_parameter_errors({'teleop_max_speed': 0.1})) == 1
    assert len(safety_parameter_errors({'heartbeat_timeout': 'soon'})) == 1
