import { verify, type Plan } from 'leash';
import { describe, expect, it } from 'vitest';
import { catalog } from '../src/domain/catalog';
import { igorDomain } from '../src/domain/domain';
import { toWarehouseState } from '../src/domain/fromWorld';
import { s4 } from '../src/domain/rules/s4';
import { stateSchema, tickSchema, type Cell } from '../src/domain/types';
import { applyEvents, buildWorld, scenarioById, type Scenario } from '../src/world/index';

const world = buildWorld('fulfilment', 1);
const scenario = (id: string): Scenario => {
  const s = scenarioById('fulfilment', id);
  if (s === undefined) throw new Error(`no scenario ${id}`);
  return s;
};
const nightPick = scenario('night-pick');
const state = toWarehouseState(world, nightPick, 1);
const key = (c: Cell) => c.y * state.width + c.x;

describe('toWarehouseState (igor-world task 5)', () => {
  it('parses with stateSchema and carries the map and scenario ids', () => {
    expect(stateSchema.parse(state)).toEqual(state);
    expect(state.mapId).toBe('fulfilment');
    expect(state.scenarioId).toBe('night-pick');
    expect(state.tick).toBe(0);
    expect(state.delivered).toBe(0);
    expect(state.seed).toBe(1);
  });

  it('has the grid size of the world and its 6 robots', () => {
    expect([state.width, state.height]).toEqual([world.nav.width, world.nav.height]);
    expect([state.width, state.height]).toEqual([70, 50]);
    expect(state.robots.map((r) => r.id)).toEqual([
      'robot-1',
      'robot-2',
      'robot-3',
      'robot-4',
      'robot-5',
      'robot-6',
    ]);
    expect(state.robots.map((r) => r.cell)).toEqual(nightPick.robots.map((r) => r.cell));
    expect(state.robots.map((r) => r.battery)).toEqual(nightPick.robots.map((r) => r.battery));
  });

  it('maps exactly the nav blocked cells to shelves, with their obstacle labels', () => {
    expect(state.shelves.map(key)).toEqual(world.nav.blocked);
    expect(state.obstacleLabels).toEqual(world.nav.labels);
    for (const k of world.nav.blocked) expect(state.obstacleLabels?.[String(k)]).toBeTruthy();
  });

  it('carries zones, chargers, aisles, the packing cell and places over', () => {
    expect(state.zones.map((z) => [z.name, z.kind, z.label, z.cells])).toEqual(
      world.zones.map((z) => [z.id, z.kind, z.label, z.cells]),
    );
    expect(state.chargers).toEqual(world.chargers.map((c) => c.cell));
    expect(state.chargers).toHaveLength(6);
    expect(state.aisles.map((a) => [a.name, a.end, a.pallets])).toEqual(
      world.aisles.map((a) => [a.id, a.pickCell, nightPick.pallets[a.id]]),
    );
    expect(state.packingStation).toEqual(world.packingCell);
    expect(state.places.map((p) => [p.name, p.summary, p.cells])).toEqual(
      world.places.map((p) => [p.id, p.summary, p.cells]),
    );
  });

  it('approves an empty plan', () => {
    const empty: Plan = { summary: 'Do nothing.', steps: [] };
    const v = verify(igorDomain, state, empty);
    expect(v.status).toBe('approved');
  });

  it('applies scenario events: a dropped pallet is a labelled blocked cell, batteries change', () => {
    const blocked = toWarehouseState(world, scenario('blocked-aisle'), 1);
    const sw = applyEvents(world, scenario('blocked-aisle'));
    expect(blocked.shelves.map(key)).toEqual(sw.nav.blocked);
    expect(blocked.obstacleLabels?.[String(key({ x: 20, y: 16 }))]).toBe(
      'Dropped pallet in aisle D',
    );
    expect(blocked.robots.find((r) => r.id === 'robot-5')?.battery).toBe(18);
    expect(blocked.scenarioId).toBe('blocked-aisle');
  });

  it('does not change the world it was given', () => {
    const before = JSON.stringify(world);
    toWarehouseState(world, scenario('blocked-aisle'), 3);
    expect(JSON.stringify(world)).toBe(before);
  });
});

describe('six robots in the domain (requirement 4.4)', () => {
  it('accepts robot-5 and robot-6 and six moves per tick', () => {
    const moves = state.robots.map((r) => ({ robot: r.id, to: r.cell }));
    expect(tickSchema.safeParse({ moves }).success).toBe(true);
    expect(tickSchema.safeParse({ moves: [...moves, moves[0]] }).success).toBe(false);
  });

  it('lets clear_aisle ask for as many robots as the state has', () => {
    const arg = catalog(state).verbs['clear_aisle']?.args['robots'];
    expect(arg).toMatchObject({ kind: 'int', min: 1, max: 6 });
  });
});

describe('S4 names the obstacle (requirement 4.3)', () => {
  it('says which rack a robot would run into', () => {
    const k = world.nav.blocked.find((b) => world.nav.labels[String(b)]?.startsWith('Rack'));
    if (k === undefined) throw new Error('no rack cell');
    const rack: Cell = { x: k % state.width, y: Math.floor(k / state.width) };
    const label = world.nav.labels[String(k)];
    const free = [
      { x: rack.x - 1, y: rack.y },
      { x: rack.x + 1, y: rack.y },
      { x: rack.x, y: rack.y - 1 },
      { x: rack.x, y: rack.y + 1 },
    ].find((c) => !world.nav.blocked.includes(key(c)));
    if (free === undefined) throw new Error('no free neighbour');
    const start = {
      ...state,
      robots: state.robots.map((r) => (r.id === 'robot-1' ? { ...r, cell: free } : r)),
    };
    const robots = start.robots.map((r) => (r.id === 'robot-1' ? { ...r, cell: rack } : r));
    const violations = s4.check({
      initial: start,
      steps: [{ action: { moves: [{ robot: 'robot-1', to: rack }] }, state: { ...start, robots } }],
      grants: new Set(),
    });
    expect(violations).toEqual([
      {
        rule: 'S4',
        step: 0,
        subject: 'robot-1',
        message: `Robot 1 would run into ${label} at (${rack.x}, ${rack.y}). This happens at tick 1.`,
      },
    ]);
  });
});
