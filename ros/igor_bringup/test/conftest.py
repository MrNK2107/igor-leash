"""pytest collection for igor_bringup: the headless Gazebo smoke test never runs under
`colcon test` (it is the heaviest process on the machine and runs alone through
`make ros-smoke`, which calls launch_test with IGOR_SMOKE=1 and bypasses this file)."""

from __future__ import annotations

import os

collect_ignore = [] if os.environ.get('IGOR_SMOKE') == '1' else ['test_gazebo_smoke.py']
