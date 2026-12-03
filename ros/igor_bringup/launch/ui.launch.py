"""External face of the ROS side (igor-amr task 17): igor_ui_relay, rosbridge with the
allowlist of config/rosbridge.yaml, and rosapi.

External clients (the leash-bridge, the browser, the ROS MCP server) may publish only
/igor/plan_request, /igor/heartbeat, /igor/estop_request and /igor/reset_request, and read only
/igor/ui/**. Included by sim.launch.py (port 9090) and by the launch tests (port 9091).

Usage: ros2 launch igor_bringup ui.launch.py [map:=fulfilment] [scenario:=night-pick]
       [port:=9090] [use_sim_time:=true]
"""

from __future__ import annotations

from pathlib import Path

import yaml
from ament_index_python.packages import get_package_share_directory
from igor_bringup.robots import parse_robots
from launch import LaunchContext, LaunchDescription
from launch.actions import DeclareLaunchArgument, OpaqueFunction
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def _setup(context: LaunchContext) -> list:
    map_id = LaunchConfiguration('map').perform(context)
    scenario = LaunchConfiguration('scenario').perform(context)
    port = int(LaunchConfiguration('port').perform(context))
    sim_time = LaunchConfiguration('use_sim_time').perform(context).lower() == 'true'
    gazebo_share = Path(get_package_share_directory('igor_gazebo'))
    allowlist = Path(get_package_share_directory('igor_bringup')) / 'config' / 'rosbridge.yaml'
    robots_yaml = gazebo_share / 'config' / f'{map_id}.{scenario}.robots.yaml'
    robots = parse_robots(yaml.safe_load(robots_yaml.read_text(encoding='utf-8')))
    return [
        Node(
            package='igor_bringup',
            executable='ui_relay',
            name='igor_ui_relay',
            output='screen',
            parameters=[
                {
                    'robots': [r.name for r in robots],
                    'full_robots': [r.name for r in robots if r.full] or [''],
                    'use_sim_time': sim_time,
                }
            ],
        ),
        Node(
            package='rosbridge_server',
            executable='rosbridge_websocket',
            name='rosbridge_websocket',
            output='screen',
            parameters=[str(allowlist), {'port': port, 'use_sim_time': sim_time}],
        ),
        Node(
            package='rosapi',
            executable='rosapi_node',
            name='rosapi',
            output='screen',
            parameters=[str(allowlist), {'use_sim_time': sim_time}],
        ),
    ]


def generate_launch_description() -> LaunchDescription:
    return LaunchDescription(
        [
            DeclareLaunchArgument('map', default_value='fulfilment', description='map id'),
            DeclareLaunchArgument(
                'scenario', default_value='night-pick', description='scenario id'
            ),
            DeclareLaunchArgument('port', default_value='9090', description='rosbridge port'),
            DeclareLaunchArgument(
                'use_sim_time', default_value='true', description='false in launch tests'
            ),
            OpaqueFunction(function=_setup),
        ]
    )
