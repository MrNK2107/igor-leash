"""One nav2_collision_monitor per full robot (igor-amr task 15, requirement 4).

For every robot marked `full: true` in the generated robots.yaml: a `collision_monitor` node in
`/igor/robot_<n>` with the generated `collision_monitor.yaml` (`robot_<n>` substituted), reading
`cmd_vel_safe` (written only by igor_monitor) and `scan`, writing `cmd_vel` (bridged to Gazebo).
Basic robots get none: their `cmd_vel_safe` is bridged straight to Gazebo.

One nav2_lifecycle_manager (`igor_lifecycle_manager`, config/lifecycle.yaml: autostart,
bond_timeout 0) configures and activates them when this file runs on its own (launch tests).
sim.launch.py passes manager:=false and runs the one manager of the whole stack itself, in the
order igor_monitor, collision monitors, leash_gate, igor_executor (igor_bringup/lifecycle.py).
Nav2 is used for this node only: no planner, controller, AMCL or map server.

Included by sim.launch.py; the launch tests include it with use_sim_time:=false.
Usage: ros2 launch igor_bringup collision.launch.py [map:=fulfilment] [scenario:=night-pick]
       [use_sim_time:=true] [manager:=true]
"""

from __future__ import annotations

from pathlib import Path

import yaml
from ament_index_python.packages import get_package_share_directory
from igor_bringup.collision import collision_params
from igor_bringup.lifecycle import MANAGER, managed_nodes
from igor_bringup.robots import parse_robots
from launch import LaunchContext, LaunchDescription
from launch.actions import DeclareLaunchArgument, LogInfo, OpaqueFunction
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def _setup(context: LaunchContext) -> list:
    map_id = LaunchConfiguration('map').perform(context)
    scenario = LaunchConfiguration('scenario').perform(context)
    sim_time = LaunchConfiguration('use_sim_time').perform(context).lower() == 'true'
    manage = LaunchConfiguration('manager').perform(context).lower() == 'true'
    gazebo_share = Path(get_package_share_directory('igor_gazebo'))
    bringup_share = Path(get_package_share_directory('igor_bringup'))
    robots_yaml = gazebo_share / 'config' / f'{map_id}.{scenario}.robots.yaml'
    fields_yaml = bringup_share / 'config' / 'collision_monitor.yaml'
    robots = parse_robots(yaml.safe_load(robots_yaml.read_text(encoding='utf-8')))
    fields = yaml.safe_load(fields_yaml.read_text(encoding='utf-8'))
    full = [r for r in robots if r.full]
    actions: list = [
        Node(
            package='nav2_collision_monitor',
            executable='collision_monitor',
            name='collision_monitor',
            namespace=r.namespace,
            output='screen',
            parameters=[collision_params(fields, r.name, use_sim_time=sim_time)],
        )
        for r in full
    ]
    if full and manage:
        actions.append(
            Node(
                package='nav2_lifecycle_manager',
                executable='lifecycle_manager',
                name=MANAGER,
                output='screen',
                parameters=[
                    str(bringup_share / 'config' / 'lifecycle.yaml'),
                    {
                        'use_sim_time': sim_time,
                        'node_names': managed_nodes(
                            safety=False, collision_namespaces=[r.namespace for r in full]
                        ),
                    },
                ],
            )
        )
    actions.insert(
        0,
        LogInfo(msg=f'collision monitors for {", ".join(r.name for r in full) or "no robot"}'),
    )
    return actions


def generate_launch_description() -> LaunchDescription:
    return LaunchDescription(
        [
            DeclareLaunchArgument('map', default_value='fulfilment', description='map id'),
            DeclareLaunchArgument(
                'scenario', default_value='night-pick', description='scenario id'
            ),
            DeclareLaunchArgument(
                'use_sim_time', default_value='true', description='false in launch tests'
            ),
            DeclareLaunchArgument(
                'manager',
                default_value='true',
                description='false: the including launch runs the one lifecycle manager',
            ),
            OpaqueFunction(function=_setup),
        ]
    )
