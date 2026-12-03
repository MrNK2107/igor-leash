import { describe, expect, it } from 'vitest';
import {
  applyEvents,
  buildWorld,
  canonicalJson,
  cellKey,
  distancesFrom,
  hashPayload,
  ID_PATTERN,
  rectCells,
  scenarioById,
  scenariosFor,
  validateWorld,
  worldHash,
  type Cell,
  type World,
} from '../src/world/index';

/** Pinned world hashes (requirement 3.3): editing one needs a matching change to the world. */
const GOLDEN = {
  fulfilment: 'fc9ef371e303d818',
  'fulfilment/blocked-aisle': '877292807f1ae703',
};

const world = buildWorld('fulfilment', 1);
const key = (c: Cell) => `${c.x},${c.y}`;

/** Every element id in a World (places are views onto elements and are checked apart). */
function elementIds(w: World): string[] {
  return [
    ...w.walls.flatMap((x) => [x.id, ...x.openings.map((o) => o.id)]),
    ...w.columns.map((x) => x.id),
    ...w.trusses.map((x) => x.id),
    ...w.skylights.map((x) => x.id),
    ...w.lights.map((x) => x.id),
    ...w.areas.map((x) => x.id),
    ...w.racks.map((x) => x.id),
    ...w.aisles.map((x) => x.id),
    ...w.stacks.map((x) => x.id),
    ...w.docks.flatMap((x) => [x.id, ...(x.trailer ? [x.trailer.id] : [])]),
    ...w.staging.map((x) => x.id),
    ...w.conveyors.map((x) => x.id),
    ...w.workstations.map((x) => x.id),
    ...w.chargers.map((x) => x.id),
    ...w.rooms.flatMap((x) => [x.id, ...x.doors.map((d) => d.id), ...x.furniture.map((f) => f.id)]),
    ...w.markings.map((x) => x.id),
    ...w.signs.map((x) => x.id),
    ...w.people.map((x) => x.id),
    ...w.forklifts.map((x) => x.id),
    ...w.zones.map((x) => x.id),
    ...w.incidents.map((x) => x.id),
  ];
}

/** Paths of values JSON cannot carry faithfully. */
function badValues(v: unknown, path = '$'): string[] {
  if (v === undefined || typeof v === 'function' || typeof v === 'symbol' || typeof v === 'bigint')
    return [path];
  if (typeof v === 'number') return Number.isFinite(v) ? [] : [path];
  if (v === null || typeof v !== 'object') return [];
  if (Array.isArray(v)) return v.flatMap((x, i) => badValues(x, `${path}[${i}]`));
  const proto = Object.getPrototypeOf(v) as unknown;
  if (proto !== Object.prototype) return [`${path} (class instance)`];
  return Object.entries(v).flatMap(([k, x]) => badValues(x, `${path}.${k}`));
}

