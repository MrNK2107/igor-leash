"""Tower light requests for Gazebo (pure; igor-amr task 16, design 8.5).

The URDF's `tower_light_lens` visual is lumped into `base_link` by the URDF -> SDF conversion
(fixed joint), so in Gazebo it is named `base_link_fixed_joint_lump__tower_light_lens_visual_<k>`
inside each `robot_<n>` model. The driver finds each robot's visual entity id in the world's
scene info once, then sets the lens material with `/world/<w>/visual_config` (gz.msgs.Visual by
entity id), or, if that service is missing, replaces a coloured sphere marker parented to the
robot (`/marker`, gz.msgs.Marker). No ROS imports: the request text is tested with pytest.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

LENS = 'tower_light_lens'
STATES = ('red', 'amber', 'green', 'blue', 'off')

# Lens colours (linear RGB). "off" is a dark lens with no emission.
RGB: dict[str, tuple[float, float, float]] = {
    'red': (1.0, 0.08, 0.05),
    'amber': (1.0, 0.62, 0.0),
    'green': (0.1, 0.9, 0.25),
    'blue': (0.15, 0.45, 1.0),
    'off': (0.12, 0.12, 0.13),
}

_FIELD = re.compile(r'^\s*([A-Za-z_][A-Za-z0-9_]*):\s*(.*?)\s*$')
_OPEN = re.compile(r'^\s*([A-Za-z_][A-Za-z0-9_]*)\s*\{\s*$')


@dataclass
class _Frame:
    kind: str
    fields: dict[str, str]


def find_visual_ids(scene_text: str, needle: str = LENS) -> dict[str, int]:
    """Model name -> entity id of its first visual whose name contains `needle`, from the text
    output of `gz service -s /world/<w>/scene/info` (protobuf text format)."""
    stack: list[_Frame] = []
    found: dict[str, int] = {}
    for line in scene_text.splitlines():
        if _OPEN.match(line):
            stack.append(_Frame(_OPEN.match(line).group(1), {}))  # type: ignore[union-attr]
            continue
        if line.strip() == '}':
            if not stack:
                continue
            frame = stack.pop()
            kinds = [f.kind for f in stack]
            if frame.kind == 'visual' and kinds[:1] == ['model'] and 'link' in kinds:
                name = frame.fields.get('name', '').strip('"')
                model = stack[0].fields.get('name', '').strip('"')
                vid = frame.fields.get('id', '')
                if needle in name and vid.isdigit() and model and model not in found:
                    found[model] = int(vid)
            continue
        m = _FIELD.match(line)
        if m and stack and m.group(1) not in stack[-1].fields:
            stack[-1].fields[m.group(1)] = m.group(2)
    return found


def _color(r: float, g: float, b: float, a: float = 1.0) -> str:
    return f'{{r: {r:.3f}, g: {g:.3f}, b: {b:.3f}, a: {a:.3f}}}'


def visual_request(entity_id: int, state: str) -> str:
    """gz.msgs.Visual text for `/world/<w>/visual_config`: the lens material for `state`."""
    if state not in RGB:
        raise ValueError(f'unknown light state {state!r}')
    r, g, b = RGB[state]
    glow = (r, g, b) if state != 'off' else (0.0, 0.0, 0.0)
    return (
        f'id: {int(entity_id)}, material: {{ambient: {_color(r * 0.4, g * 0.4, b * 0.4)}, '
        f'diffuse: {_color(r, g, b)}, emissive: {_color(*glow)}}}'
    )


def marker_request(robot: str, index: int, state: str) -> str:
    """gz.msgs.Marker text for `/marker`: a sphere above the tower light, replaced in place."""
    if state not in RGB:
        raise ValueError(f'unknown light state {state!r}')
    r, g, b = RGB[state]
    return (
        f'ns: "igor_light", id: {int(index)}, action: ADD_MODIFY, type: SPHERE, '
        f'parent: "{robot}", pose: {{position: {{x: -0.28, y: 0.18, z: 0.38}}}}, '
        f'scale: {{x: 0.07, y: 0.07, z: 0.07}}, '
        f'material: {{ambient: {_color(r, g, b)}, diffuse: {_color(r, g, b)}, '
        f'emissive: {_color(r, g, b)}}}'
    )


def accepted(reply_text: str) -> bool:
    """True when a gz.msgs.Boolean reply printed by `gz service` says `data: true`."""
    return re.search(r'\bdata:\s*true\b', reply_text) is not None
