/* global console */
// Usage: node scripts/export-world.mjs [--map <id>] [--scenario <id>] [--check]
// (npm run ros:export [-- --check])
//
// One World, two runtimes (igor-ros2 design §6, igor-amr task 4): turns the same seeded World the
// browser draws (`buildWorld(map, 1)` + `applyEvents(scenario)`) into the Gazebo world and the ROS
// configs, and turns `safetyFields.ts` into the collision-monitor and sensor YAML:
//
//   ros/igor_gazebo/worlds/<map>.sdf                      static warehouse, no robots
//   ros/igor_gazebo/worlds/<map>.world.json               grid, zones, places, robots, hashPayload
//   ros/igor_gazebo/config/<map>.bridge.yaml              ros_gz_bridge rows per robot
//   ros/igor_gazebo/config/<map>.<scenario>.robots.yaml   spawn list (robots 1-2 full)
//   ros/igor_bringup/config/collision_monitor.yaml        velocity polygons (igor-fields-hash header)
//   ros/igor_description/config/sensors.yaml              lidar and camera numbers for the xacro
//   ros/igor_gazebo/config/<map>.worker.json              the walking worker's loop (maps with one)
//
// The walking worker (WORKERS below) is a Gazebo <actor> in the SDF and a dynamic overlay only:
// it is not part of the World, the planning grid or the world hash.
//
// Files are written only when their content changes; --check writes nothing and exits 1 when a
// committed file differs from a fresh export. Never edit the generated files by hand.
//
// Frames: World +X east, +Z south, +Y up; ROS map is ENU, so world (x, z, y) -> map (x, -z, y)
// and planning cell (x, y) has its centre at map (x + 0.5, -(y + 0.5)).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SEED = 1;
/** Robots 1..FULL_ROBOTS carry lidar, camera, IMU and dock contacts (igor-amr requirement 1.2). */
export const FULL_ROBOTS = 2;
/** Pallet visuals in the racking, per map (igor-ros2 requirement 2.3). */
export const PALLET_CAP = 600;
export const DEFAULT_MAP = 'fulfilment';
export const DEFAULT_SCENARIO = 'night-pick';

const HALF_PI = Math.PI / 2;
export const FACING_YAW = { N: HALF_PI, E: 0, S: -HALF_PI, W: Math.PI };

// ---------------------------------------------------------------------------------------------
// Numbers and frames

/** Fixed-point text for SDF numbers: 4 decimals at most, no "-0". */
export function num(v) {
  const r = Math.round(v * 1e4) / 1e4;
  return Object.is(r, -0) || r === 0 ? '0' : String(r);
}

/** YAML double: always with a decimal point, so ROS parameters declared double never see an int. */
function dbl(v) {
  const r = Math.round(v * 1e6) / 1e6;
  const s = Object.is(r, -0) ? '0' : String(r);
  return /[.e]/.test(s) ? s : `${s}.0`;
}

/** World (x, z) in metres -> ROS map (x, y). */
export function toMap(x, z) {
  return [x, -z];
}

/** Centre of planning cell (x, y) in the ROS map frame. */
export function cellCenter(cell) {
  return [cell.x + 0.5, -(cell.y + 0.5)];
}

/** World heading (radians, 0 = north, clockwise from above) -> ROS yaw (counter-clockwise from east). */
function headingYaw(heading) {
  return HALF_PI - heading;
}

function rgba(hex, alpha = 1) {
  const v = Number.parseInt(hex.slice(1), 16);
  const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => num(x / 255));
  return `${c.join(' ')} ${num(alpha)}`;
}

const PALETTE = {
  floor: '#3b3f47',
  yard: '#24262b',
  wall: '#8d97a8',
  wallTrim: '#5b6474',
  window: '#9fc6e6',
  column: '#6e7480',
  guard: '#f2c230',
  upright: '#2f5fb3',
  beam: '#e8742c',
  truss: '#59606c',
  conveyorFrame: '#5a6170',
  belt: '#1e2128',
  workstation: '#9aa1ad',
  roomWall: '#d9dde3',
  furniture: '#6b5b4b',
  doorFrame: '#f2c230',
  leveller: '#4a4f58',
  trailerChassis: '#2a2c31',
  tyre: '#151618',
  charger: '#7bd88f',
  nogo: '#ff4d4d',
  human: '#4d9fff',
  slow: '#ffcc33',
  lineYellow: '#f2c230',
  lineWhite: '#e8e8e8',
  hatchRed: '#d63a3a',
  walkway: '#2f9e5b',
  vest: '#ff8a1e',
  trousers: '#262b3a',
  skin: '#d8a27a',
  forklift: '#f0b323',
  signAisle: '#2f5fb3',
  signDock: '#e8742c',
  signWarning: '#f2c230',
  signInfo: '#2f9e5b',
};
const LIVERIES = ['#c9ccd2', '#b23a3a', '#2f5fb3', '#2f8a57', '#e0e3e8', '#d9822b'];
const LOADS = ['#c98f3f', '#b07a3a', '#a8b3c2', '#8c6b4a', '#d0c3a4', '#6f8fb0'];
const PALLET_WOOD = '#b98b52';

// ---------------------------------------------------------------------------------------------
// SDF pieces

function material(hex, alpha = 1, emissive = false) {
  const em = emissive ? `<emissive>${rgba(hex, 1)}</emissive>` : '';
  return `<material><ambient>${rgba(hex, alpha)}</ambient><diffuse>${rgba(hex, alpha)}</diffuse><specular>0.1 0.1 0.1 1</specular>${em}</material>`;
}

function pose([x, y, z], yaw = 0) {
  return `<pose>${num(x)} ${num(y)} ${num(z)} 0 0 ${num(yaw)}</pose>`;
}

/** One box visual; `c` is the centre in the map frame, `s` the size along map x, y, z. */
function boxVisual(name, c, s, hex, opts = {}) {
  const alpha = opts.alpha ?? 1;
  const transparency = alpha < 1 ? `<transparency>${num(1 - alpha)}</transparency>` : '';
  const shadows = opts.shadows === false ? '<cast_shadows>false</cast_shadows>' : '';
  return `<visual name="${name}">${pose(c, opts.yaw)}<geometry><box><size>${num(s[0])} ${num(s[1])} ${num(s[2])}</size></box></geometry>${material(hex, alpha, opts.emissive)}${transparency}${shadows}</visual>`;
}

function cylinderVisual(name, c, radius, length, hex) {
  return `<visual name="${name}">${pose(c)}<geometry><cylinder><radius>${num(radius)}</radius><length>${num(length)}</length></cylinder></geometry>${material(hex)}</visual>`;
}

function sphereVisual(name, c, radius, hex) {
  return `<visual name="${name}">${pose(c)}<geometry><sphere><radius>${num(radius)}</radius></sphere></geometry>${material(hex)}</visual>`;
}

