import type { Plan } from 'leash';
import { describe, expect, it } from 'vitest';
import { VERBS } from '../domain/catalog';
import { describeStep, stepParts } from './describeStep';

type Step = Plan['steps'][number];
const ref = (r: string) => ({ ref: r });

const CASES: Record<(typeof VERBS)[number], { step: Step; text: string }[]> = {
  clear_aisle: [
    {
      step: { verb: 'clear_aisle', args: { aisle: ref('aisle-4'), robots: 2 } },
      text: 'Clear `aisle-4` with 2 robots',
    },
    {
      step: { verb: 'clear_aisle', args: { aisle: ref('aisle-1'), robots: 1 } },
      text: 'Clear `aisle-1` with 1 robot',
    },
  ],
  avoid: [
    {
      step: { verb: 'avoid', args: { zones: [ref('loading-dock')] } },
      text: 'Keep out of `loading-dock`',
    },
    {
      step: { verb: 'avoid', args: { zones: [ref('loading-dock'), ref('human-lane')] } },
      text: 'Keep out of `loading-dock` and `human-lane`',
    },
  ],
  move_robots: [
    {
      step: { verb: 'move_robots', args: { robots: [ref('robot-2')], to: ref('charger-2') } },
      text: 'Send `robot-2` to `charger-2`',
    },
    {
      step: {
        verb: 'move_robots',
        args: { robots: [ref('robot-1'), ref('robot-2'), ref('robot-3')], to: ref('dock') },
      },
      text: 'Send `robot-1`, `robot-2` and `robot-3` to `dock`',
    },
  ],
  charge: [
    {
      step: { verb: 'charge', args: { robots: [ref('robot-1')] } },
      text: 'Charge `robot-1`',
    },
    {
      step: { verb: 'charge', args: { robots: [ref('robot-1'), ref('robot-3')] } },
      text: 'Charge `robot-1` and `robot-3`',
    },
  ],
};

describe('describeStep', () => {
  it('has a test for every verb in the catalog', () => {
    expect(Object.keys(CASES).sort()).toEqual([...VERBS].sort());
  });

  for (const [verb, cases] of Object.entries(CASES)) {
    it(`describes ${verb}`, () => {
      for (const c of cases) expect(describeStep(c.step)).toBe(c.text);
    });
  }

  it('falls back to the raw text for an unknown verb', () => {
    expect(describeStep({ verb: 'fly_away', args: { robots: [ref('robot-1')], n: 3 } })).toBe(
      'fly away (robots: robot-1; n: 3)',
    );
  });

  it('falls back to the raw text when a known verb has odd arguments', () => {
    expect(describeStep({ verb: 'charge', args: {} })).toBe('charge');
    expect(describeStep({ verb: 'clear_aisle', args: { aisle: ref('aisle-4') } })).toBe(
      'clear aisle (aisle: aisle-4)',
    );
  });

  it('splits mono names into odd segments', () => {
    expect(stepParts('Send `robot-2` to `charger-2`')).toEqual([
      'Send ',
      'robot-2',
      ' to ',
      'charger-2',
      '',
    ]);
  });
});
