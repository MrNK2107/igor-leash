"""Tower light requests for Gazebo (pure, no ROS)."""

from __future__ import annotations

import pytest
from igor_bringup.lights_gz import (
    STATES,
    accepted,
    find_visual_ids,
    marker_request,
    visual_request,
)

# Shape of `gz service -s /world/igor_fulfilment/scene/info` (trimmed from a real run).
SCENE = """name: "igor_fulfilment"
model {
  name: "building"
  id: 9
  link {
    name: "link"
    id: 10
    visual {
      name: "tower_light_lens_decoy_outside_a_robot_link"
      id: 11
    }
  }
}
model {
  name: "robot_1"
  id: 1683
  pose {
    position {
      x: 50.5
    }
  }
  link {
    name: "base_link"
    id: 1684
    visual {
      name: "base_link_fixed_joint_lump__tower_light_post_visual_10"
      id: 1695
      parent_id: 1684
      material {
        ambient {
          r: 0.2
        }
      }
    }
    visual {
      name: "base_link_fixed_joint_lump__tower_light_lens_visual_13"
      id: 1698
      parent_id: 1684
    }
  }
}
model {
  name: "robot_2"
  id: 1750
  link {
    name: "base_link"
    id: 1751
    visual {
      name: "base_link_fixed_joint_lump__tower_light_lens_visual_13"
      id: 1765
    }
  }
}
"""


def test_finds_each_robots_lens_visual() -> None:
    ids = find_visual_ids(SCENE)
    assert ids['robot_1'] == 1698
    assert ids['robot_2'] == 1765
    # Nested fields (material.ambient) never overwrite the visual's own name or id.
    assert 'robot_3' not in ids


@pytest.mark.parametrize('state', STATES)
def test_visual_request_sets_the_lens_material(state: str) -> None:
    req = visual_request(1698, state)
    assert req.startswith('id: 1698, material: {')
    for key in ('ambient', 'diffuse', 'emissive'):
        assert f'{key}: {{r: ' in req
    if state == 'off':
        assert 'emissive: {r: 0.000, g: 0.000, b: 0.000' in req


def test_red_is_red_and_unknown_states_are_refused() -> None:
    assert 'diffuse: {r: 1.000, g: 0.080, b: 0.050' in visual_request(1, 'red')
    with pytest.raises(ValueError):
        visual_request(1, 'purple')
    with pytest.raises(ValueError):
        marker_request('robot_1', 1, 'purple')


def test_marker_fallback_is_parented_to_the_robot() -> None:
    req = marker_request('robot_2', 2, 'amber')
    assert 'action: ADD_MODIFY' in req and 'type: SPHERE' in req
    assert 'parent: "robot_2"' in req and 'id: 2' in req


def test_reply_parsing() -> None:
    assert accepted('data: true\n')
    assert not accepted('data: false\n')
    assert not accepted('Service call timed out')
