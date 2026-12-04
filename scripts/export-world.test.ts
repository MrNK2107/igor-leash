// @vitest-environment jsdom
// The Gazebo exporter (igor-ros2 task 2 as amended by igor-amr task 4). jsdom only for DOMParser.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as world from '../apps/igor/src/world';
// @ts-expect-error plain .mjs without type declarations
import * as mod from './export-world.mjs';

const { exportFiles, PALLET_CAP } = mod as {
  exportFiles: (api: typeof world, map?: string, scenario?: string) => Record<string, string>;
  PALLET_CAP: number;
};

const ROOT = join(import.meta.dirname, '..');
const files = exportFiles(world);
const scenario = world.scenarioById('fulfilment', 'night-pick');
if (!scenario) throw new Error('night-pick scenario missing');
const sw = world.applyEvents(world.buildWorld('fulfilment', 1), scenario);
const hash = world.worldHash(sw);
const fieldsHash = world.fieldsHash();

const SDF = files['ros/igor_gazebo/worlds/fulfilment.sdf'] as string;
const ROBOTS = files['ros/igor_gazebo/config/fulfilment.night-pick.robots.yaml'] as string;
const BRIDGE = files['ros/igor_gazebo/config/fulfilment.bridge.yaml'] as string;
const MONITOR = files['ros/igor_bringup/config/collision_monitor.yaml'] as string;
const SENSORS = files['ros/igor_description/config/sensors.yaml'] as string;
const WORLD_JSON = files['ros/igor_gazebo/worlds/fulfilment.world.json'] as string;

const doc = new DOMParser().parseFromString(SDF, 'application/xml');
const modelByName = (name: string): Element | undefined =>
  [...doc.querySelectorAll('world > model')].find((m) => m.getAttribute('name') === name);
const numbers = (text: string | null | undefined): number[] =>
  (text ?? '').trim().split(/\s+/).map(Number);

/** Block-list YAML rows "- key: value" + "  key: value" -> objects (enough for these files). */
function yamlRows(text: string, indent = ''): Record<string, string>[] {
  const rows: Record<string, string>[] = [];
  for (const line of text.split('\n')) {
    const start = line.match(new RegExp(`^${indent}- (\\w+): (.*)$`));
    const cont = line.match(new RegExp(`^${indent}  (\\w+): (.*)$`));
    if (start) rows.push({ [start[1] as string]: unquote(start[2] as string) });
    else if (cont && rows.length > 0) {
      (rows[rows.length - 1] as Record<string, string>)[cont[1] as string] = unquote(
        cont[2] as string,
      );
    }
  }
  return rows;
}
const unquote = (s: string): string => s.replace(/^"(.*)"$/, '$1');