function boxCollision(name, c, s) {
  return `<collision name="${name}">${pose(c)}<geometry><box><size>${num(s[0])} ${num(s[1])} ${num(s[2])}</size></box></geometry></collision>`;
}

/** Centre and size of a world floor rectangle extruded from height y0 to y1. */
function extrude(rect, y0, y1) {
  const [cx, cy] = toMap((rect.x0 + rect.x1) / 2, (rect.z0 + rect.z1) / 2);
  return { c: [cx, cy, (y0 + y1) / 2], s: [rect.x1 - rect.x0, rect.z1 - rect.z0, y1 - y0] };
}

function rectBox(name, rect, y0, y1, hex, opts) {
  const { c, s } = extrude(rect, y0, y1);
  return boxVisual(name, c, s, hex, opts);
}

/** A solid element: one collision (what the planner treats as blocked) plus its visual. */
function solidBox(name, rect, height, hex) {
  const { c, s } = extrude(rect, 0, height);
  return [boxCollision(`${name}_collision`, c, s), boxVisual(`${name}_visual`, c, s, hex)];
}

function model(name, body, extra = '') {
  return [
    `    <model name="${name}">`,
    '      <static>true</static>',
    extra ? `      ${extra}` : null,
    '      <link name="link">',
    ...body.map((line) => `        ${line}`),
    '      </link>',
    '    </model>',
  ]
    .filter((l) => l !== null)
    .join('\n');
}

function labelPlugin(label) {
  return `<plugin filename="gz-sim-label-system" name="gz::sim::systems::Label"><label>${label}</label></plugin>`;
}

// ---------------------------------------------------------------------------------------------
// Building parts

/** Wall pieces between the openings with sill 0 (the same rule the planning grid uses). */
export function wallPieces(wall) {
  const horizontal = wall.side === 'N' || wall.side === 'S';
  const start = horizontal ? wall.rect.x0 : wall.rect.z0;
  const end = horizontal ? wall.rect.x1 : wall.rect.z1;
  const piece = (a, b) =>
    horizontal
      ? { x0: a, z0: wall.rect.z0, x1: b, z1: wall.rect.z1 }
      : { x0: wall.rect.x0, z0: a, x1: wall.rect.x1, z1: b };
  const gaps = wall.openings
    .filter((o) => o.sill === 0)
    .map((o) => [start + o.along, start + o.along + o.width, o])
    .sort((a, b) => a[0] - b[0]);
  const solid = [];
  const lintels = [];
  let cursor = start;
  for (const [g0, g1, o] of gaps) {
    if (g0 - cursor > 0.001) solid.push(piece(cursor, g0));
    lintels.push({ rect: piece(g0, g1), y0: o.height });
    cursor = Math.max(cursor, g1);
  }
  if (end - cursor > 0.001) solid.push(piece(cursor, end));
  const windows = wall.openings
    .filter((o) => o.sill > 0)
    .map((o) => ({
      rect: piece(start + o.along, start + o.along + o.width),
      y0: o.sill,
      y1: o.sill + o.height,
    }));
  return { solid, lintels, windows };
}

function walls(world) {
  const out = [];
  for (const wall of world.walls) {
    const { solid, lintels, windows } = wallPieces(wall);
    solid.forEach((r, i) => out.push(...solidBox(`${wall.id}_${i}`, r, wall.height, PALETTE.wall)));
    lintels.forEach((l, i) =>
      out.push(rectBox(`${wall.id}_lintel_${i}`, l.rect, l.y0, wall.height, PALETTE.wall)),
    );
    // Windows: a glass pane proud of both faces of the wall, so they read from inside and out.
    const horizontal = wall.side === 'N' || wall.side === 'S';
    windows.forEach((w, i) => {
      const r = horizontal
        ? { ...w.rect, z0: w.rect.z0 - 0.02, z1: w.rect.z1 + 0.02 }
        : { ...w.rect, x0: w.rect.x0 - 0.02, x1: w.rect.x1 + 0.02 };
      out.push(rectBox(`${wall.id}_window_${i}`, r, w.y0, w.y1, PALETTE.window, { alpha: 0.7 }));
    });
    // A dark kick strip along the inside foot of every solid piece.
    solid.forEach((r, i) =>
      out.push(rectBox(`${wall.id}_kick_${i}`, r, 0, 0.4, PALETTE.wallTrim, { shadows: false })),
    );
  }
  return out;
}

function columns(world) {
  const out = [];
  for (const c of world.columns) {
    const h = c.size / 2;
    const rect = { x0: c.x - h, z0: c.z - h, x1: c.x + h, z1: c.z + h };
    out.push(...solidBox(c.id, rect, c.height, PALETTE.column));
    const g = { x0: rect.x0 - 0.03, z0: rect.z0 - 0.03, x1: rect.x1 + 0.03, z1: rect.z1 + 0.03 };
    out.push(rectBox(`${c.id}_guard`, g, 0, 1.2, PALETTE.guard));
  }
  return out;
}

function trusses(world) {
  return world.trusses.map((t) =>
    rectBox(
      t.id,
      { x0: t.x0, z0: t.z - 0.15, x1: t.x1, z1: t.z + 0.15 },
      t.y - 0.6,
      t.y,
      PALETTE.truss,
      {
        shadows: false,
      },
    ),
  );
}

function rackTop(rack) {
  return (rack.levels.at(-1) ?? 0) + 1.45;
}

/** Long axis of a rack run: 'x' when the run is wider than deep (in world x), else 'z'. */
function runAxis(rect) {
  return rect.x1 - rect.x0 >= rect.z1 - rect.z0 ? 'x' : 'z';
}

/** Sub-rectangle of a run between `a` and `b` metres along its long axis. */
function along(rect, axis, a, b) {
  return axis === 'x'
    ? { x0: rect.x0 + a, z0: rect.z0, x1: rect.x0 + b, z1: rect.z1 }
    : { x0: rect.x0, z0: rect.z0 + a, x1: rect.x1, z1: rect.z0 + b };
}

/** Sub-rectangle of a run between `a` and `b` metres across its depth. */
function across(rect, axis, a, b) {
  return axis === 'x'
    ? { x0: rect.x0, z0: rect.z0 + a, x1: rect.x1, z1: rect.z0 + b }
    : { x0: rect.x0 + a, z0: rect.z0, x1: rect.x0 + b, z1: rect.z1 };
}

