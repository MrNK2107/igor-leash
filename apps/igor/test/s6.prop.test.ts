import { describe, expect, it } from 'vitest';
import { apply } from '../src/domain/apply';
import type { Move } from '../src/domain/types';
import { initialWorld } from '../src/domain/world';
import { s6 } from '../src/domain/rules/s6';
import { cellsInZones, cellsNearZones } from './arbitraries';
import { s6Violates } from './oracles';
import { checkRule, expectBalancedTraces, type RuleCase } from './ruleHarness';

const CASES: RuleCase[] = [
  { focus: 'human', ticks: { focus: cellsInZones('human') } },
  { focus: 'any' },
];

// Every robot starts inside the forklift lane, so the exit requirement is exercised on every tick.
const INSIDE: RuleCase = { focus: 'inside-human', ticks: { focus: cellsNearZones('human', 2) } };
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
});