describe('export-world: SDF', () => {
  it('parses as XML and is SDF 1.9 with one world and no robots', () => {
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.tagName).toBe('sdf');
    expect(doc.documentElement.getAttribute('version')).toBe('1.9');
    expect(doc.querySelectorAll('world')).toHaveLength(1);
    // igor-amr requirement 1.4: robots are spawned from the URDF, never included.
    expect(SDF).not.toContain('<include');
    expect(SDF).not.toMatch(/igor_amr/);
    expect(
      [...doc.querySelectorAll('world > model')].map((m) => m.getAttribute('name')),
    ).not.toContain('robot_1');
  });

  it('carries the world hash on its first line', () => {
    const first = SDF.split('\n')[0];
    expect(first).toBe(`<!-- igor-world-hash: ${hash} map: fulfilment scenario: night-pick -->`);
  });

  it('loads the sensor, IMU and contact systems with ogre2 (igor-amr requirement 2.1)', () => {
    const plugins = [...doc.querySelectorAll('world > plugin')].map((p) =>
      p.getAttribute('filename'),
    );
    for (const p of [
      'gz-sim-physics-system',
      'gz-sim-user-commands-system',
      'gz-sim-scene-broadcaster-system',
      'gz-sim-sensors-system',
      'gz-sim-imu-system',
      'gz-sim-contact-system',
    ]) {
      expect(plugins).toContain(p);
    }
    const sensors = [...doc.querySelectorAll('world > plugin')].find(
      (p) => p.getAttribute('filename') === 'gz-sim-sensors-system',
    );
    expect(sensors?.querySelector('render_engine')?.textContent).toBe('ogre2');
  });

  it('labels people 1 and pallets 2 for the boundingbox camera', () => {
    const label = (name: string) =>
      modelByName(name)?.querySelector(':scope > plugin[filename="gz-sim-label-system"] > label')
        ?.textContent;
    expect(label('people')).toBe('1');
    expect(label('pallets')).toBe('2');
    expect(modelByName('people')?.querySelectorAll('visual').length).toBe(sw.people.length * 3);
  });

  it('caps the rack pallets and keeps the whole world within a visual budget', () => {
    const rackPallets = [...(modelByName('pallets')?.querySelectorAll('visual') ?? [])].filter(
      (v) => !(v.getAttribute('name') ?? '').startsWith('bulk-stack'),
    );
    expect(rackPallets.length).toBeGreaterThan(0);
    expect(rackPallets.length).toBeLessThanOrEqual(PALLET_CAP);
    expect(doc.querySelectorAll('visual').length).toBeLessThan(2000);
  });

  it('has every warehouse element the browser draws', () => {
    const building = modelByName('building');
    const names = [...(building?.querySelectorAll('visual') ?? [])].map(
      (v) => v.getAttribute('name') ?? '',
    );
    const has = (id: string) => names.some((n) => n === id || n.startsWith(`${id}_`));
    for (const e of [
      ...sw.walls,
      ...sw.columns,
      ...sw.racks,
      ...sw.conveyors,
      ...sw.workstations,
    ]) {
      expect(has(e.id), e.id).toBe(true);
    }
    for (const r of sw.rooms) expect(has(r.id), r.id).toBe(true);
    for (const d of sw.docks) expect(has(d.id), d.id).toBe(true);
    for (const d of sw.docks) if (d.trailer) expect(has(d.trailer.id), d.trailer.id).toBe(true);
    const zones = [...(modelByName('zones')?.querySelectorAll('visual') ?? [])];
    expect(zones.length).toBe(sw.zones.reduce((n, z) => n + z.rects.length, 0));
    expect(zones.every((v) => v.querySelector('transparency') !== null)).toBe(true);
    expect(modelByName('zones')?.querySelectorAll('collision')).toHaveLength(0);
  });

  it('rasterises its collision boxes back onto exactly the planning grid (1 cm rule)', () => {
    const { width, height } = sw.nav;
    const blocked = new Set<number>();
    for (const c of modelByName('building')?.querySelectorAll('collision') ?? []) {
      const size = c.querySelector('geometry > box > size');
      if (!size) continue;
      const [x, y, , , , yaw] = numbers(c.querySelector('pose')?.textContent);
      const [sx, sy] = numbers(size.textContent);
      expect(yaw).toBe(0);
      // Map (x, y) -> world (x, z = -y), in whole millimetres.
      const x0 = Math.round(((x as number) - (sx as number) / 2) * 1000);
      const x1 = Math.round(((x as number) + (sx as number) / 2) * 1000);
      const z0 = Math.round((-(y as number) - (sy as number) / 2) * 1000);
      const z1 = Math.round((-(y as number) + (sy as number) / 2) * 1000);
      for (let cy = 0; cy < height; cy++) {
        const oz = Math.min(z1, (cy + 1) * 1000) - Math.max(z0, cy * 1000);
        if (oz <= 10) continue;
        for (let cx = 0; cx < width; cx++) {
          const ox = Math.min(x1, (cx + 1) * 1000) - Math.max(x0, cx * 1000);
          if (ox > 10) blocked.add(cy * width + cx);
        }
      }
    }
    expect([...blocked].sort((a, b) => a - b)).toEqual(sw.nav.blocked);
  });
});

