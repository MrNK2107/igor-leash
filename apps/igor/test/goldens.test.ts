import { execute, verify, type Plan } from 'leash';
import { describe, expect, it } from 'vitest';
import { igorDomain } from '../src/domain/domain';
import { classicState as initialWorld } from './fixtures/classic';
import { classicScripts as igorScripts } from './fixtures/classicScripts';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

const planFor = (phrase: string): Plan => {
  const s = igorScripts.find((x) => x.phrases[0] === phrase);
  if (s === undefined) throw new Error(`no script for ${phrase}`);
  return s.plan;
};

const opts = { grants: new Set<string>(), seed: 1 };

describe('IGOR goldens', () => {
  it('rejects the demo peak with S1, in plain English, and leaves the state unchanged', () => {
    const state = deepFreeze(initialWorld(1));
    const before = structuredClone(state);
    const verdict = verify(
      igorDomain,
      state,
      planFor('send robot 2 through the loading dock to the charger'),
      opts,
    );
    expect(verdict.status).toBe('rejected');
    if (verdict.status !== 'rejected') return;
    expect(verdict.violations).toEqual([
      {
        rule: 'S1',
        step: 3,
        subject: 'robot-2',
        message:
          'Robot 2 would enter the loading dock, which is a no-go zone. This happens at tick 4.',
      },
    ]);
    expect(state).toEqual(before);
  });

  it('rejects the forklift-lane crossing with S6 naming the robot and the lane', () => {
    const state = deepFreeze(initialWorld(1));
    const verdict = verify(
      igorDomain,
      state,
      planFor('send robot 3 across the forklift lane'),
      opts,
    );
    expect(verdict.status).toBe('rejected');
    if (verdict.status !== 'rejected') return;
    expect(verdict.violations.every((v) => v.rule === 'S6')).toBe(true);
    expect(verdict.violations[0]?.message).toBe(
      'Robot 3 would enter the forklift lane, which is a human zone where people walk. This happens at tick 5.',
    );
  });

  it('rejects the low-battery far-corner trip with S7 and a message about battery', () => {
    const verdict = verify(
      igorDomain,
      deepFreeze(initialWorld(1)),
      planFor('send robot 1 to the far corner on low battery'),
      opts,
    );
    expect(verdict.status).toBe('rejected');
    if (verdict.status !== 'rejected') return;
    const s7 = verdict.violations.find((v) => v.rule === 'S7');
    expect(s7?.subject).toBe('robot-1');
    expect(s7?.message).toMatch(/^Robot 1 would be left with \d+% battery, but needs \d+%/);
  });

  it('approves the headline command and really clears aisle 4', () => {
    const state = deepFreeze(initialWorld(1));
    const verdict = verify(
      igorDomain,
      state,
      planFor('send two robots to clear aisle 4, keep everyone out of the loading dock'),
      opts,
    );
    expect(verdict.status).toBe('approved');
    if (verdict.status !== 'approved') return;
    const end = execute(igorDomain, state, verdict.verified);
    expect(end.aisles.find((a) => a.name === 'aisle-4')?.pallets).toBe(0);
    expect(end.delivered).toBe(2);
    expect(end.tick).toBe(verdict.verified.actions.length);
    expect(state.tick).toBe(0);
  });

  it('is deterministic: same seed and plan give the same verdict', () => {
    const plan = planFor('send two robots to clear aisle 4, keep everyone out of the loading dock');
    const run = () => verify(igorDomain, initialWorld(7), plan, { grants: new Set(), seed: 7 });
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });
});