function racks(world) {
  const out = [];
  for (const rack of world.racks) {
    const axis = runAxis(rack.rect);
    const length = axis === 'x' ? rack.rect.x1 - rack.rect.x0 : rack.rect.z1 - rack.rect.z0;
    const depth = axis === 'x' ? rack.rect.z1 - rack.rect.z0 : rack.rect.x1 - rack.rect.x0;
    const top = rackTop(rack);
    const { c, s } = extrude(rack.rect, 0, top);
    out.push(boxCollision(`${rack.id}_collision`, c, s));
    // Upright frames at every bay boundary.
    for (let i = 0; i <= rack.bays; i++) {
      const p = Math.min(length, i * rack.bayWidth);
      const a = Math.max(0, p - 0.05);
      const b = Math.min(length, p + 0.05);
      out.push(
        rectBox(`${rack.id}_upright_${i}`, along(rack.rect, axis, a, b), 0, top, PALETTE.upright),
      );
    }
    // Front and back beams at every level above the floor position.
    rack.levels.forEach((y, l) => {
      if (y < 0.3) return;
      for (const [side, a] of [
        ['f', 0],
        ['b', depth - 0.06],
      ]) {
        const r = across(along(rack.rect, axis, 0, length), axis, a, a + 0.06);
        out.push(
          rectBox(`${rack.id}_beam_${l}${side}`, r, y - 0.12, y, PALETTE.beam, { shadows: false }),
        );
      }
    });
  }
  return out;
}

/** Loaded rack slots, decimated evenly to at most PALLET_CAP visuals. */
export function palletSlots(world) {
  const all = [];
  for (const rack of world.racks) {
    for (const slot of rack.slots) if (slot.load !== 'empty') all.push({ rack, slot });
  }
  if (all.length <= PALLET_CAP) return all;
  const kept = [];
  let last = -1;
  all.forEach((item, i) => {
    const bucket = Math.floor((i * PALLET_CAP) / all.length);
    if (bucket !== last) {
      kept.push(item);
      last = bucket;
    }
  });
  return kept;
}

function pallets(world) {
  const out = [];
  for (const { rack, slot } of palletSlots(world)) {
    const axis = runAxis(rack.rect);
    const depth = axis === 'x' ? rack.rect.z1 - rack.rect.z0 : rack.rect.x1 - rack.rect.x0;
    const y = rack.levels[slot.level] ?? 0;
    const bay = along(
      rack.rect,
      axis,
      slot.bay * rack.bayWidth + 0.1,
      (slot.bay + 1) * rack.bayWidth - 0.1,
    );
    const r = across(bay, axis, 0.05, depth - 0.05);
    const loadH = slot.load === 'pallet' ? 0.35 + slot.fill * 0.85 : 0.25 + slot.fill * 0.9;
    const name = `${rack.id}_${slot.bay}_${slot.level}`;
    // One visual per slot (pallet and goods together) keeps the world inside the visual budget.
    out.push(rectBox(name, r, y, y + 0.15 + loadH, LOADS[slot.tint % LOADS.length]));
  }
  for (const st of world.stacks) {
    const tierH = 1.3;
    for (let t = 0; t < st.tiers; t++) {
      out.push(rectBox(`${st.id}_pallet_${t}`, st.rect, t * tierH, t * tierH + 0.15, PALLET_WOOD));
      out.push(
        rectBox(
          `${st.id}_load_${t}`,
          st.rect,
          t * tierH + 0.15,
          (t + 1) * tierH - 0.05,
          LOADS[(st.tint + t) % LOADS.length],
        ),
      );
    }
  }
  return out;
}

function stackCollisions(world) {
  return world.stacks.map((st) => {
    const { c, s } = extrude(st.rect, 0, st.tiers * 1.3);
    return boxCollision(`${st.id}_collision`, c, s);
  });
}

function conveyors(world) {
  const out = [];
  for (const cv of world.conveyors) {
    const { c, s } = extrude(cv.rect, 0, cv.height);
    out.push(boxCollision(`${cv.id}_collision`, c, s));
    out.push(rectBox(`${cv.id}_belt`, cv.rect, cv.height - 0.12, cv.height - 0.04, PALETTE.belt));
    const axis = runAxis(cv.rect);
    const length = axis === 'x' ? cv.rect.x1 - cv.rect.x0 : cv.rect.z1 - cv.rect.z0;
    const depth = axis === 'x' ? cv.rect.z1 - cv.rect.z0 : cv.rect.x1 - cv.rect.x0;
    for (const [side, a] of [
      ['l', 0],
      ['r', depth - 0.05],
    ]) {
      const rail = across(cv.rect, axis, a, a + 0.05);
      out.push(
        rectBox(`${cv.id}_rail_${side}`, rail, cv.height - 0.2, cv.height, PALETTE.conveyorFrame),
      );
    }
    const legs = Math.max(2, Math.round(length / 2) + 1);
    for (let i = 0; i < legs; i++) {
      const p = 0.1 + (i * (length - 0.2)) / (legs - 1);
      const leg = across(along(cv.rect, axis, p - 0.04, p + 0.04), axis, 0.05, depth - 0.05);
      out.push(rectBox(`${cv.id}_leg_${i}`, leg, 0, cv.height - 0.12, PALETTE.conveyorFrame));
    }
  }
  return out;
}

function workstations(world) {
  const out = [];
  for (const ws of world.workstations) {
    const { c, s } = extrude(ws.rect, 0, 0.9);
    out.push(boxCollision(`${ws.id}_collision`, c, s));
    out.push(rectBox(`${ws.id}_top`, ws.rect, 0.85, 0.9, PALETTE.workstation));
    const inner = {
      x0: ws.rect.x0 + 0.1,
      z0: ws.rect.z0 + 0.1,
      x1: ws.rect.x1 - 0.1,
      z1: ws.rect.z1 - 0.1,
    };
    out.push(rectBox(`${ws.id}_base`, inner, 0, 0.85, PALETTE.conveyorFrame));
    out.push(
      rectBox(
        `${ws.id}_screen`,
        { ...inner, z0: inner.z0, z1: inner.z0 + 0.05 },
        0.9,
        1.35,
        PALETTE.belt,
      ),
    );
  }
  return out;
}

/** Room: one collision box over the whole footprint (the planner blocks it), thin walls with a door. */
function rooms(world) {
  const out = [];
  const t = 0.1;
  for (const room of world.rooms) {
    const { c, s } = extrude(room.rect, 0, room.height);
    out.push(boxCollision(`${room.id}_collision`, c, s));
    const r = room.rect;
    const sides = {
      N: { horizontal: true, rect: { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z0 + t } },
      S: { horizontal: true, rect: { x0: r.x0, z0: r.z1 - t, x1: r.x1, z1: r.z1 } },
      W: { horizontal: false, rect: { x0: r.x0, z0: r.z0, x1: r.x0 + t, z1: r.z1 } },
      E: { horizontal: false, rect: { x0: r.x1 - t, z0: r.z0, x1: r.x1, z1: r.z1 } },
    };
    for (const [side, def] of Object.entries(sides)) {
      const wall = {
        side,
        rect: def.rect,
        openings: room.doors
          .filter((d) => d.side === side)
          .map((d) => ({ ...d, sill: 0, height: 2.1 })),
      };
      const { solid, lintels } = wallPieces(wall);
      solid.forEach((p, i) =>
        out.push(rectBox(`${room.id}_wall_${side}${i}`, p, 0, room.height, PALETTE.roomWall)),
      );
      lintels.forEach((l, i) =>
        out.push(
          rectBox(`${room.id}_lintel_${side}${i}`, l.rect, l.y0, room.height, PALETTE.roomWall),
        ),
      );
    }
    for (const f of room.furniture) out.push(rectBox(f.id, f.rect, 0, f.height, PALETTE.furniture));
  }
  return out;
}

