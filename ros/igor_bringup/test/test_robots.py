"""Spawn list parsing for sim.launch.py (pure, no ROS)."""

from __future__ import annotations

from pathlib import Path

import pytest
import yaml
from igor_bringup.robots import SPAWN_Z, parse_robots

ROBOTS_YAML = (
    Path(__file__).resolve().parents[2]
    / 'igor_gazebo'
    / 'config'
    / 'fulfilment.night-pick.robots.yaml'
)


def _doc(**overrides: object) -> dict:
    robot = {
        'name': 'robot_1',
        'x': 40.5,
        'y': -32.5,
        'yaw': 1.570796,
        'full': True,
        'battery': 0.92,
    }
    robot.update(overrides)
    return {'robots': [robot]}


def test_generated_file_parses_with_two_full_robots() -> None:
    robots = parse_robots(yaml.safe_load(ROBOTS_YAML.read_text(encoding='utf-8')))
    assert [r.name for r in robots] == [f'robot_{n}' for n in range(1, 7)]
    assert [r.full for r in robots] == [True, True, False, False, False, False]
    assert all(0.0 <= r.battery <= 1.0 for r in robots)


def test_spawn_arguments() -> None:
    (robot,) = parse_robots(_doc())
    assert robot.namespace == '/igor/robot_1'
    assert robot.frame_prefix == 'robot_1/'
    assert robot.xacro_mappings() == {'name': 'robot_1', 'full': 'true', 'charge': '0.9200'}
    args = robot.create_args()
    assert args[:4] == ['-topic', '/igor/robot_1/robot_description', '-name', 'robot_1']
    assert args[args.index('-x') + 1] == '40.5000'
    assert args[args.index('-y') + 1] == '-32.5000'
    assert float(args[args.index('-z') + 1]) == SPAWN_Z
    assert args[args.index('-Y') + 1] == '1.570796'


@pytest.mark.parametrize(
    'doc',
    [
        {},
        {'robots': []},
        _doc(name='robot_0'),
        _doc(name='robot-1'),
        _doc(full='yes'),
        _doc(battery=1.5),
        _doc(x=float('nan')),
        _doc(yaw=True),
        {'robots': [_doc()['robots'][0], _doc()['robots'][0]]},
    ],
)
def test_rejects_bad_input(doc: dict) -> None:
    with pytest.raises(ValueError):
        parse_robots(doc)
