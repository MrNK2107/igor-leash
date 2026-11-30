import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import type { Move } from '../src/domain/types';
import { initialWorld } from '../src/domain/world';
import { s6 } from '../src/domain/rules/s6';
import { counting } from './limitCounters';
import { cellsInZones, cellsNearZones } from './arbitraries';
import { s6CrossZoneHits } from './limitCounters';
import { s6Violates } from './oracles';
import { checkRule, expectBalancedTraces, sampleTraces, type RuleCase } from './ruleHarness';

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
