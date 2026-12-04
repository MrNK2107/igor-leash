"""Camera detection -> floor point -> temporary human zone (igor-amr 14.1; pure, no ROS).

Geometry. A full robot's camera sits `mount_x` m ahead of base_link and `mount_z` m above the
floor, pitched `pitch` rad down (igor_amr.urdf.xacro). The detection's bottom edge is where the
person's feet meet the floor, so the ray through that pixel is intersected with the floor plane
z = 0 (base_link stands on the floor). Cells are the planning grid of the browser world: cell
(x, y) is the square [x, x+1] x [-(y+1), -y] in the map frame.

Rules the zones keep:
  * only `human` zones, never `no-go` or `slow`, and never anything that removes a cell;
  * every zone covers the person's floor point plus a margin (`FOOTPRINT_M` + `MARGIN_M`), which
    absorbs the unprojection error;
  * a zone expires `EXPIRY_S` after the last detection that refreshed it.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

PERSON_CLASS = '1'
FOOTPRINT_M = 0.3
MARGIN_M = 1.0
EXPIRY_S = 5.0
TRACK_RADIUS_M = 2.5
MAX_ZONES = 8
MIN_BOX_PX = 6
# The camera's far clip is 15 m. A floor point farther than this comes from a box whose feet are
# hidden (behind racking): the ground estimate is then unreliable, so the box is dropped.
MAX_RANGE_M = 12.0


@dataclass(frozen=True)
class CameraRig:
    """igor_amr.urdf.xacro camera numbers (sensors.yaml: 640 x 360, hfov 1.3)."""

    width: int = 640
    height: int = 360
    hfov: float = 1.3
    mount_x: float = 0.365  # mast_x + 0.03
    mount_z: float = 1.20
    pitch: float = 0.35

    @property
    def focal(self) -> float:
        return (self.width / 2) / math.tan(self.hfov / 2)


@dataclass(frozen=True)
class Pose:
    """base_link in the map frame (Gazebo odometry is the world pose)."""

    x: float
    y: float
    yaw: float


@dataclass(frozen=True)
class Box:
    """A detection's 2D box in pixels: centre and size."""

    cx: float
    cy: float
    w: float
    h: float


@dataclass(frozen=True)
class Floor:
    x: float
    y: float
    range_m: float


def floor_point(rig: CameraRig, pose: Pose, u: float, v: float) -> Floor | None:
    """Where the ray through pixel (u, v) meets the floor, in the map frame, or None when the
    ray does not point below the horizon (or the point is behind the camera)."""
    f = rig.focal
    a = (u - rig.width / 2) / f  # right
    b = (v - rig.height / 2) / f  # down
    sp, cp = math.sin(rig.pitch), math.cos(rig.pitch)
    dx, dy, dz = cp - b * sp, -a, -sp - b * cp  # base_link frame: x forward, y left, z up
    if dz >= -1e-9:
        return None
    t = rig.mount_z / -dz
    bx, by = rig.mount_x + t * dx, t * dy
    cy, sy = math.cos(pose.yaw), math.sin(pose.yaw)
    return Floor(
        pose.x + bx * cy - by * sy,
        pose.y + bx * sy + by * cy,
        math.hypot(t * dx, t * dy),
    )


def project(rig: CameraRig, pose: Pose, x: float, y: float) -> tuple[float, float] | None:
    """Pixel of the floor point (x, y) in the map frame (inverse of `floor_point`; for tests)."""
    cy, sy = math.cos(-pose.yaw), math.sin(-pose.yaw)
    rx, ry = x - pose.x, y - pose.y
    bx, by, bz = rx * cy - ry * sy - rig.mount_x, rx * sy + ry * cy, -rig.mount_z
    sp, cp = math.sin(rig.pitch), math.cos(rig.pitch)
    fwd, left, up = bx * cp - bz * sp, by, bx * sp + bz * cp  # camera_link frame
    if fwd <= 1e-9:
        return None
    f = rig.focal
    return rig.width / 2 - f * left / fwd, rig.height / 2 - f * up / fwd


