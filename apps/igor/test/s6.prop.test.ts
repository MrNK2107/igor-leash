import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import type { Cell, Move, WarehouseState } from '../src/domain/types';
import { classicState as initialWorld } from './fixtures/classic';
import { s6 } from '../src/domain/rules/s6';
import { counting } from './limitCounters';
import { cellsInZones, cellsNearZones } from './classicArbitraries';
import { s6CrossZoneHits } from './limitCounters';
import { s6Violates, zoneHas } from './oracles';
import { checkRule, expectBalancedTraces, sampleTraces, type RuleCase } from './ruleHarness';
import {
  GENERATED_BASES,
  arbGenerated,
  arbsOf,
  baseName,
  nearZonesOfBase,
  zoneCellsOf,
} from './generatedBases';

const CASES: RuleCase[] = [
  { focus: 'human', ticks: { focus: cellsInZones('human') } },
  { focus: 'any' },
];

// Every robot starts inside the forklift lane, so the exit requirement is exercised on every tick.
const INSIDE: RuleCase = { focus: 'inside-human', ticks: { focus: cellsNearZones('human', 2) } };
// Two disjoint human zones (the forklift lane and a random pick zone). Tick targets are the cells
// of every human zone of the generated world, so moves leave one zone and touch the other.
const TWO: RuleCase = {
  focus: 'two-human',
  ticksFor: (s) => ({
    focus: s.zones.filter((z) => z.kind === 'human').flatMap((z) => z.cells),
    min: 1,
    max: 4,
  }),
};

describe('S6 (properties)', () => {
  it('agrees with an independent oracle', () => {
    for (const c of CASES) checkRule(s6, s6Violates, c, 400);
  });

  it('agrees with the oracle when every robot starts inside the human zone', () => {
    checkRule(s6, s6Violates, INSIDE, 400);
    expectBalancedTraces(s6Violates, INSIDE, { min: 0.5, max: 0.999 });
  });

  it('is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s6Violates, CASES[0]!);
  });

  it('lets robots inside the lane leave, and rejects ones that wait or wander', () => {
    const base = initialWorld(1);
    const inside = {
      ...base,
      robots: base.robots.map((r, i) => ({ ...r, cell: { x: 14, y: 9 + i } })),
    };
    const run = (moves: Move[]) => {
      const next = apply(inside, { moves });
      return s6.check({
        initial: inside,
        steps: [{ action: { moves }, state: next }],
        grants: new Set(),
      });
    };
    const out = (robot: Move['robot'], i: number): Move => ({ robot, to: { x: 13, y: 9 + i } });
    const ids = ['robot-1', 'robot-2', 'robot-3', 'robot-4'] as const;
    expect(run(ids.map(out))).toEqual([]);
    expect(run(ids.slice(1).map((id, i) => out(id, i + 1)))).not.toEqual([]); // robot-1 waits
    expect(
      run([
        { robot: 'robot-1', to: { x: 15, y: 9 } },
        ...ids.slice(1).map((id, i) => out(id, i + 1)),
      ]),
    ).not.toEqual([]);
  });

  it('agrees with the oracle with two disjoint human zones, including moves from one into the other', () => {
    const o = counting(s6Violates, s6CrossZoneHits);
    checkRule(s6, o.violates, TWO, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('two-zone worlds really have two disjoint human zones and exercise both outcomes', () => {
    const traces = sampleTraces(TWO);
    let cross = 0;
    for (const t of traces) {
      const humans = t.initial.zones.filter((z) => z.kind === 'human');
      expect(humans).toHaveLength(2);
      const seen = new Set(humans[0]!.cells.map((c) => `${c.x},${c.y}`));
      expect(humans[1]!.cells.some((c) => seen.has(`${c.x},${c.y}`))).toBe(false);
      if (s6CrossZoneHits(t) > 0) cross++;
    }
    expect(cross).toBeGreaterThan(8);
    expectBalancedTraces(s6Violates, TWO, { min: 0.1, max: 0.999 });
  });
});

// Same oracle, runs and bounds on every generated map x scenario (igor-world requirement 4.10).
const GEN: RuleCase[] = [
  { worlds: arbGenerated, focus: 'human', ticksFor: (s) => ({ focus: zoneCellsOf(s, 'human') }) },
  { worlds: arbGenerated, focus: 'any' },
];
// Every robot starts inside a human zone (walkways, crossings, bulk store, packer stands).
const GEN_INSIDE: RuleCase = {
  worlds: arbGenerated,
  focus: 'inside-human',
  ticksFor: (s) => ({ focus: nearZonesOfBase(s, 'human', 2) }),
};
// One extra human zone next to the map's own ones; moves aim at every human cell.
const GEN_TWO: RuleCase = {
  worlds: arbGenerated,
  focus: 'two-human',
  ticksFor: (s) => ({ focus: zoneCellsOf(s, 'human'), min: 1, max: 4 }),
};

const key = (c: Cell): string => `${c.x},${c.y}`;
const NEIGHBOURS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** A human-zone cell with a free 4-neighbour outside every human zone and one inside one. */
function edgeOfHumanZone(s: WarehouseState): { inside: Cell; out: Cell; deeper: Cell } {
  const free = new Set(arbsOf(s).freeCells.map(key));
  const taken = new Set(s.robots.map((r) => key(r.cell)));
  for (const z of s.zones) {
    if (z.kind !== 'human') continue;
    for (const c of z.cells) {
      if (taken.has(key(c))) continue;
      const around = NEIGHBOURS.map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy })).filter(
        (n) => free.has(key(n)) && !taken.has(key(n)),
      );
      const out = around.find((n) => !zoneHas(s, 'human', n));
      const deeper = around.find((n) => zoneHas(s, 'human', n));
      if (out !== undefined && deeper !== undefined) return { inside: c, out, deeper };
    }
  }
  throw new Error(`no human-zone edge cell on ${baseName(s)}`);
}