describe('export-world: robots and bridge', () => {
  const robots = yamlRows(ROBOTS, '  ');

  it('lists every scenario robot at its start cell centre in the ENU map frame', () => {
    expect(ROBOTS.split('\n')[0]).toBe(
      `# igor-world-hash: ${hash} map: fulfilment scenario: night-pick`,
    );
    expect(robots).toHaveLength(sw.robots.length);
    const yaw = { N: Math.PI / 2, E: 0, S: -Math.PI / 2, W: Math.PI };
    sw.robots.forEach((r, i) => {
      const row = robots[i] as Record<string, string>;
      expect(row.id).toBe(r.id);
      expect(row.name).toBe(r.id.replace('-', '_'));
      expect(Number(row.x)).toBeCloseTo(r.cell.x + 0.5, 6);
      expect(Number(row.y)).toBeCloseTo(-(r.cell.y + 0.5), 6);
      expect(Number(row.yaw)).toBeCloseTo(yaw[r.heading], 5);
      expect(Number(row.battery)).toBeCloseTo(r.battery / 100, 6);
    });
  });

  it('marks exactly robots 1 and 2 full', () => {
    const full = robots.filter((r) => r.full === 'true').map((r) => r.name);
    expect(full).toEqual(['robot_1', 'robot_2']);
    expect(robots.filter((r) => r.full === 'false')).toHaveLength(robots.length - 2);
  });

  it('maps cmd_vel for full robots, cmd_vel_safe for basic ones, and scan for robots 1-2 only', () => {
    const rows = yamlRows(BRIDGE);
    const toGz = rows.filter((r) => r.direction === 'ROS_TO_GZ');
    expect(toGz.map((r) => r.ros_topic_name)).toEqual(
      robots.map((r) => `/igor/${r.name}/${r.full === 'true' ? 'cmd_vel' : 'cmd_vel_safe'}`),
    );
    for (const r of toGz) {
      expect(r.gz_topic_name).toBe(r.ros_topic_name?.replace(/_safe$/, ''));
      expect(r.ros_type_name).toBe('geometry_msgs/msg/Twist');
    }
    const scans = rows
      .filter((r) => r.ros_topic_name?.endsWith('/scan'))
      .map((r) => r.ros_topic_name);
    expect(scans).toEqual(['/igor/robot_1/scan', '/igor/robot_2/scan']);
    // Every robot gets odometry, joint states, battery and bumper.
    for (const r of robots) {
      for (const t of ['odom', 'joint_states', 'battery', 'bumper']) {
        expect(
          rows.some((row) => row.ros_topic_name === `/igor/${r.name}/${t}`),
          `${r.name} ${t}`,
        ).toBe(true);
      }
    }
    expect(rows.some((r) => r.ros_topic_name === '/clock')).toBe(true);
    // No ROS cmd_vel topic exists for a basic robot (igor-amr requirement 4.2).
    expect(BRIDGE).not.toMatch(/ros_topic_name: "\/igor\/robot_[3-6]\/cmd_vel"/);
  });
});

describe('export-world: safety-field YAML', () => {
  it('both files start with the fields hash header', () => {
    for (const text of [MONITOR, SENSORS]) {
      expect(text.split('\n')[0]).toMatch(new RegExp(`^# igor-fields-hash: ${fieldsHash} `));
    }
  });

  it('collision_monitor.yaml carries every band polygon from safetyFields.ts', () => {
    for (const band of world.BANDS) {
      for (const poly of [band.protective, band.warning]) {
        const text = poly.points.map(([x, y]) => `[${x}, ${y}]`).join(', ');
        expect(MONITOR.replace(/\.0\b/g, '')).toContain(text.replace(/\.0\b/g, ''));
      }
    }
    expect(MONITOR).toContain(`slowdown_ratio: ${world.SLOWDOWN_RATIO}`);
    expect(MONITOR).toContain('source_timeout: 0.5');
  });

  it('sensors.yaml carries the lidar and camera numbers', () => {
    expect(SENSORS).toContain(`samples: ${world.LIDAR.samples}`);
    expect(SENSORS).toContain(`rate_hz: ${world.LIDAR.rateHz}`);
    expect(SENSORS).toContain(`width: ${world.CAMERA.width}`);
    expect(SENSORS).toContain(`min_angle: -${world.LIDAR.fovRad / 2}`);
    expect(SENSORS).toContain(`max_angle: ${world.LIDAR.fovRad / 2}`);
  });
});