function docks(world) {
  const out = [];
  for (const dock of world.docks) {
    const d = dock.doorRect;
    const vertical = dock.facing === 'E' || dock.facing === 'W';
    const wall = world.walls.find((w) => w.id === dock.wallId);
    const wallStart = vertical ? wall?.rect.z0 : wall?.rect.x0;
    const doorStart = vertical ? d.z0 : d.x0;
    const opening = wall?.openings.find(
      (o) => o.kind === 'dock' && Math.abs((wallStart ?? 0) + o.along - doorStart) < 0.01,
    );
    const height = opening?.height ?? 3.5;
    // Yellow frame: two posts and a header just inside the door.
    const posts = vertical
      ? [
          { x0: d.x0 - 0.15, z0: d.z0, x1: d.x0, z1: d.z0 + 0.12 },
          { x0: d.x0 - 0.15, z0: d.z1 - 0.12, x1: d.x0, z1: d.z1 },
        ]
      : [
          { x0: d.x0, z0: d.z0 - 0.15, x1: d.x0 + 0.12, z1: d.z0 },
          { x0: d.x1 - 0.12, z0: d.z0 - 0.15, x1: d.x1, z1: d.z0 },
        ];
    posts.forEach((p, i) =>
      out.push(rectBox(`${dock.id}_post_${i}`, p, 0, height, PALETTE.doorFrame)),
    );
    const header = vertical
      ? { x0: d.x0 - 0.15, z0: d.z0, x1: d.x0, z1: d.z1 }
      : { x0: d.x0, z0: d.z0 - 0.15, x1: d.x1, z1: d.z0 };
    out.push(rectBox(`${dock.id}_header`, header, height - 0.15, height, PALETTE.doorFrame));
    out.push(
      rectBox(`${dock.id}_leveller`, dock.apron, 0, 0.02, PALETTE.leveller, { shadows: false }),
    );
    if (dock.trailer) out.push(...trailer(dock));
  }
  return out;
}

/** A trailer backed onto the door, outside the building (outside the planning grid). */
function trailer(dock) {
  const tr = dock.trailer;
  const d = dock.doorRect;
  const width = 2.55;
  const out = [];
  const mid = dock.facing === 'E' || dock.facing === 'W' ? (d.z0 + d.z1) / 2 : (d.x0 + d.x1) / 2;
  const sign = dock.facing === 'E' || dock.facing === 'S' ? 1 : -1;
  const face =
    dock.facing === 'E' ? d.x1 : dock.facing === 'W' ? d.x0 : dock.facing === 'S' ? d.z1 : d.z0;
  const span = (a, b) => {
    const p0 = face + sign * a;
    const p1 = face + sign * b;
    const lo = Math.min(p0, p1);
    const hi = Math.max(p0, p1);
    return dock.facing === 'E' || dock.facing === 'W'
      ? { x0: lo, z0: mid - width / 2, x1: hi, z1: mid + width / 2 }
      : { x0: mid - width / 2, z0: lo, x1: mid + width / 2, z1: hi };
  };
  const livery = LIVERIES[tr.livery % LIVERIES.length];
  const body = span(0.05, 0.05 + tr.length);
  const { c, s } = extrude(body, 1.2, 4.0);
  out.push(boxCollision(`${tr.id}_collision`, c, s));
  out.push(boxVisual(`${tr.id}_body`, c, s, livery));
  out.push(
    rectBox(`${tr.id}_chassis`, span(0.3, tr.length - 0.2), 0.9, 1.2, PALETTE.trailerChassis),
  );
  out.push(rectBox(`${tr.id}_axles`, span(tr.length - 4.2, tr.length - 1.2), 0, 0.9, PALETTE.tyre));
  out.push(
    rectBox(
      `${tr.id}_legs`,
      span(tr.length - 9.5, tr.length - 9.2),
      0,
      0.9,
      PALETTE.trailerChassis,
    ),
  );
  if (tr.open) out.push(rectBox(`${tr.id}_opening`, span(0.0, 0.06), 1.3, 3.9, PALETTE.belt));
  if (tr.tractor) {
    out.push(
      rectBox(`${tr.id}_tractor_cab`, span(tr.length + 0.6, tr.length + 3.0), 1.0, 3.8, livery),
    );
    out.push(
      rectBox(
        `${tr.id}_tractor_base`,
        span(tr.length - 0.8, tr.length + 3.2),
        0,
        1.0,
        PALETTE.trailerChassis,
      ),
    );
  }
  return out;
}

function chargers(world) {
  const out = [];
  for (const ch of world.chargers) {
    const r = {
      x0: ch.cell.x + 0.1,
      z0: ch.cell.y + 0.1,
      x1: ch.cell.x + 0.9,
      z1: ch.cell.y + 0.9,
    };
    out.push(
      rectBox(`${ch.id}_pad`, r, 0, 0.012, PALETTE.charger, { emissive: true, shadows: false }),
    );
  }
  return out;
}

function signs(world) {
  const colour = {
    aisle: PALETTE.signAisle,
    dock: PALETTE.signDock,
    warning: PALETTE.signWarning,
    info: PALETTE.signInfo,
  };
  return world.signs.map((sg) => {
    const [x, y] = toMap(sg.x, sg.z);
    const wide = sg.style === 'aisle' ? 1.0 : 1.4;
    return boxVisual(sg.id, [x, y, sg.y], [wide, 0.06, 0.6], colour[sg.style], {
      yaw: FACING_YAW[sg.facing] - HALF_PI,
    });
  });
}

// ---------------------------------------------------------------------------------------------
// Floor, zones, people

