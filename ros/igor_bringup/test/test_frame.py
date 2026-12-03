"""The /igor/ui/frame JSON (pure, no ROS)."""

from __future__ import annotations

import json
import math

import pytest
from igor_bringup.frame import NO_RETURN, RobotSnap, build_frame, decimate_ranges, parse_frame


def _snap(**kw: object) -> RobotSnap:
    base = dict(id='robot-1', x=50.5, y=-14.5, yaw=-1.5708, vx=0.8, wheel_left=12.3,
                wheel_right=12.1, lift=0.0, light='green', band='band_2', battery=73,
                status='following')  # fmt: skip
    base.update(kw)
    return RobotSnap(**base)  # type: ignore[arg-type]


def test_frame_is_compact_integer_json_that_parses() -> None:
    text = build_frame(123456, [_snap(), _snap(id='robot-3', band='', light='off')])
    assert ' ' not in text
    doc = parse_frame(text)
    assert doc['t'] == 123456
    assert doc['r'][0] == ['robot-1', 50500, -14500, -1571, 800, 12300, 12100, 0, 'green',
                           'band_2', 73, 'following']  # fmt: skip
    assert 's' not in doc


def test_scans_are_decimated_centimetres_with_no_return_as_minus_one() -> None:
    ranges = [2.5, math.inf, 0.4, math.nan, 13.0, 1.0]
    assert decimate_ranges(ranges, 1, 12.0) == [250, NO_RETURN, 40, NO_RETURN, NO_RETURN, 100]
    assert decimate_ranges(ranges, 3, 12.0) == [250, NO_RETURN]
    text = build_frame(1, [_snap()], {'robot-1': decimate_ranges(ranges, 3, 12.0)})
    assert parse_frame(text)['s'] == {'robot-1': [250, -1]}


def test_non_finite_pose_never_reaches_json() -> None:
    text = build_frame(1, [_snap(x=math.nan, vx=math.inf)])
    assert parse_frame(text)['r'][0][1] == 0


@pytest.mark.parametrize(
    'doc',
    [
        {'r': []},
        {'t': -1, 'r': []},
        {'t': 1, 'r': [['robot-1', 1, 2, 3]]},
        {'t': 1, 'r': [['robot-1', 1.5, 2, 3, 4, 5, 6, 7, 'green', 'band_0', 50, 'idle']]},
        {'t': 1, 'r': [['robot-1', 1, 2, 3, 4, 5, 6, 7, 'pink', 'band_0', 50, 'idle']]},
        {'t': 1, 'r': [['robot-1', 1, 2, 3, 4, 5, 6, 7, 'red', 'band_0', 101, 'idle']]},
        {'t': 1, 'r': [['rob', 1, 2, 3, 4, 5, 6, 7, 'red', 'band_0', 50, 'idle']]},
        {'t': 1, 'r': [], 's': {'robot-1': [1.5]}},
        {'t': 1, 'r': [], 'x': 1},
    ],
)
def test_schema_refuses_bad_frames(doc: dict) -> None:
    with pytest.raises(ValueError):
        parse_frame(json.dumps(doc))
