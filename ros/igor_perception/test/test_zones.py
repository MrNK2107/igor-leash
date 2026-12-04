"""Pure tests for igor_perception.zones (igor-amr 14.1): geometry, cells, tracker."""

import json
import math
from pathlib import Path

import pytest
from igor_perception.zones import (
    EXPIRY_S,
    FOOTPRINT_M,
    MARGIN_M,
    MAX_RANGE_M,
    Box,
    CameraRig,
    Pose,
    ZoneTracker,
    box_floor_point,
    cells_near,
    floor_point,
    project,
)

RIG = CameraRig()
# Robot 1 at its night-pick start: cell (50, 14), facing south (map -y).
ROBOT_1 = Pose(50.5, -14.5, -math.pi / 2)
WORKER = json.loads(
    (Path(__file__).parents[2] / 'igor_gazebo/config/fulfilment.worker.json').read_text()
)
W, H = 70, 50


def test_projection_round_trips_the_floor():
    for x, y in [(50.5, -20.5), (52.5, -20.5), (49.0, -18.0), (51.0, -17.0)]:
        uv = project(RIG, ROBOT_1, x, y)
        assert uv is not None
        back = floor_point(RIG, ROBOT_1, *uv)
        assert back is not None
        assert (back.x, back.y) == pytest.approx((x, y), abs=1e-6)


def test_optical_axis_meets_the_floor_where_the_urdf_says():
    hit = floor_point(RIG, Pose(0, 0, 0), RIG.width / 2, RIG.height / 2)
    assert hit is not None
    assert hit.x == pytest.approx(RIG.mount_x + RIG.mount_z / math.tan(RIG.pitch), abs=1e-6)
    assert hit.y == pytest.approx(0, abs=1e-9)


def test_above_the_horizon_is_no_floor_point():
    assert floor_point(RIG, Pose(0, 0, 0), RIG.width / 2, 0) is None


def test_worker_at_the_far_end_of_the_loop_is_in_robot_1s_view():
    bx, by = WORKER['b']
    uv = project(RIG, ROBOT_1, bx, by)
    assert uv is not None and 0 <= uv[0] < RIG.width and 0 <= uv[1] < RIG.height
    ax, ay = WORKER['a']
    uv_a = project(RIG, ROBOT_1, ax, ay)
    assert uv_a is None or not (0 <= uv_a[0] < RIG.width)


def test_box_bottom_centre_is_the_floor_point_and_tiny_boxes_are_ignored():
    uv = project(RIG, ROBOT_1, 52.5, -20.5)
    assert uv is not None
    hit = box_floor_point(RIG, ROBOT_1, Box(uv[0], uv[1] - 40, 30, 80))
    assert hit is not None and (hit.x, hit.y) == pytest.approx((52.5, -20.5), abs=1e-6)
    assert box_floor_point(RIG, ROBOT_1, Box(100, 100, 3, 3)) is None


def test_cells_cover_the_footprint_plus_one_metre_inside_the_grid():
    cells = set(cells_near(52.5, -20.5, FOOTPRINT_M + MARGIN_M, W, H))
    assert (52, 20) in cells  # the worker's own cell
    assert {(51, 20), (53, 20), (52, 19), (52, 21)} <= cells
    assert (55, 20) not in cells and (52, 23) not in cells
    # every cell square is within the radius (oracle: nearest point of the square)
    for cx, cy in cells:
        nx, ny = min(max(52.5, cx), cx + 1), min(max(20.5, cy), cy + 1)
        assert math.hypot(52.5 - nx, 20.5 - ny) <= FOOTPRINT_M + MARGIN_M + 1e-9
    assert cells_near(0.2, -0.2, 2.0, W, H)[0] == (0, 0)
    assert all(0 <= x < W and 0 <= y < H for x, y in cells_near(0.2, -0.2, 2.0, W, H))


def test_zone_covers_the_worker_for_the_whole_walk_with_the_floor_error():
    # The worker stands within the zone of a detection of the previous 0.5 s of walking.
    for _t, x, y, _ in WORKER['waypoints']:
        if x < 46.5:  # robot 1 cannot see the west end of the loop
            continue
        tracker = ZoneTracker(W, H)
        tracker.update(0.0, [(x - 0.4, y)], 0)
        cells = {tuple(c) for c in tracker.zones(0.0)[0]['cells']}
        assert (math.floor(x), math.floor(-y)) in cells


def test_tracker_merges_near_points_and_keeps_far_ones_apart():
    t = ZoneTracker(W, H)
    t.update(1.0, [(52.5, -20.5)], 1000, 'robot_1/camera_optical_link')
    t.update(1.2, [(52.7, -20.5), (40.5, -5.5)], 1200)
    zones = t.zones(1.2)
    assert [z['id'] for z in zones] == ['dyn-person-1', 'dyn-person-2']
    assert zones[0]['x'] == 52.7 and zones[0]['seenBy'] == ''


def test_zones_are_human_only_and_expire_five_seconds_after_the_last_detection():
    t = ZoneTracker(W, H)
    t.update(10.0, [(52.5, -20.5)], 10000)
    (zone,) = t.zones(10.0)
    assert zone['kind'] == 'human' and zone['expiresMs'] == round((10.0 + EXPIRY_S) * 1000)
    assert t.zones(14.9) and not t.zones(15.0)
    assert t.expire(15.0) is True and t.expire(15.1) is False
    t.update(15.2, [(52.5, -20.5)], 15200)  # a fresh sighting is a new zone, not the old one
    assert t.zones(15.2)[0]['id'] == 'dyn-person-2'


def test_a_new_sighting_refreshes_the_expiry():
    t = ZoneTracker(W, H)
    t.update(0.0, [(52.5, -20.5)], 0)
    t.update(4.0, [(52.6, -20.5)], 4000)
    assert t.zones(8.0) and not t.zones(9.0)


def test_at_most_eight_zones():
    t = ZoneTracker(W, H)
    t.update(0.0, [(float(5 * i + 1), -3.5) for i in range(12)], 0)
    assert len(t.zones(0.0)) == 8


def test_far_floor_points_from_hidden_feet_are_dropped_and_off_grid_ones_make_no_zone():
    # a box whose bottom is just below the horizon row maps to a floor point far beyond the clip
    far = box_floor_point(RIG, ROBOT_1, Box(320, 20, 40, 100))
    assert far is None or far.range_m <= MAX_RANGE_M
    t = ZoneTracker(W, H)
    t.update(0.0, [(25.8, -55.0), (22.6, -59.7)], 0)
    assert t.zones(0.0) == []
