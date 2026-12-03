"""Collision monitor parameters from the generated fields YAML (pure, no ROS)."""

from __future__ import annotations

import copy
from pathlib import Path

import pytest
import yaml
from igor_bringup.collision import (
    NODE_KEY,
    PLACEHOLDER,
    band_of,
    collision_params,
    speed_bands,
)

FIELDS_YAML = Path(__file__).resolve().parents[1] / 'config' / 'collision_monitor.yaml'
DOC = yaml.safe_load(FIELDS_YAML.read_text(encoding='utf-8'))


def _strings(value: object) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [s for v in value.values() for s in _strings(v)]
    if isinstance(value, list):
        return [s for v in value for s in _strings(v)]
    return []


def test_frames_are_substituted_and_topics_stay_relative() -> None:
    params = collision_params(DOC, 'robot_2', use_sim_time=False)
    assert params['base_frame_id'] == 'robot_2/base_link'
    assert params['odom_frame_id'] == 'robot_2/odom'
    assert params['cmd_vel_in_topic'] == 'cmd_vel_safe'
    assert params['cmd_vel_out_topic'] == 'cmd_vel'
    assert params['scan']['topic'] == 'scan'
    assert params['use_sim_time'] is False
    assert not any(PLACEHOLDER in s for s in _strings(params))
    # The generated document itself is left untouched.
    assert DOC[NODE_KEY]['ros__parameters']['base_frame_id'] == 'robot_<n>/base_link'


def test_velocity_polygons_and_dead_lidar_stop() -> None:
    params = collision_params(DOC, 'robot_1')
    assert params['ProtectiveField']['type'] == 'velocity_polygon'
    assert params['ProtectiveField']['action_type'] == 'stop'
    assert params['WarningField']['action_type'] == 'slowdown'
    assert params['WarningField']['slowdown_ratio'] == pytest.approx(0.4)
    assert params['source_timeout'] == pytest.approx(0.5)


def test_bands_are_contiguous_from_reverse_to_full_speed() -> None:
    bands = speed_bands(DOC)
    assert [b.id for b in bands] == ['band_0', 'band_1', 'band_2', 'reverse']
    forward = sorted((b for b in bands if b.linear_min >= 0), key=lambda b: b.linear_min)
    assert forward[0].linear_min == 0.0 and forward[-1].linear_max == pytest.approx(1.0)
    for a, b in zip(forward, forward[1:], strict=False):
        assert a.linear_max == pytest.approx(b.linear_min)
    assert band_of(0.8, bands) == 'band_2'
    assert band_of(0.1, bands) == 'band_0'
    assert band_of(-0.2, bands) == 'reverse'
    assert band_of(1.5, bands) == ''


@pytest.mark.parametrize(
    ('key', 'value'),
    [('source_timeout', 0.0), ('source_timeout', 5.0), ('cmd_vel_in_topic', 'cmd_vel_nav')],
)
def test_refuses_unsafe_generated_files(key: str, value: object) -> None:
    doc = copy.deepcopy(DOC)
    doc[NODE_KEY]['ros__parameters'][key] = value
    with pytest.raises(ValueError):
        collision_params(doc, 'robot_1')


def test_refuses_bad_robot_names() -> None:
    with pytest.raises(ValueError):
        collision_params(DOC, 'robot-1')