describe('buildWorld("fulfilment")', () => {
  it('is deterministic: same map and seed give deep-equal worlds and equal hashes', () => {
    const again = buildWorld('fulfilment', 1);
    expect(again).toEqual(world);
    expect(worldHash(again)).toBe(worldHash(world));
  });

  it('is plain JSON: round-trips unchanged and holds no undefined, non-finite or class values', () => {
    expect(badValues(world)).toEqual([]);
    expect(JSON.parse(JSON.stringify(world))).toEqual(world);
    expect(() => canonicalJson(hashPayload(world))).not.toThrow();
  });

  it('gives every element a kebab-case id, unique across the world, and a name', () => {
    const ids = elementIds(world);
    expect(ids.filter((id) => !ID_PATTERN.test(id))).toEqual([]);
    const dupes = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(dupes).toEqual([]);
    const named = [
      ...world.racks,
      ...world.aisles,
      ...world.docks,
      ...world.chargers,
      ...world.zones,
      ...world.rooms,
    ];
    expect(named.every((e) => e.name.length > 0)).toBe(true);
    const placeIds = world.places.map((p) => p.id);
    expect(placeIds.filter((id) => !ID_PATTERN.test(id))).toEqual([]);
    expect(new Set(placeIds).size).toBe(placeIds.length);
  });

  it('uses human names like the spec examples', () => {
    expect(world.aisles.map((a) => a.name)).toEqual(
      ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((l) => `Aisle ${l}`),
    );
    expect(world.docks.map((d) => d.name)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Dock door ${n}`));
    expect(world.chargers[1]?.name).toBe('Charger 2');
    expect(world.racks.map((r) => r.name)).toContain('Rack C-east');
  });

  it('is 70 x 50 m and the planning grid matches', () => {
    expect(world.size).toEqual({ width: 70, depth: 50 });
    expect(world.nav.width).toBe(70);
    expect(world.nav.height).toBe(50);
  });

  it('has the required content', () => {
    expect(world.racks.length).toBeGreaterThanOrEqual(16);
    expect(world.aisles).toHaveLength(8);
    expect(world.docks).toHaveLength(6);
    expect(world.chargers).toHaveLength(6);
    expect(world.people.length).toBeGreaterThanOrEqual(2);
    expect(world.forklifts).toHaveLength(1);
    expect(world.markings.length).toBeGreaterThanOrEqual(40);
    expect(world.walls).toHaveLength(4);
    expect(world.columns.length).toBeGreaterThan(0);
    expect(world.trusses.length).toBeGreaterThan(0);
    expect(
      world.skylights.length +
        world.walls.flatMap((w) => w.openings.filter((o) => o.kind === 'window')).length,
    ).toBeGreaterThan(0);
    expect(world.staging).toHaveLength(6);
    expect(world.conveyors).toHaveLength(2);
    expect(world.workstations).toHaveLength(6);
    expect(world.rooms.map((r) => r.kind).sort()).toEqual(['break', 'office']);
    expect(world.signs.length).toBeGreaterThan(0);
    const kinds = new Set(world.markings.map((m) => m.kind));
    expect([...kinds].sort()).toEqual(['arrow', 'crossing', 'hatch', 'line', 'stop', 'walkway']);
  });

  it('has racking with 3 to 5 beam levels and loads of varying fill', () => {
    for (const r of world.racks) {
      expect(r.levels.length).toBeGreaterThanOrEqual(3);
      expect(r.levels.length).toBeLessThanOrEqual(5);
      expect(r.slots).toHaveLength(r.bays * r.levels.length);
    }
    const slots = world.racks.flatMap((r) => r.slots);
    expect(new Set(slots.map((s) => s.load))).toEqual(new Set(['empty', 'pallet', 'boxes']));
    const fills = slots.filter((s) => s.load !== 'empty').map((s) => s.fill);
    expect(Math.min(...fills)).toBeLessThan(0.5);
    expect(Math.max(...fills)).toBeGreaterThan(0.9);
  });

  it('backs trailers into at least three dock doors, for every seed', () => {
    for (let seed = 1; seed <= 20; seed++) {
      expect(
        buildWorld('fulfilment', seed).docks.filter((d) => d.trailer !== null).length,
      ).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('safety zones are derived from the layout', () => {
  const ids = new Set([
    ...elementIds(world),
    ...world.walls.flatMap((w) => w.openings.map((o) => o.id)),
  ]);
  const cellsOfKind = (kind: string) =>
    new Set(world.zones.filter((z) => z.kind === kind).flatMap((z) => z.cells.map(key)));

  it("every zone's derivedFrom names an existing element", () => {
    expect(world.zones.filter((z) => !ids.has(z.derivedFrom)).map((z) => z.name)).toEqual([]);
  });

  it('every dock apron is covered by a no-go zone derived from its dock', () => {
    const noGo = cellsOfKind('no-go');
    for (const d of world.docks) {
      const cells = rectCells(d.apron);
      expect(cells.length).toBeGreaterThan(0);
      expect(cells.filter((c) => !noGo.has(key(c)))).toEqual([]);
      expect(world.zones.some((z) => z.kind === 'no-go' && z.derivedFrom === d.id)).toBe(true);
    }
  });

  it('every walkway and crossing marking is covered by a human zone', () => {
    const human = cellsOfKind('human');
    const walks = world.markings.filter((m) => m.kind === 'walkway' || m.kind === 'crossing');
    expect(walks.length).toBeGreaterThanOrEqual(6);
    for (const m of walks) {
      if (m.kind !== 'walkway' && m.kind !== 'crossing') continue;
      expect(rectCells(m.rect).filter((c) => !human.has(key(c)))).toEqual([]);
    }
  });

  it('declares slow zones next to the conveyor heads', () => {
    const slow = world.zones.filter((z) => z.kind === 'slow');
    expect(slow.length).toBeGreaterThan(0);
    expect(slow.every((z) => world.conveyors.some((c) => c.id === z.derivedFrom))).toBe(true);
  });

  it('places every person and forklift inside its human zone, on a free cell', () => {
    for (const p of [...world.people, ...world.forklifts]) {
      const zone = world.zones.find((z) => z.id === p.zoneId);
      expect(zone?.kind).toBe('human');
      const cell = { x: Math.floor(p.x), y: Math.floor(p.z) };
      expect(zone?.cells.map(key)).toContain(key(cell));
      expect(world.nav.blocked).not.toContain(cellKey(cell, world.nav.width));
    }
  });
});

describe('scenarios', () => {
  const scenarios = scenariosFor('fulfilment');

  it('fulfilment has night-pick and blocked-aisle, each with 4 to 6 robots and phrases', () => {
    expect(scenarios.map((s) => s.id)).toEqual(['night-pick', 'blocked-aisle']);
    for (const s of scenarios) {
      expect(s.robots.length).toBeGreaterThanOrEqual(4);
      expect(s.robots.length).toBeLessThanOrEqual(6);
      expect(s.robots.map((r) => r.id)).toEqual(s.robots.map((_, i) => `robot-${i + 1}`));
      expect(s.phrases.length).toBeGreaterThan(0);
      expect(s.name.length).toBeGreaterThan(0);
      expect(s.summary.length).toBeGreaterThan(0);
    }
  });

  it('validateWorld finds no problem in either scenario', () => {
    for (const s of scenarios) expect(validateWorld(world, s)).toEqual([]);
  });

  it('validateWorld reports a broken scenario in plain English', () => {
    const s = scenarioById('fulfilment', 'night-pick')!;
    const rack = world.racks[0]!;
    const onRack = { x: Math.floor(rack.rect.x0), y: Math.floor(rack.rect.z0) + 2 };
    const dock = world.docks[0]!;
    const onDock = rectCells(dock.apron)[0]!;
    const broken = {
      ...s,
      robots: [
        { ...s.robots[0]!, cell: onRack },
        { ...s.robots[1]!, cell: onDock },
        { ...s.robots[2]!, cell: { ...s.robots[3]!.cell } },
        ...s.robots.slice(3),
      ],
    };
    const problems = validateWorld(world, broken);
    expect(problems.some((p) => p.includes('robot-1') && p.includes('Rack A-west'))).toBe(true);
    expect(problems.some((p) => p.includes('robot-2') && p.includes('no-go'))).toBe(true);
    expect(problems.some((p) => p.includes('both start at'))).toBe(true);
  });

  it('every robot can reach every pick cell, the packing station and every staging lane without entering a no-go or human zone', () => {
    for (const s of scenarios) {
      const w = applyEvents(world, s);
      const forbidden = new Set(
        w.zones
          .filter((z) => z.kind !== 'slow')
          .flatMap((z) => z.cells.map((c) => cellKey(c, w.nav.width))),
      );
      const targets = [
        ...w.aisles.map((a) => a.pickCell),
        w.packingCell,
        ...w.staging.flatMap((l) => w.places.find((p) => p.id === l.id)?.cells.slice(0, 1) ?? []),
      ];
      for (const r of w.robots) {
        const dist = distancesFrom(w.nav, r.cell, forbidden);
        expect(targets.filter((t) => dist[cellKey(t, w.nav.width)] === -1)).toEqual([]);
      }
    }
  });

  it('applyEvents blocks the dropped-pallet cells with a label, lowers the battery and leaves the base world alone', () => {
    const before = JSON.stringify(world);
    const s = scenarioById('fulfilment', 'blocked-aisle')!;
    const w = applyEvents(world, s);
    expect(JSON.stringify(world)).toBe(before);
    expect(w.scenarioId).toBe('blocked-aisle');
    const k = cellKey({ x: 20, y: 16 }, w.nav.width);
    expect(w.nav.blocked).toContain(k);
    expect(world.nav.blocked).not.toContain(k);
    expect(w.nav.labels[String(k)]).toBe('Dropped pallet in aisle D');
    expect(w.incidents.map((i) => i.id)).toEqual(['dropped-pallet-aisle-d']);
    expect(w.robots.find((r) => r.id === 'robot-5')?.battery).toBe(18);
    expect(w.aisles.find((a) => a.id === 'aisle-h')?.pallets).toBe(s.pallets['aisle-h']);
  });
});

describe('world hash', () => {
  it('is the same for seeds 1..20 while decoration changes', () => {
    const worlds = Array.from({ length: 20 }, (_, i) => buildWorld('fulfilment', i + 1));
    expect(new Set(worlds.map(worldHash))).toEqual(new Set([worldHash(world)]));
    const decor = new Set(
      worlds.map((w) =>
        JSON.stringify([w.racks[0]?.slots, w.docks.map((d) => d.trailer), w.people]),
      ),
    );
    expect(decor.size).toBeGreaterThan(1);
    for (const w of worlds) {
      expect(w.nav).toEqual(world.nav);
      expect(w.zones).toEqual(world.zones);
      expect(w.places).toEqual(world.places);
      expect(w.chargers).toEqual(world.chargers);
      expect(w.aisles).toEqual(world.aisles);
    }
  });

  it('is pinned per map and per cell-changing scenario', () => {
    expect(worldHash(world)).toBe(GOLDEN.fulfilment);
    expect(worldHash(applyEvents(world, scenarioById('fulfilment', 'night-pick')!))).toBe(
      GOLDEN.fulfilment,
    );
    expect(worldHash(applyEvents(world, scenarioById('fulfilment', 'blocked-aisle')!))).toBe(
      GOLDEN['fulfilment/blocked-aisle'],
    );
  });

  it('changes when a single blocked cell changes', () => {
    const blocked = new Set(world.nav.blocked);
    const free = Array.from({ length: 70 * 50 }, (_, i) => i).find((i) => !blocked.has(i))!;
    const changed = {
      ...world,
      nav: { ...world.nav, blocked: [...world.nav.blocked, free].sort((a, b) => a - b) },
    };
    expect(worldHash(changed)).not.toBe(worldHash(world));
  });
});
