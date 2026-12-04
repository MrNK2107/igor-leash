"""Pure: the order in which the one lifecycle manager brings the stack up (requirement 8.2)."""

from __future__ import annotations

from pathlib import Path

import yaml
from igor_bringup.lifecycle import EXECUTOR, GATE, MANAGER, MONITOR, managed_nodes

FULL = ['/igor/robot_1', '/igor/robot_2']


def test_order_is_monitor_collision_monitors_gate_executor() -> None:
    assert managed_nodes(safety=True, collision_namespaces=FULL) == [
        MONITOR,
        '/igor/robot_1/collision_monitor',
        '/igor/robot_2/collision_monitor',
        GATE,
        EXECUTOR,
    ]


def test_core_launch_without_gate_or_lidar() -> None:
    assert managed_nodes(safety=True) == [MONITOR, GATE, EXECUTOR]
    assert managed_nodes(safety=True, gate=False) == [MONITOR, EXECUTOR]


def test_sensors_only_bring_up_manages_the_collision_monitors_only() -> None:
    assert managed_nodes(safety=False, collision_namespaces=FULL) == [
        '/igor/robot_1/collision_monitor',
        '/igor/robot_2/collision_monitor',
    ]
    assert managed_nodes(safety=False) == []


def test_config_has_no_bond_and_autostarts() -> None:
    doc = yaml.safe_load(
        (Path(__file__).parents[1] / 'config' / 'lifecycle.yaml').read_text(encoding='utf-8')
    )
    params = doc[MANAGER]['ros__parameters']
    assert params['autostart'] is True
    assert params['bond_timeout'] == 0.0
    assert 'node_names' not in params  # set by the launch file from managed_nodes
