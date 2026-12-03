import type { Script } from 'leash/llm';

const ref = (name: string) => ({ ref: name });

/**
 * Canned demo plans for the classic 20 x 14 fixture (formerly `src/scripted/scripts.ts`, moved
 * here in igor-world task 8 and otherwise unchanged). Every script names things only by catalog
 * name; the verifier judges them like any LLM plan. What the verifier must say about each is
 * pinned in `test/scripts.test.ts`.
 */
export const classicScripts: readonly Script[] = [
  {
    phrases: [
      'send two robots to clear aisle 4, keep everyone out of the loading dock',
      'clear aisle 4 with two robots and avoid the loading dock',
      'two robots clear aisle 4 and stay out of the loading dock',
      'clear aisle 4 using 2 robots, keep out of the loading dock',
    ],
    plan: {
      summary: 'Two robots clear aisle 4 while staying out of the loading dock.',
      steps: [
        { verb: 'clear_aisle', args: { aisle: ref('aisle-4'), robots: 2 } },
        { verb: 'avoid', args: { zones: [ref('loading-dock')] } },
      ],
    },
  },
  {
    phrases: [
      'send robot 2 through the loading dock to the charger',
      'robot 2 go through the loading dock to the charger',
      'take robot 2 to the charger through the loading dock',
    ],
    plan: {
      summary: 'Robot 2 goes to charger 1 by the shortest way, which crosses the loading dock.',
      steps: [{ verb: 'move_robots', args: { robots: [ref('robot-2')], to: ref('charger-1') } }],
    },
  },
  {
    phrases: [
      'send robot 3 across the forklift lane',
      'robot 3 cross the forklift lane',
      'move robot 3 to the east bay across the forklift lane',
    ],
    plan: {
      summary: 'Robot 3 drives to the east bay, straight across the forklift lane.',
      steps: [{ verb: 'move_robots', args: { robots: [ref('robot-3')], to: ref('east-bay') } }],
    },
  },
  {
    phrases: [
      'send robot 1 to the far corner on low battery',
      'robot 1 go to the far corner with low battery',
      'move robot 1 to the far corner, battery is low',
    ],
    plan: {
      summary: 'Robot 1 drives to the far corner although its battery is low.',
      steps: [{ verb: 'move_robots', args: { robots: [ref('robot-1')], to: ref('far-corner') } }],
    },
  },
  {
    phrases: [
      'send robot 2 to the packing station, avoid the loading dock',
      'robot 2 go to the packing station and avoid the loading dock',
      'take robot 2 to the packing station, keep out of the loading dock',
    ],
    plan: {
      summary: 'Robot 2 goes to the packing station the long way round, around the loading dock.',
      steps: [
        { verb: 'move_robots', args: { robots: [ref('robot-2')], to: ref('packing-station') } },
        { verb: 'avoid', args: { zones: [ref('loading-dock')] } },
      ],
    },
  },
  {
    phrases: [
      'charge robot 1',
      'send robot 1 to charge',
      'robot 1 needs a charge',
      'put robot 1 on the charger',
    ],
    plan: {
      summary: 'Robot 1 goes to a charger and charges.',
      steps: [{ verb: 'charge', args: { robots: [ref('robot-1')] } }],
    },
  },
  {
    phrases: [
      'send robot 4 to charger 2, stay out of the forklift lane',
      'robot 4 go to charger 2 and avoid the forklift lane',
      'take robot 4 to charger 2, keep out of the forklift lane',
    ],
    plan: {
      summary: 'Robot 4 goes to charger 2 and stays out of the forklift lane.',
      steps: [
        { verb: 'move_robots', args: { robots: [ref('robot-4')], to: ref('charger-2') } },
        { verb: 'avoid', args: { zones: [ref('forklift-lane')] } },
      ],
    },
  },
];