// 70 x 50 maps are slower than the 20 x 14 fixture; CI's 5 s default per test is too short.
describe('generated maps', { timeout: 60_000 }, () => {
  it('S6 agrees with an independent oracle', () => {
    for (const c of GEN) checkRule(s6, s6Violates, c, 400);
  });

  it('S6 agrees with the oracle when every robot starts inside a human zone', () => {
    checkRule(s6, s6Violates, GEN_INSIDE, 400);
    expectBalancedTraces(s6Violates, GEN_INSIDE, { min: 0.5, max: 0.999 });
  });

  it('S6 is not vacuous: generators give both violating and safe traces', () => {
    expectBalancedTraces(s6Violates, GEN[0]!);
  });

  it('S6 lets a robot inside a walkway leave, and rejects one that waits or goes deeper', () => {
    for (const base of GENERATED_BASES) {
      const { inside: c, out, deeper } = edgeOfHumanZone(base);
      const start: WarehouseState = {
        ...base,
        robots: base.robots.map((r, i) => (i === 0 ? { ...r, cell: { ...c } } : r)),
      };
      const run = (moves: Move[]) =>
        s6.check({
          initial: start,
          steps: [{ action: { moves }, state: apply(start, { moves }) }],
          grants: new Set(),
        });
      expect(run([{ robot: 'robot-1', to: out }])).toEqual([]);
      expect(run([])).not.toEqual([]); // robot-1 waits inside
      expect(run([{ robot: 'robot-1', to: deeper }])).not.toEqual([]);
    }
  });

  it('S6 agrees with the oracle with an extra disjoint human zone, including moves from one into another', () => {
    const o = counting(s6Violates, s6CrossZoneHits);
    checkRule(s6, o.violates, GEN_TWO, 400);
    expect(o.count()).toBeGreaterThan(0);
  });

  it('S6 extra-zone worlds really add one disjoint human zone and exercise both outcomes', () => {
    const traces = sampleTraces(GEN_TWO);
    let cross = 0;
    for (const t of traces) {
      const own = arbsOf(t.initial).base.zones.filter((z) => z.kind === 'human');
      const humans = t.initial.zones.filter((z) => z.kind === 'human');
      expect(humans).toHaveLength(own.length + 1);
      const extra = humans[humans.length - 1]!;
      const seen = new Set(own.flatMap((z) => z.cells).map(key));
      expect(extra.cells.some((c) => seen.has(key(c)))).toBe(false);
      if (s6CrossZoneHits(t) > 0) cross++;
    }
    expect(cross).toBeGreaterThan(8);
    expectBalancedTraces(s6Violates, GEN_TWO, { min: 0.1, max: 0.999 });
  });
});
