"""IGOR safety core without Gazebo (igor-ros2 design 5, 12): leash_gate, igor_executor,
igor_monitor and the kinematic fake_robots, for launch_testing.

The gate reads LEASH_GATE_KEY from the environment and refuses to start without it. No node
uses sim time here (there is no /clock). The three safety nodes are lifecycle nodes; one
nav2_lifecycle_manager (`igor_lifecycle_manager`) activates monitor, gate, executor in order.

Usage: ros2 launch igor_bringup core.launch.py [map:=fulfilment] [teleop:=robot_<n>]
       [fake_robots:=true] [gate:=true]
"""

from __future__ import annotations

from pathlib import Path

from ament_index_python.packages import get_package_share_directory
from igor_bringup.lifecycle import MANAGER, managed_nodes
from launch import LaunchContext, LaunchDescription
from launch.actions import DeclareLaunchArgument, OpaqueFunction
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def _setup(context: LaunchContext) -> list:
    map_id = LaunchConfiguration('map').perform(context)
    teleop = LaunchConfiguration('teleop').perform(context)
    fake = LaunchConfiguration('fake_robots').perform(context).lower() == 'true'
    gate = LaunchConfiguration('gate').perform(context).lower() == 'true'
    common = {'map': map_id, 'use_sim_time': False}
    actions: list = []
    if gate:
        actions.append(
            Node(
                package='igor_gate',
                executable='leash_gate',
                name='leash_gate',
                output='screen',
                parameters=[{**common, 'teleop_robot': teleop}],
            )
        )
    actions += [
        Node(
            package='igor_executor',
            executable='igor_executor',
            name='igor_executor',
            output='screen',
            parameters=[common],
        ),
        Node(
            package='igor_monitor',
            executable='igor_monitor',
            name='igor_monitor',
            output='screen',
            parameters=[{**common, 'teleop_robot': teleop}],
        ),
    ]
    if fake:
        actions.append(
            Node(
                package='igor_executor',
                executable='fake_robots',
                name='fake_robots',
                output='screen',
                parameters=[common],
            )
        )
    # The one lifecycle manager (no collision monitors here: fake robots have no lidar).
    share = Path(get_package_share_directory('igor_bringup'))
    actions.append(
        Node(
            package='nav2_lifecycle_manager',
            executable='lifecycle_manager',
            name=MANAGER,
            output='screen',
            parameters=[
                str(share / 'config' / 'lifecycle.yaml'),
                {'use_sim_time': False, 'node_names': managed_nodes(safety=True, gate=gate)},
            ],
        )
    )
    return actions


def generate_launch_description() -> LaunchDescription:
    return LaunchDescription(
        [
            DeclareLaunchArgument('map', default_value='fulfilment', description='map id'),
            DeclareLaunchArgument(
                'teleop', default_value='', description='robot_<n> under leashed manual control'
            ),
            DeclareLaunchArgument(
                'fake_robots', default_value='true', description='start the kinematic fake robots'
            ),
            DeclareLaunchArgument('gate', default_value='true', description='start leash_gate'),
            OpaqueFunction(function=_setup),
        ]
    )
