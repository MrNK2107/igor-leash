"""Where Gazebo finds the generated, uncommitted assets (pure; igor-amr design 14 [S-a]).

`make ros-assets` writes the walking worker's hi-vis mesh to `~/.cache/igor/assets/igor_worker`
(override the root with IGOR_ASSETS). The world SDF names it `model://igor_worker/...`, so the
launch files prepend the assets root to GZ_SIM_RESOURCE_PATH.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from pathlib import Path

WORKER_MESH = Path('igor_worker') / 'meshes' / 'walk_hivis.dae'


def assets_root(env: Mapping[str, str]) -> Path:
    custom = env.get('IGOR_ASSETS', '')
    return (
        Path(custom) if custom else Path(env.get('HOME', str(Path.home()))) / '.cache/igor/assets'
    )


def resource_path(env: Mapping[str, str]) -> str:
    """GZ_SIM_RESOURCE_PATH with the assets root first (existing entries kept, no duplicate)."""
    root = str(assets_root(env))
    rest = [p for p in env.get('GZ_SIM_RESOURCE_PATH', '').split(os.pathsep) if p and p != root]
    return os.pathsep.join([root, *rest])


def worker_mesh_note(env: Mapping[str, str]) -> str | None:
    """A warning when the worker mesh is missing (the actor is then invisible), else None."""
    mesh = assets_root(env) / WORKER_MESH
    if mesh.is_file():
        return None
    return (
        f'walking worker mesh {mesh} is missing (run make ros-assets online once); '
        'the actor is invisible'
    )