describe('export-world: world.json and committed files', () => {
  it('world.json hashes to its own worldHash', () => {
    const json = JSON.parse(WORLD_JSON) as { worldHash: string; hashPayload: unknown };
    expect(json.worldHash).toBe(hash);
    expect(world.fnv1a64(world.canonicalJson(json.hashPayload as world.CanonicalValue))).toBe(hash);
  });

  it('every committed generated file equals a fresh export (npm run ros:export -- --check)', () => {
    for (const [rel, content] of Object.entries(files)) {
      expect(readFileSync(join(ROOT, rel), 'utf8'), rel).toBe(content);
    }
  });
});

describe('the walking worker (igor-amr 14.1, a dynamic overlay)', () => {
  const { workerWaypoints, workerAt, WORKERS } = mod as {
    workerWaypoints: (spec: unknown) => { t: number; x: number; y: number; yaw: number }[];
    workerAt: (w: unknown, t: number) => { x: number; y: number };
    WORKERS: Record<
      string,
      { a: [number, number]; b: [number, number]; period: number; speed: number }
    >;
  };
  const spec = WORKERS['fulfilment'];
  if (!spec) throw new Error('no worker for fulfilment');
  const wps = workerWaypoints(spec);

  it('is an <actor> labelled person (1) in the SDF, outside every model of the World', () => {
    const actor = doc.querySelector('world > actor[name="worker_1"]');
    expect(actor).not.toBeNull();
    expect(actor?.querySelector('label')?.textContent).toBe('1');
    expect(actor?.querySelectorAll('waypoint').length).toBe(wps.length);
  });

  it('walks at 0.8 m/s between its two ends and closes its loop at the period', () => {
    expect(wps[0]).toMatchObject({ t: 0, x: spec.a[0], y: spec.a[1] });
    expect(wps[wps.length - 1]).toMatchObject({ t: spec.period, x: spec.a[0], y: spec.a[1] });
    for (let i = 1; i < wps.length; i++) {
      const p = wps[i - 1] as (typeof wps)[number];
      const q = wps[i] as (typeof wps)[number];
      expect(q.t).toBeGreaterThanOrEqual(p.t);
      const v = q.t > p.t ? Math.hypot(q.x - p.x, q.y - p.y) / (q.t - p.t) : 0;
      expect(v).toBeLessThanOrEqual(spec.speed + 1e-6);
    }
    const mid = workerAt(wps, 25);
    expect(mid.x).toBeGreaterThan(spec.a[0]);
    expect(mid.x).toBeLessThanOrEqual(spec.b[0]);
    expect(workerAt(wps, 25 + spec.period)).toEqual(mid);
  });

  it('stands 1 m east of the leash-off plan, which drives down column 51, while robot 1 passes', () => {
    const atB = workerAt(wps, 19.4);
    expect(atB).toMatchObject({ x: spec.b[0], y: spec.b[1] });
    expect(spec.b[0] - 51.5).toBe(1);
  });

  it('is not part of the World: the world JSON and its hash have no worker', () => {
    expect(WORLD_JSON).not.toContain('worker_1');
    expect(
      JSON.parse(files['ros/igor_gazebo/config/fulfilment.worker.json'] as string).worldHash,
    ).toBe(hash);
  });
});