function floorMarkings(world) {
  const out = [];
  const flat = (name, rect, hex, z, alpha = 1) =>
    out.push(rectBox(name, rect, z, z + 0.004, hex, { alpha, shadows: false }));
  for (const m of world.markings) {
    if (m.kind === 'line' || m.kind === 'stop') {
      const width = m.kind === 'stop' ? 0.3 : m.width;
      const hex =
        m.kind === 'stop'
          ? PALETTE.lineWhite
          : m.color === 'yellow'
            ? PALETTE.lineYellow
            : PALETTE.lineWhite;
      const [ax, ay] = toMap(m.from[0], m.from[1]);
      const [bx, by] = toMap(m.to[0], m.to[1]);
      const len = Math.hypot(bx - ax, by - ay);
      const yaw = Math.atan2(by - ay, bx - ax);
      const dashed = m.kind === 'line' && m.dashed;
      const pieces = dashed ? Math.max(1, Math.floor(len / 2)) : 1;
      for (let i = 0; i < pieces; i++) {
        const t0 = dashed ? i * 2 : 0;
        const l = dashed ? Math.min(1, len - t0) : len;
        const tc = (t0 + l / 2) / len;
        const c = [ax + (bx - ax) * tc, ay + (by - ay) * tc, 0.004];
        out.push(boxVisual(`${m.id}_${i}`, c, [l, width, 0.004], hex, { yaw, shadows: false }));
      }
    } else if (m.kind === 'hatch') {
      flat(m.id, m.rect, m.color === 'red' ? PALETTE.hatchRed : PALETTE.lineYellow, 0.003, 0.85);
    } else if (m.kind === 'walkway') {
      flat(m.id, m.rect, PALETTE.walkway, 0.002, 0.8);
    } else if (m.kind === 'crossing') {
      // Zebra stripes across the walking direction.
      const ns = m.facing === 'N' || m.facing === 'S';
      const len = ns ? m.rect.z1 - m.rect.z0 : m.rect.x1 - m.rect.x0;
      const stripes = Math.max(1, Math.floor(len / 0.8));
      for (let i = 0; i < stripes; i++) {
        const a = i * 0.8 + 0.2;
        const r = ns
          ? { ...m.rect, z0: m.rect.z0 + a, z1: m.rect.z0 + a + 0.4 }
          : { ...m.rect, x0: m.rect.x0 + a, x1: m.rect.x0 + a + 0.4 };
        flat(`${m.id}_${i}`, r, PALETTE.lineWhite, 0.005);
      }
    } else if (m.kind === 'arrow') {
      const [x, y] = toMap(m.x, m.z);
      out.push(
        boxVisual(m.id, [x, y, 0.005], [0.8, 0.25, 0.004], PALETTE.lineWhite, {
          yaw: FACING_YAW[m.facing],
          shadows: false,
        }),
      );
    }
  }
  return out;
}

function zoneVisuals(world) {
  const colour = { 'no-go': PALETTE.nogo, human: PALETTE.human, slow: PALETTE.slow };
  const out = [];
  for (const z of world.zones) {
    z.rects.forEach((r, i) =>
      out.push(
        rectBox(`${z.id}_${i}`, r, 0.006, 0.01, colour[z.kind], { alpha: 0.35, shadows: false }),
      ),
    );
  }
  return out;
}

