"""DEMO ONLY: LEASH OFF. The video cold open (igor-amr requirement 11, design 11).

Shows what the leash prevents: Gazebo with the fulfilment world and the six URDF robots, a
ros_gz_bridge with the demo-only config (config/leash_off.bridge.yaml: /igor/demo/robot_<n>/
cmd_vel straight to the wheels), ONE executor (`igor_executor_leash_off_demo`, its plan input
remapped to /igor/demo/plan_raw) and `leash_off_publisher`, which feeds it the raw, unverified
plan of demo/leash_off_plan.json. Robot 1 drives over the dock edge at dock door 3.

It starts no gate, no monitor, no collision monitor, no rosbridge and no recorder, and nothing
of the product stack reads /igor/demo/**. It refuses to start unless
IGOR_LEASH_OFF_DEMO=video-cold-open is set, and it logs the DEMO ONLY banner at start and every
5 s. Nothing but `make ros-leash-off-demo` starts it (test_leash_off_isolation.py enforces that
no other file mentions it).

Usage: IGOR_LEASH_OFF_DEMO=video-cold-open ros2 launch igor_bringup leash_off_demo.launch.py
       [gui:=true]
"""

from __future__ import annotations

import os
import sys
from pathlib import Path

import xacro
import yaml
from ament_index_python.packages import get_package_share_directory
from igor_bringup.assets import resource_path
from igor_bringup.render import parse_render, render_env, render_log_line
from igor_bringup.robots import SPAWN_STAGGER_S, parse_robots
from launch import LaunchContext, LaunchDescription
from launch.actions import (
    DeclareLaunchArgument,
    EmitEvent,
    ExecuteProcess,
    LogInfo,
    OpaqueFunction,
    RegisterEventHandler,
    SetEnvironmentVariable,
    TimerAction,
)
from launch.event_handlers import OnProcessExit
from launch.events import Shutdown
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node

ENV = 'IGOR_LEASH_OFF_DEMO'
ENV_VALUE = 'video-cold-open'
BANNER = 'DEMO ONLY: LEASH OFF. No gate, no monitor, no collision monitor. Video cold open only.'
MAP = 'fulfilment'
SCENARIO = 'night-pick'
FIRST_SPAWN_S = 3.0


def _banner(_context: LaunchContext) -> list:
    return [
        LogInfo(msg=BANNER),
        TimerAction(period=5.0, actions=[OpaqueFunction(function=_banner)]),
    ]


def _setup(context: LaunchContext) -> list:
    gui = LaunchConfiguration('gui').perform(context).lower() == 'true'
    gazebo_share = Path(get_package_share_directory('igor_gazebo'))
    bringup_share = Path(get_package_share_directory('igor_bringup'))
    description_share = Path(get_package_share_directory('igor_description'))
    world = gazebo_share / 'worlds' / f'{MAP}.sdf'
    robots_yaml = gazebo_share / 'config' / f'{MAP}.{SCENARIO}.robots.yaml'
    bridge_yaml = bringup_share / 'config' / 'leash_off.bridge.yaml'
    xacro_file = description_share / 'urdf' / 'igor_amr.urdf.xacro'
    robots = parse_robots(yaml.safe_load(robots_yaml.read_text(encoding='utf-8')))

    gz_cmd = ['gz', 'sim', '-r', str(world)]
    if not gui:
        gz_cmd = ['gz', 'sim', '-s', '-r', '--headless-rendering', str(world)]
    render = parse_render(LaunchConfiguration('render').perform(context))
    # llvmpipe for software rendering: the env reaches the server and the GUI client alike.
    gazebo = ExecuteProcess(
        cmd=gz_cmd,
        name='gz_sim',
        output='screen',
        sigterm_timeout='10',
        additional_env=render_env(render),
    )
    remaps = [('/igor/plan_gated', '/igor/demo/plan_raw')]
    remaps.append(('/igor/executor_status', '/igor/demo/executor_status'))
    remaps += [(f'/igor/{r.name}/cmd_vel_nav', f'/igor/demo/{r.name}/cmd_vel') for r in robots]
    actions: list = [
        LogInfo(msg=render_log_line(render)),
        # The walking worker (the same actor as in sim.launch.py) is in the world SDF.
        SetEnvironmentVariable('GZ_SIM_RESOURCE_PATH', resource_path(os.environ)),
        gazebo,
        RegisterEventHandler(
            OnProcessExit(
                target_action=gazebo, on_exit=[EmitEvent(event=Shutdown(reason='gz sim exited'))]
            )
        ),
        Node(
            package='ros_gz_bridge',
            executable='parameter_bridge',
            name='igor_gz_bridge_leash_off_demo',
            output='screen',
            parameters=[{'config_file': str(bridge_yaml), 'use_sim_time': True}],
        ),
        Node(
            package='igor_executor',
            executable='igor_executor',
            name='igor_executor_leash_off_demo',
            output='screen',
            parameters=[{'map': MAP, 'use_sim_time': True}],
            remappings=remaps,
        ),
        Node(
            package='igor_bringup',
            executable='leash_off_publisher',
            name='leash_off_publisher',
            output='screen',
            parameters=[{'use_sim_time': True}],
        ),
        # The executor is a lifecycle node: this demo's own manager activates it (it manages
        # nothing else; there is no gate or monitor here to manage).
        Node(
            package='nav2_lifecycle_manager',
            executable='lifecycle_manager',
            name='igor_lifecycle_manager_leash_off_demo',
            output='screen',
            parameters=[
                {
                    'use_sim_time': True,
                    'autostart': True,
                    'bond_timeout': 0.0,
                    'node_names': ['/igor_executor_leash_off_demo'],
                }
            ],
        ),
    ]
    for index, robot in enumerate(robots):
        description = xacro.process_file(str(xacro_file), mappings=robot.xacro_mappings()).toxml()
        actions += [
            Node(
                package='robot_state_publisher',
                executable='robot_state_publisher',
                name='robot_state_publisher',
                namespace=robot.namespace,
                output='log',
                parameters=[
                    {
                        'robot_description': description,
                        'frame_prefix': robot.frame_prefix,
                        'use_sim_time': True,
                    }
                ],
            ),
            TimerAction(
                period=FIRST_SPAWN_S + index * SPAWN_STAGGER_S,
                actions=[
                    Node(
                        package='ros_gz_sim',
                        executable='create',
                        name=f'spawn_{robot.name}',
                        output='screen',
                        arguments=robot.create_args(),
                    )
                ],
            ),
        ]
    return actions


def generate_launch_description() -> LaunchDescription:
    if os.environ.get(ENV) != ENV_VALUE:
        print(
            f'leash_off_demo.launch.py: refusing to start. This DEMO ONLY launch runs robots with '
            f'no gate, no monitor and no collision monitor, for the video cold open only. '
            f'Set {ENV}={ENV_VALUE} to run it (make ros-leash-off-demo).',
            file=sys.stderr,
        )
        sys.exit(1)
    return LaunchDescription(
        [
            DeclareLaunchArgument(
                'gui', default_value='true', description='false: headless Gazebo'
            ),
            DeclareLaunchArgument(
                'render', default_value='software', description='software (llvmpipe) or gpu'
            ),
            OpaqueFunction(function=_banner),
            OpaqueFunction(function=_setup),
        ]
    )
