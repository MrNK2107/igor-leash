"""The compact UI frame on /igor/ui/frame (pure; igor-amr design 10).

`{"t": <sim ms>, "r": [[id, x_mm, y_mm, yaw_mrad, vx_mm, wheelL_mrad, wheelR_mrad, lift_mm,
light, band, battery, status], ...], "s": {"robot-1": [ranges_cm, ...]}}`

Integers only (no floats, no NaN or infinity, which JSON cannot carry): a beam without a return
is -1. Scans are included every second frame. The browser's live mode and the replay player
parse the same shape; `parse_frame` is the Python side of that schema.
"""

from __future__ import annotations

import json
import math
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

LIGHTS = ('red', 'amber', 'green', 'blue', 'off', '')
STATUSES = ('idle', 'following', 'holding', 'stopped', '')
NO_RETURN = -1
_ROBOT = re.compile(r'^robot-[1-9][0-9]*$')
_BAND = re.compile(r'^(band_[0-9]+|reverse|)$')
MAX_BEAMS = 400


@dataclass(frozen=True)
class RobotSnap:
    id: str  # "robot-1"
    x: float  # map frame, m
    y: float
    yaw: float  # rad
    vx: float  # forward speed, m/s
    wheel_left: float = 0.0  # rad
    wheel_right: float = 0.0
    lift: float = 0.0  # m
    light: str = ''
    band: str = ''
    battery: int = -1  # whole percent, -1 unknown
    status: str = ''


def _i(value: float, scale: float) -> int:
    return int(round(value * scale)) if math.isfinite(value) else 0


def decimate_ranges(ranges: Sequence[float], every: int, range_max: float) -> list[int]:
    """Every `every`-th beam in centimetres; no return (inf, NaN, beyond max) is -1."""
    out = []
    for r in list(ranges)[::every]:
        out.append(int(round(r * 100)) if math.isfinite(r) and 0 < r <= range_max else NO_RETURN)
    return out


def build_frame(
    t_ms: int, robots: Sequence[RobotSnap], scans: Mapping[str, Sequence[int]] | None = None
) -> str:
    rows = [
        [
            r.id,
            _i(r.x, 1000),
            _i(r.y, 1000),
            _i(r.yaw, 1000),
            _i(r.vx, 1000),
            _i(r.wheel_left, 1000),
            _i(r.wheel_right, 1000),
            _i(r.lift, 1000),
            r.light,
            r.band,
            int(r.battery),
            r.status,
        ]
        for r in robots
    ]
    doc: dict[str, Any] = {'t': int(t_ms), 'r': rows}
    if scans:
        doc['s'] = {k: list(v) for k, v in scans.items()}
    return json.dumps(doc, separators=(',', ':'), allow_nan=False)


def _int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def parse_frame(text: str) -> dict[str, Any]:
    """Validate a frame; raises ValueError naming the first problem."""
    try:
        doc = json.loads(text)
    except json.JSONDecodeError as exc:
        raise ValueError('frame is not JSON') from exc
    if not isinstance(doc, dict) or set(doc) - {'t', 'r', 's'} or not {'t', 'r'} <= set(doc):
        raise ValueError('frame must have t, r and optionally s')
    if not _int(doc['t']) or doc['t'] < 0:
        raise ValueError('frame t must be a non-negative integer')
    if not isinstance(doc['r'], list) or len(doc['r']) > 6:
        raise ValueError('frame r must list at most six robots')
    for row in doc['r']:
        if not isinstance(row, list) or len(row) != 12:
            raise ValueError('each robot row has 12 entries')
        rid, *nums, light, band, battery, status = row
        if not isinstance(rid, str) or not _ROBOT.match(rid):
            raise ValueError(f'bad robot id {rid!r}')
        if not all(_int(n) for n in nums):
            raise ValueError(f'{rid}: pose, speed, wheels and lift must be integers')
        if light not in LIGHTS:
            raise ValueError(f'{rid}: bad light {light!r}')
        if not isinstance(band, str) or not _BAND.match(band):
            raise ValueError(f'{rid}: bad band {band!r}')
        if not _int(battery) or not -1 <= battery <= 100:
            raise ValueError(f'{rid}: battery must be -1..100')
        if status not in STATUSES:
            raise ValueError(f'{rid}: bad status {status!r}')
    for rid, beams in (doc.get('s') or {}).items():
        if not _ROBOT.match(rid) or not isinstance(beams, list) or len(beams) > MAX_BEAMS:
            raise ValueError(f'bad scan for {rid!r}')
        if not all(_int(b) and b >= NO_RETURN for b in beams):
            raise ValueError(f'{rid}: scan ranges must be integer centimetres or -1')
    return doc