function people(world) {
  const out = [];
  for (const p of world.people) {
    const [x, y] = toMap(p.x, p.z);
    out.push(
      boxVisual(`${p.id}_legs`, [x, y, 0.45], [0.22, 0.34, 0.9], PALETTE.trousers, {
        yaw: headingYaw(p.heading),
      }),
    );
    out.push(cylinderVisual(`${p.id}_torso`, [x, y, 1.22], 0.21, 0.64, PALETTE.vest));
    out.push(sphereVisual(`${p.id}_head`, [x, y, 1.66], 0.12, PALETTE.skin));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// The walking worker (igor-amr requirement 14.1, design 14 [S-a])
//
// A dynamic overlay, not part of the World: the browser world, the planning grid and the world
// hash never see it (Leash learns about the worker only from robot 1's or 2's camera, as a
// temporary human zone). One Gazebo <actor> per map that has one: a person in a hi-vis vest who
// steps out of the racking walkway, walks east across the open floor in front of robots 1 and 2
// (their night-pick start, cameras facing south), stands, walks back and waits out of view.

/** Hi-vis copy of Gazebo Fuel's walking actor, made by `make ros-assets` (never committed). */
export const WORKER_MESH = 'model://igor_worker/meshes/walk_hivis.dae';

export const WORKERS = {
  fulfilment: {
    name: 'worker_1',
    // Label 1 = "person" for the boundingbox camera (same label as the static people).
    label: 1,
    speed: 0.8,
    /** Map frame (ENU). `a`: in the racking walkway, out of both cameras' view. `b`: 1 m east of x = 51.5. */
    a: [44.5, -20.5],
    b: [52.5, -20.5],
    /**
     * Seconds: wait at a, walk to b, stand at b, walk back to a, wait at a (loop). The leash-off
     * cold open starts robot 1 at about sim 11 s and it crosses the worker's row about 8 s later,
     * while the worker stands at b (t = 17 to 32 s), 1 m beside its path.
     */
    waitA0: 7,
    standB: 15,
    period: 150,
    /** Waypoint spacing on the walks (s), dense so Gazebo's spline is the straight line. */
    step: 0.5,
    /** Turning on the spot (s). */
    turn: 0.5,
  },
};

/**
 * The worker's loop as Gazebo actor waypoints `{ t, x, y, yaw }` (seconds, map metres, rad),
 * starting at sim time 0 (auto_start, no delay) and repeating every `period` seconds.
 */
export function workerWaypoints(spec) {
  const out = [];
  const [ax, ay] = spec.a;
  const [bx, by] = spec.b;
  const there = Math.atan2(by - ay, bx - ax);
  const back = Math.atan2(ay - by, ax - bx);
  const walkS = Math.hypot(bx - ax, by - ay) / spec.speed;
  const push = (t, x, y, yaw) => out.push({ t: Math.round(t * 1000) / 1000, x, y, yaw });
  const walk = (t0, from, to, yaw) => {
    const n = Math.max(1, Math.round(walkS / spec.step));
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      push(t0 + f * walkS, from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, yaw);
    }
  };
  push(0, ax, ay, there);
  push(spec.waitA0, ax, ay, there);
  walk(spec.waitA0, spec.a, spec.b, there);
  const atB = spec.waitA0 + walkS;
  push(atB + spec.turn, bx, by, back);
  const leaveB = atB + spec.standB;
  push(leaveB, bx, by, back);
  walk(leaveB, spec.b, spec.a, back);
  const atA = leaveB + walkS;
  push(atA + spec.turn, ax, ay, there);
  if (atA + spec.turn >= spec.period)
    throw new Error('export-world: worker loop longer than its period');
  push(spec.period, ax, ay, there);
  return out;
}

/** Worker position at sim time `tSec` (linear between waypoints, loop). */
export function workerAt(waypoints, tSec) {
  const period = waypoints[waypoints.length - 1].t;
  const t = ((tSec % period) + period) % period;
  for (let i = 1; i < waypoints.length; i++) {
    const p = waypoints[i - 1];
    const q = waypoints[i];
    if (t <= q.t) {
      const f = q.t === p.t ? 1 : (t - p.t) / (q.t - p.t);
      return { x: p.x + (q.x - p.x) * f, y: p.y + (q.y - p.y) * f, yaw: f < 1 ? p.yaw : q.yaw };
    }
  }
  const last = waypoints[waypoints.length - 1];
  return { x: last.x, y: last.y, yaw: last.yaw };
}

function workerActor(spec) {
  const wps = workerWaypoints(spec)
    .map(
      (w) =>
        `<waypoint><time>${num(w.t)}</time><pose>${num(w.x)} ${num(w.y)} 1 0 0 ${num(w.yaw)}</pose></waypoint>`,
    )
    .map((l) => `          ${l}`);
  return [
    `    <actor name="${spec.name}">`,
    `      <skin><filename>${WORKER_MESH}</filename><scale>1.0</scale></skin>`,
    `      <animation name="walk"><filename>${WORKER_MESH}</filename><interpolate_x>true</interpolate_x></animation>`,
    '      <script>',
    '        <loop>true</loop>',
    '        <delay_start>0</delay_start>',
    '        <auto_start>true</auto_start>',
    '        <trajectory id="0" type="walk">',
    ...wps,
    '        </trajectory>',
    '      </script>',
    `      ${labelPlugin(spec.label)}`,
    '    </actor>',
  ].join('\n');
}

/** `<map>.worker.json`: the worker's loop for the perception tests, the demo and the cold open. */
function workerJson(world, spec, hash) {
  const doc = {
    generated: `npm run ros:export (scripts/export-world.mjs WORKERS.${world.mapId}); a dynamic overlay, not part of the World or its hash`,
    worldHash: hash,
    map: world.mapId,
    name: spec.name,
    label: spec.label,
    mesh: WORKER_MESH,
    speedMps: spec.speed,
    periodS: spec.period,
    a: spec.a,
    b: spec.b,
    waypoints: workerWaypoints(spec).map((w) => [
      w.t,
      Number(num(w.x)),
      Number(num(w.y)),
      Number(num(w.yaw)),
    ]),
  };
  return `${JSON.stringify(doc)}\n`;
}

function forklift(f) {
  const [x, y] = toMap(f.x, f.z);
  const yaw = headingYaw(f.heading);
  const fx = Math.cos(yaw);
  const fy = Math.sin(yaw);
  const at = (d, z) => [x + fx * d, y + fy * d, z];
  return [
    boxVisual(`${f.id}_body`, at(0, 0.6), [1.9, 1.1, 1.0], PALETTE.forklift, { yaw }),
    boxVisual(`${f.id}_guard`, at(-0.2, 2.1), [1.2, 1.05, 0.06], PALETTE.trailerChassis, { yaw }),
    boxVisual(`${f.id}_mast`, at(1.05, 1.25), [0.12, 0.9, 2.5], PALETTE.trailerChassis, { yaw }),
    boxVisual(`${f.id}_forks`, at(1.65, 0.08), [1.1, 0.7, 0.05], PALETTE.trailerChassis, { yaw }),
    boxVisual(`${f.id}_counterweight`, at(-0.95, 0.55), [0.3, 1.1, 0.9], PALETTE.trailerChassis, {
      yaw,
    }),
  ];
}

// ---------------------------------------------------------------------------------------------
// Whole files

function sdfWorld(world, hash) {
  const header = `<!-- igor-world-hash: ${hash} map: ${world.mapId} scenario: ${world.scenarioId} -->`;
  const note = `<!-- GENERATED by npm run ros:export from apps/igor/src/world (buildWorld('${world.mapId}', ${world.seed}) + ${world.scenarioId}). Do not edit. No robots: they are spawned from ros/igor_description. -->`;
  const [cx, cy] = toMap(world.size.width / 2, world.size.depth / 2);
  const yardBox = extrude(world.yard, -0.01, 0.0);
  const floorBox = { c: [cx, cy, -0.005], s: [world.size.width, world.size.depth, 0.01] };
  const ground = [
    `<collision name="ground_collision"><geometry><plane><normal>0 0 1</normal><size>300 300</size></plane></geometry></collision>`,
    boxVisual('warehouse_floor', floorBox.c, floorBox.s, PALETTE.floor, { shadows: false }),
    boxVisual('yard', yardBox.c, yardBox.s, PALETTE.yard, { shadows: false }),
  ];
  const building = [
    ...walls(world),
    ...columns(world),
    ...racks(world),
    ...stackCollisions(world),
    ...conveyors(world),
    ...workstations(world),
    ...rooms(world),
    ...docks(world),
    ...chargers(world),
    ...trusses(world),
    ...signs(world),
  ];
  const parts = [
    header,
    note,
    '<sdf version="1.9">',
    `  <world name="igor_${world.mapId}">`,
    '    <physics name="1ms" type="ignored"><max_step_size>0.001</max_step_size><real_time_factor>1.0</real_time_factor></physics>',
    '    <plugin filename="gz-sim-physics-system" name="gz::sim::systems::Physics"/>',
    '    <plugin filename="gz-sim-user-commands-system" name="gz::sim::systems::UserCommands"/>',
    '    <plugin filename="gz-sim-scene-broadcaster-system" name="gz::sim::systems::SceneBroadcaster"/>',
    '    <plugin filename="gz-sim-sensors-system" name="gz::sim::systems::Sensors"><render_engine>ogre2</render_engine></plugin>',
    '    <plugin filename="gz-sim-imu-system" name="gz::sim::systems::Imu"/>',
    '    <plugin filename="gz-sim-contact-system" name="gz::sim::systems::Contact"/>',
    '    <scene><ambient>0.42 0.44 0.5 1</ambient><background>0.05 0.06 0.09 1</background><shadows>true</shadows><grid>false</grid></scene>',
    `    <light type="directional" name="sun"><cast_shadows>true</cast_shadows><pose>${num(cx)} ${num(cy)} 30 0 0 0</pose><diffuse>0.85 0.86 0.9 1</diffuse><specular>0.2 0.2 0.2 1</specular><direction>-0.35 0.25 -0.9</direction></light>`,
    model('ground_plane', ground),
    model('building', building),
    // Label 2 = "pallet" for the boundingbox camera (igor-amr requirement 2.3).
    model('pallets', pallets(world), labelPlugin(2)),
    // Label 1 = "person".
    model('people', people(world), labelPlugin(1)),
    ...(WORKERS[world.mapId] ? [workerActor(WORKERS[world.mapId])] : []),
    ...world.forklifts.map((f) => model(f.id.replaceAll('-', '_'), forklift(f))),
    model('floor_markings', floorMarkings(world)),
    model('zones', zoneVisuals(world)),
    '  </world>',
    '</sdf>',
    '',
  ];
  return parts.join('\n');
}

function robotNumber(id) {
  return Number(id.slice('robot-'.length));
}

export function robotEntries(world) {
  return world.robots.map((r) => {
    const n = robotNumber(r.id);
    const [x, y] = cellCenter(r.cell);
    return {
      name: `robot_${n}`,
      id: r.id,
      cell: [r.cell.x, r.cell.y],
      x,
      y,
      yaw: FACING_YAW[r.heading],
      full: n <= FULL_ROBOTS,
      battery: r.battery / 100,
      carrying: r.carrying,
    };
  });
}

function worldJson(world, api, hash) {
  const doc = {
    worldHash: hash,
    hashPayload: api.hashPayload(world),
    map: world.mapId,
    scenario: world.scenarioId,
    seed: world.seed,
    grid: {
      width: world.nav.width,
      height: world.nav.height,
      blocked: world.nav.blocked,
      labels: world.nav.labels,
    },
    zones: world.zones.map((z) => ({
      id: z.id,
      name: z.name,
      kind: z.kind,
      label: z.label,
      cells: z.cells.map((c) => [c.x, c.y]),
    })),
    chargers: world.chargers.map((c) => ({ id: c.id, name: c.name, cell: [c.cell.x, c.cell.y] })),
    places: world.places.map((p) => ({
      id: p.id,
      name: p.name,
      cells: p.cells.map((c) => [c.x, c.y]),
    })),
    robots: world.robots.map((r) => ({
      id: r.id,
      cell: [r.cell.x, r.cell.y],
      heading: r.heading,
      battery: r.battery,
      carrying: r.carrying,
    })),
  };
  return `${JSON.stringify(doc, null, 1)}\n`;
}

function robotsYaml(world, hash) {
  const lines = [
    `# igor-world-hash: ${hash} map: ${world.mapId} scenario: ${world.scenarioId}`,
    '# GENERATED by npm run ros:export. Do not edit. Spawn list for sim.launch.py (map frame, ENU).',
    `map: ${world.mapId}`,
    `scenario: ${world.scenarioId}`,
    `world_hash: "${hash}"`,
    'robots:',
  ];
  for (const r of robotEntries(world)) {
    lines.push(
      `  - name: ${r.name}`,
      `    id: ${r.id}`,
      `    cell: [${r.cell[0]}, ${r.cell[1]}]`,
      `    x: ${dbl(r.x)}`,
      `    y: ${dbl(r.y)}`,
      `    yaw: ${dbl(r.yaw)}`,
      `    full: ${r.full}`,
      `    battery: ${dbl(r.battery)}`,
      `    carrying: ${r.carrying}`,
    );
  }
  return `${lines.join('\n')}\n`;
}

function bridgeRow(ros, gz, rosType, gzType, direction) {
  return [
    `- ros_topic_name: "${ros}"`,
    `  gz_topic_name: "${gz}"`,
    `  ros_type_name: "${rosType}"`,
    `  gz_type_name: "${gzType}"`,
    `  direction: ${direction}`,
  ];
}

/** ros_gz_bridge rows (igor-amr design §5 table). */
export function bridgeRows(world) {
  const rows = [['/clock', '/clock', 'rosgraph_msgs/msg/Clock', 'gz.msgs.Clock', 'GZ_TO_ROS']];
  for (const r of robotEntries(world)) {
    const ns = `/igor/${r.name}`;
    // Full robots: the collision monitor writes ROS cmd_vel. Basic robots: the monitor's
    // cmd_vel_safe goes straight to Gazebo, and no ROS cmd_vel topic exists for them.
    const cmd = r.full ? `${ns}/cmd_vel` : `${ns}/cmd_vel_safe`;
    rows.push([cmd, `${ns}/cmd_vel`, 'geometry_msgs/msg/Twist', 'gz.msgs.Twist', 'ROS_TO_GZ']);
    rows.push([
      `${ns}/odom`,
      `${ns}/odom`,
      'nav_msgs/msg/Odometry',
      'gz.msgs.Odometry',
      'GZ_TO_ROS',
    ]);
    rows.push(['/tf', `${ns}/tf`, 'tf2_msgs/msg/TFMessage', 'gz.msgs.Pose_V', 'GZ_TO_ROS']);
    rows.push([
      `${ns}/joint_states`,
      `${ns}/joint_states`,
      'sensor_msgs/msg/JointState',
      'gz.msgs.Model',
      'GZ_TO_ROS',
    ]);
    rows.push([
      `${ns}/battery`,
      `/model/${r.name}/battery/main/state`,
      'sensor_msgs/msg/BatteryState',
      'gz.msgs.BatteryState',
      'GZ_TO_ROS',
    ]);
    rows.push([
      `${ns}/bumper`,
      `${ns}/bumper`,
      'ros_gz_interfaces/msg/Contacts',
      'gz.msgs.Contacts',
      'GZ_TO_ROS',
    ]);
    if (r.full) {
      rows.push([
        `${ns}/scan`,
        `${ns}/scan`,
        'sensor_msgs/msg/LaserScan',
        'gz.msgs.LaserScan',
        'GZ_TO_ROS',
      ]);
      rows.push([
        `${ns}/camera/detections`,
        `${ns}/camera/boxes`,
        'vision_msgs/msg/Detection2DArray',
        'gz.msgs.AnnotatedAxisAligned2DBox_V',
        'GZ_TO_ROS',
      ]);
      rows.push([`${ns}/imu`, `${ns}/imu`, 'sensor_msgs/msg/Imu', 'gz.msgs.IMU', 'GZ_TO_ROS']);
      rows.push([
        `${ns}/dock_contact`,
        `${ns}/dock_contact`,
        'ros_gz_interfaces/msg/Contacts',
        'gz.msgs.Contacts',
        'GZ_TO_ROS',
      ]);
    }
  }
  return rows.map(([ros, gz, rosType, gzType, direction]) => ({
    ros,
    gz,
    rosType,
    gzType,
    direction,
  }));
}

function bridgeYaml(world, hash) {
  const lines = [
    `# igor-world-hash: ${hash} map: ${world.mapId} scenario: ${world.scenarioId}`,
    '# GENERATED by npm run ros:export. Do not edit. ros_gz_bridge config for sim.launch.py.',
  ];
  for (const r of bridgeRows(world))
    lines.push(...bridgeRow(r.ros, r.gz, r.rosType, r.gzType, r.direction));
  return `${lines.join('\n')}\n`;
}

function fieldsHeader(fields) {
  return `# igor-fields-hash: ${fields.fieldsHash()}   GENERATED by npm run ros:export from apps/igor/src/world/safetyFields.ts. Do not edit.`;
}

function pointsText(poly) {
  return `"[${poly.points.map(([x, y]) => `[${dbl(x)}, ${dbl(y)}]`).join(', ')}]"`;
}

function collisionMonitorYaml(fields) {
  const bands = fields.BANDS;
  const ids = bands.map((b) => b.id).join(', ');
  const polygon = (name, action, key, extra) => {
    const lines = [
      `    ${name}:`,
      '      type: velocity_polygon',
      `      action_type: ${action}`,
      ...extra,
      '      min_points: 3',
      '      visualize: true',
      `      polygon_pub_topic: ${key}_field`,
      '      holonomic: false',
      `      velocity_polygons: [${ids}]`,
    ];
    for (const b of bands) {
      lines.push(
        `      ${b.id}:`,
        `        points: ${pointsText(b[key])}`,
        `        linear_min: ${dbl(b.vMin)}`,
        `        linear_max: ${dbl(b.vMax)}`,
        `        theta_min: ${dbl(-fields.THETA_LIMIT)}`,
        `        theta_max: ${dbl(fields.THETA_LIMIT)}`,
      );
    }
    return lines;
  };
  const lines = [
    fieldsHeader(fields),
    '# One nav2_collision_monitor per full robot; sim.launch.py substitutes robot_<n>.',
    '/**/collision_monitor:',
    '  ros__parameters:',
    '    use_sim_time: true',
    '    base_frame_id: robot_<n>/base_link',
    '    odom_frame_id: robot_<n>/odom',
    '    cmd_vel_in_topic: cmd_vel_safe',
    '    cmd_vel_out_topic: cmd_vel',
    '    state_topic: collision_monitor_state',
    '    enable_stamped_cmd_vel: false',
    '    transform_tolerance: 0.2',
    '    source_timeout: 0.5',
    '    stop_pub_timeout: 1.0',
    '    polygons: [ProtectiveField, WarningField]',
    ...polygon('ProtectiveField', 'stop', 'protective', []),
    ...polygon('WarningField', 'slowdown', 'warning', [
      `      slowdown_ratio: ${dbl(fields.SLOWDOWN_RATIO)}`,
    ]),
    '    observation_sources: [scan]',
    '    scan:',
    '      type: scan',
    '      topic: scan',
    '      min_height: 0.0',
    '      max_height: 2.0',
    '      enabled: true',
  ];
  return `${lines.join('\n')}\n`;
}

function sensorsYaml(fields) {
  const { LIDAR, CAMERA, FOOTPRINT } = fields;
  // One rounded half-angle for both limits, so the scan is symmetric about the robot's x axis.
  const halfFov = (Math.round((LIDAR.fovRad / 2) * 1e7) / 1e7).toString();
  const lines = [
    fieldsHeader(fields),
    '# Read by ros/igor_description/urdf/igor_amr.urdf.xacro (xacro.load_yaml).',
    'footprint:',
    `  length: ${dbl(FOOTPRINT.length)}`,
    `  width: ${dbl(FOOTPRINT.width)}`,
    'lidar:',
    `  samples: ${LIDAR.samples}`,
    `  fov: ${dbl(LIDAR.fovRad)}`,
    `  min_angle: -${halfFov}`,
    `  max_angle: ${halfFov}`,
    `  range_min: ${dbl(LIDAR.rangeMin)}`,
    `  range_max: ${dbl(LIDAR.rangeMax)}`,
    `  rate_hz: ${LIDAR.rateHz}`,
    `  mount: [${LIDAR.mount.map(dbl).join(', ')}]`,
    'camera:',
    `  width: ${CAMERA.width}`,
    `  height: ${CAMERA.height}`,
    `  hfov: ${dbl(CAMERA.hfovRad)}`,
    `  rate_hz: ${CAMERA.rateHz}`,
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * Every generated file for one map and scenario, as { repo-relative path: content }.
 * `api` is the module `apps/igor/src/world/index.ts` (passed in so tests can use it directly).
 */
export function exportFiles(api, mapId = DEFAULT_MAP, scenarioId = DEFAULT_SCENARIO) {
  if (!api.isMapId(mapId)) throw new Error(`export-world: unknown map "${mapId}"`);
  const scenario = api.scenarioById(mapId, scenarioId);
  if (!scenario)
    throw new Error(`export-world: unknown scenario "${scenarioId}" for map "${mapId}"`);
  const world = api.applyEvents(api.buildWorld(mapId, SEED), scenario);
  const hash = api.worldHash(world);
  return {
    [`ros/igor_gazebo/worlds/${mapId}.sdf`]: sdfWorld(world, hash),
    [`ros/igor_gazebo/worlds/${mapId}.world.json`]: worldJson(world, api, hash),
    [`ros/igor_gazebo/config/${mapId}.bridge.yaml`]: bridgeYaml(world, hash),
    [`ros/igor_gazebo/config/${mapId}.${scenarioId}.robots.yaml`]: robotsYaml(world, hash),
    'ros/igor_bringup/config/collision_monitor.yaml': collisionMonitorYaml(api),
    'ros/igor_description/config/sensors.yaml': sensorsYaml(api),
    ...(WORKERS[mapId]
      ? { [`ros/igor_gazebo/config/${mapId}.worker.json`]: workerJson(world, WORKERS[mapId], hash) }
      : {}),
  };
}

/** Writes changed files (or, with `check`, only compares). Returns the paths that differed. */
export function syncFiles(root, files, check) {
  const differing = [];
  for (const [rel, content] of Object.entries(files)) {
    const path = join(root, rel);
    const current = existsSync(path) ? readFileSync(path, 'utf8') : null;
    if (current === content) continue;
    differing.push(rel);
    if (!check) {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  }
  return differing;
}

function parseArgs(argv) {
  const opts = { map: DEFAULT_MAP, scenario: DEFAULT_SCENARIO, check: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--check') opts.check = true;
    else if ((a === '--map' || a === '--scenario') && /^[a-z0-9-]+$/.test(argv[i + 1] ?? '')) {
      opts[a.slice(2)] = argv[++i];
    } else
      throw new Error(
        `export-world: unsupported argument "${a}" (allowed: --map <id>, --scenario <id>, --check)`,
      );
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const { createTsLoader, repoRoot } = await import('./lib/load-ts.mjs');
  const loader = await createTsLoader();
  try {
    const api = await loader.load('/apps/igor/src/world/index.ts');
    const files = exportFiles(api, opts.map, opts.scenario);
    const differing = syncFiles(repoRoot, files, opts.check);
    if (opts.check) {
      if (differing.length > 0) {
        console.error(
          `export-world: ${differing.length} generated file(s) differ from a fresh export:`,
        );
        for (const p of differing) console.error(`  ${p}`);
        console.error('Run npm run ros:export to regenerate them.');
        process.exitCode = 1;
      } else {
        console.log(`export-world: ${Object.keys(files).length} generated files are up to date.`);
      }
    } else {
      console.log(
        differing.length > 0
          ? `export-world: wrote ${differing.join(', ')}`
          : `export-world: ${Object.keys(files).length} generated files already up to date.`,
      );
    }
  } finally {
    await loader.close();
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