def box_floor_point(rig: CameraRig, pose: Pose, box: Box) -> Floor | None:
    """The person's floor point: bottom-centre of the box. Boxes too small to mean anything, and
    floor points beyond MAX_RANGE_M (feet hidden behind something), are dropped."""
    if box.w < MIN_BOX_PX or box.h < MIN_BOX_PX:
        return None
    hit = floor_point(rig, pose, box.cx, box.cy + box.h / 2)
    return hit if hit is not None and hit.range_m <= MAX_RANGE_M else None


def cells_near(x: float, y: float, radius: float, width: int, height: int) -> list[tuple[int, int]]:
    """Grid cells whose square lies within `radius` of the map point (x, y), inside the grid,
    sorted by (x, y)."""
    out: list[tuple[int, int]] = []
    px, py = x, -y  # planning frame: cell row grows towards map -y
    for cx in range(max(0, math.floor(px - radius)), min(width, math.floor(px + radius) + 1)):
        for cy in range(max(0, math.floor(py - radius)), min(height, math.floor(py + radius) + 1)):
            nx = min(max(px, cx), cx + 1)
            ny = min(max(py, cy), cy + 1)
            if math.hypot(px - nx, py - ny) <= radius:
                out.append((cx, cy))
    return out


@dataclass
class _Track:
    k: int
    x: float
    y: float
    seen_s: float
    detected_ms: int
    seen_by: str = ''
    cells: list[tuple[int, int]] = field(default_factory=list)


class ZoneTracker:
    """Live person zones. `update` takes floor points seen at one instant; `zones` lists the
    live ones. A point within TRACK_RADIUS_M of a live track moves that track, else it starts
    a new one (at most MAX_ZONES live; further points are dropped)."""

    def __init__(self, width: int, height: int) -> None:
        self.width, self.height = width, height
        self._tracks: list[_Track] = []
        self._next = 1

    def update(
        self, now_s: float, points: list[tuple[float, float]], detected_ms: int, seen_by: str = ''
    ) -> None:
        self.expire(now_s)
        for x, y in points:
            cells = cells_near(x, y, FOOTPRINT_M + MARGIN_M, self.width, self.height)
            if not cells:  # outside the grid: nothing a plan could enter
                continue
            near = min(self._tracks, key=lambda t: math.hypot(t.x - x, t.y - y), default=None)
            if near is not None and math.hypot(near.x - x, near.y - y) <= TRACK_RADIUS_M:
                track = near
            elif len(self._tracks) < MAX_ZONES:
                track = _Track(self._next, x, y, now_s, detected_ms)
                self._next += 1
                self._tracks.append(track)
            else:
                continue
            track.x, track.y, track.seen_s, track.cells = x, y, now_s, cells
            track.detected_ms, track.seen_by = detected_ms, seen_by

    def expire(self, now_s: float) -> bool:
        """Drop tracks unseen for EXPIRY_S; True when one was dropped."""
        live = [t for t in self._tracks if now_s - t.seen_s < EXPIRY_S]
        changed = len(live) != len(self._tracks)
        self._tracks = live
        return changed

    def zones(self, now_s: float) -> list[dict]:
        """The zones as JSON-ready dicts: `human` only, with the estimated floor point."""
        return [
            {
                'id': f'dyn-person-{t.k}',
                'label': f'person zone {t.k}',
                'kind': 'human',
                'cells': [[cx, cy] for cx, cy in t.cells],
                'x': round(t.x, 2),
                'y': round(t.y, 2),
                'seenBy': t.seen_by,
                'detectedMs': t.detected_ms,
                'expiresMs': round((t.seen_s + EXPIRY_S) * 1000),
            }
            for t in self._tracks
            if now_s - t.seen_s < EXPIRY_S
        ]
