"""Which renderer Gazebo uses (pure; run 59b).

`software` (the default) forces Mesa's llvmpipe on the CPU, so a driver or WSLg GPU problem can
never hang the machine; `gpu` leaves Gazebo on the platform's GPU path (D3D12 under WSLg).
"""

from __future__ import annotations

RENDER_MODES = ('software', 'gpu')

SOFTWARE_ENV = {
    'LIBGL_ALWAYS_SOFTWARE': '1',
    'GALLIUM_DRIVER': 'llvmpipe',
    'MESA_LOADER_DRIVER_OVERRIDE': 'llvmpipe',
}


def parse_render(value: str) -> str:
    """The render mode named by the launch argument; anything but software or gpu is an error."""
    mode = value.strip().lower()
    if mode not in RENDER_MODES:
        raise ValueError(f'render:={value!r} is not one of {", ".join(RENDER_MODES)}')
    return mode


def render_env(mode: str) -> dict[str, str]:
    """Extra environment for the gz process and its GUI client (llvmpipe, or none for gpu)."""
    return dict(SOFTWARE_ENV) if parse_render(mode) == 'software' else {}


def render_log_line(mode: str) -> str:
    return (
        'IGOR sim: render=software (llvmpipe)'
        if parse_render(mode) == 'software'
        else 'IGOR sim: render=gpu'
    )
