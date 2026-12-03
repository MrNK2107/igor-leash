"""Battery percentage scaling for battery_relay (pure, no ROS)."""

from __future__ import annotations

import pytest
from igor_bringup.battery import relay_topics, scale_percentage


@pytest.mark.parametrize(('raw', 'expected'), [(0.0, 0.0), (64.0, 0.64), (100.0, 1.0), (92, 0.92)])
def test_scales_gazebo_percent_to_unit_range(raw: float, expected: float) -> None:
    assert scale_percentage(raw) == pytest.approx(expected)


@pytest.mark.parametrize('raw', [-0.1, 100.5, 6400.0, float('nan'), float('inf'), True])
def test_drops_untrusted_readings(raw: float) -> None:
    assert scale_percentage(raw) is None


def test_topics() -> None:
    assert relay_topics('robot_4') == ('/igor/robot_4/battery_gz', '/igor/robot_4/battery')
